const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { chromium } = require("playwright");

// Exercise the production function without running main(), signing in, or booking.
const source = fs.readFileSync(path.join(__dirname, "../reserve-racquetball.cjs"), "utf8");
function extract(start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from);
  return source.slice(from, to);
}
const scope = {};
vm.runInNewContext(
  extract("function dateInfo(", "function minutesFrom12Hour(") +
  extract("async function selectDate(", "async function slotAvailable("),
  scope
);

let browser;
test.before(async () => { browser = await chromium.launch({ headless: true }); });
test.after(async () => { await browser?.close(); });

async function fixture(t, { suspendFrames = false, disabled = false, ignoreSelection = false, initialLoading = false } = {}) {
  const context = await browser.newContext();
  t.after(() => context.close());
  await context.route("**/*", route => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(1500);
  const cdp = await context.newCDPSession(page);
  const executionContexts = [];
  cdp.on("Runtime.executionContextCreated", ({ context }) => executionContexts.push(context));
  await cdp.send("Runtime.enable");
  await page.setContent(`
    <div class="loading-bar__outer-box" ${initialLoading ? '' : 'hidden'} style="position:fixed;inset:0;z-index:9999">Loading initial availability</div>
    <input role="combobox" aria-label="Date picker, current date" value="Tue, Oct 27, 2026">
    <div data-qa-id="popupCalendar" hidden>
      <span class="an-calendar-header-title"></span>
      <button aria-label="Switch calendar to previous month left arrow">Previous</button>
      <button aria-label="Switch calendar to next month right arrow">Next</button>
      <div id="days"></div>
    </div>
    <div class="loading-bar" hidden style="width:100px;height:100px">Loading</div>
    <div role="gridcell" aria-label="TRC Racquetball Court B">Old availability</div>
    <script>
      const input = document.querySelector('input');
      const calendar = document.querySelector('[data-qa-id="popupCalendar"]');
      const grid = document.querySelector('[role="gridcell"]');
      const loading = document.querySelector('.loading-bar');
      let month = new Date(Date.UTC(2026, 9, 1, 12));
      const dateLabel = date => new Intl.DateTimeFormat('en-US', {
        timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric'
      }).format(date);
      function render() {
        document.querySelector('.an-calendar-header-title').textContent = new Intl.DateTimeFormat('en-US', {
          timeZone: 'UTC', month: 'short', year: 'numeric'
        }).format(month);
        const days = document.querySelector('#days');
        days.replaceChildren();
        for (let day = 1; day <= 31; day++) {
          const date = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), day, 12));
          if (date.getUTCMonth() !== month.getUTCMonth()) break;
          const cell = document.createElement('div');
          cell.setAttribute('role', 'region');
          cell.setAttribute('aria-label', dateLabel(date));
          cell.textContent = String(day);
          cell.className = ${disabled} ? 'cursor-disabled' : '';
          cell.onclick = () => {
            if (${ignoreSelection}) return;
            input.value = dateLabel(date);
            calendar.hidden = true;
            loading.hidden = false;
            setTimeout(() => {
              loading.hidden = true;
              grid.textContent = 'Refreshed ' + input.value;
            }, 150);
          };
          days.append(cell);
        }
      }
      input.onclick = () => { calendar.hidden = false; };
      document.querySelectorAll('button').forEach((button, index) => {
        button.onclick = () => { month.setUTCMonth(month.getUTCMonth() + (index ? 1 : -1)); render(); };
      });
      render();
      if (${initialLoading}) setTimeout(() => { document.querySelector('.loading-bar__outer-box').hidden = true; }, 300);
    </script>
  `);
  if (suspendFrames) {
    // Model a locked/occluded browser: timers run but rendering frames do not.
    // Patch the utility world before Playwright caches its animation-frame API.
    const utility = executionContexts.find(context => context.name.includes("playwright"));
    assert.ok(utility, "Playwright utility world exists");
    await cdp.send("Runtime.evaluate", {
      contextId: utility.id,
      expression: "window.requestAnimationFrame = () => 0",
    });
    await page.evaluate(() => { window.requestAnimationFrame = () => 0; });
  }
  return page;
}

test("reproduces the original timeout and recovers with rendering frames suspended", async t => {
  const page = await fixture(t, { suspendFrames: true });
  await page.bringToFront();
  await assert.rejects(
    page.getByRole("combobox", { name: "Date picker, current date", exact: true }).click({ timeout: 500 }),
    /waiting for element to be visible, enabled and stable/
  );
  await scope.selectDate(page, "2026-10-29");
  assert.equal(await page.locator("input").inputValue(), "Oct 29, 2026");
  assert.equal(await page.getByRole("gridcell").innerText(), "Refreshed Oct 29, 2026");
});

test("waits for the initial availability overlay before opening the calendar", async t => {
  const page = await fixture(t, { suspendFrames: true, initialLoading: true });
  await scope.selectDate(page, "2026-10-29");
  assert.equal(await page.locator("input").inputValue(), "Oct 29, 2026");
  assert.equal(await page.getByRole("gridcell").innerText(), "Refreshed Oct 29, 2026");
});

for (const [name, date, label, suspendFrames] of [
  ["normal rendering", "2026-10-29", "Oct 29, 2026", false],
  ["next month without rendering frames", "2026-11-03", "Nov 3, 2026", true],
  ["previous month without rendering frames", "2026-09-29", "Sep 29, 2026", true],
]) {
  test(`selects the requested date with ${name}`, async t => {
    const page = await fixture(t, { suspendFrames });
    await scope.selectDate(page, date);
    assert.equal(await page.locator("input").inputValue(), label);
    assert.equal(await page.getByRole("gridcell").innerText(), `Refreshed ${label}`);
  });
}

test("still rejects a disabled date without clicking it", async t => {
  const page = await fixture(t, { suspendFrames: true, disabled: true });
  await assert.rejects(scope.selectDate(page, "2026-10-29"), /disabled in the date picker/);
  assert.equal(await page.locator("input").inputValue(), "Tue, Oct 27, 2026");
  assert.equal(await page.getByRole("gridcell").innerText(), "Old availability");
});

test("does not accept stale availability when the date click has no effect", async t => {
  const page = await fixture(t, { suspendFrames: true, ignoreSelection: true });
  await assert.rejects(scope.selectDate(page, "2026-10-29"), /waitForFunction: Timeout/);
  assert.equal(await page.locator("input").inputValue(), "Tue, Oct 27, 2026");
});

// Model Edge acknowledging native input without delivering it to the document.
test("selects across months when Edge drops native mouse clicks", async t => {
  const page = await fixture(t, { suspendFrames: true, initialLoading: true });
  page.mouse.click = async () => {};
  await page.getByRole("combobox").click({ force: true });
  assert.equal(await page.locator('[data-qa-id="popupCalendar"]').isVisible(), false);
  await scope.selectDate(page, "2026-11-01");
  assert.equal(await page.locator("input").inputValue(), "Nov 1, 2026");
  assert.equal(await page.getByRole("gridcell").innerText(), "Refreshed Nov 1, 2026");
});

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { installPopupHandlers, selectTargetMonth, openExpenseMonth } = require("../page-readiness.cjs");

test("month selection survives late surveys and waits for loaded expense data", async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    await installPopupHandlers(page);
    await page.setContent(`
      <button aria-label="previous month October" onclick="selectMonth(this)">October</button>
      <button id="expenses" onclick="openExpenses()">Expenses</button>
      <div id="total">stale</div>
      <style>.overlay, .QSIPopOverShadowBox { position:fixed; inset:0; background:#8888; z-index:10 }
      .survey { position:fixed; top:100px; left:100px; z-index:11 }</style>
      <script>
        function survey() {
          const shadow = document.createElement('div');
          shadow.className = 'QSIPopOverShadowBox';
          document.body.append(shadow);
          const dialog = document.createElement('div');
          dialog.className = 'survey';
          dialog.innerHTML = '<button>No, Thanks</button>';
          dialog.querySelector('button').onclick = () => {
            window.dismissed = (window.dismissed || 0) + 1;
            dialog.remove();
            setTimeout(() => shadow.remove(), 100);
          };
          document.body.append(dialog);
        }
        function busy(done) {
          const overlay = document.createElement('div');
          overlay.className = 'overlay'; overlay.setAttribute('aria-busy', 'true');
          document.body.append(overlay);
          setTimeout(() => { done(); overlay.remove(); }, 300);
        }
        function openExpenses() {
          document.querySelector('#total').textContent = 'stale';
          busy(() => {});
          setTimeout(survey, 50);
        }
        function selectMonth(button) {
          button.classList.add('selected');
          busy(() => document.querySelector('#total').textContent = '$0.00');
        }
        openExpenses();
      </script>
    `);
    await selectTargetMonth(page, { month: 10 });
    assert.equal(await page.locator('#total').innerText(), '$0.00');
    assert.equal(await page.evaluate(() => window.dismissed), 1);
    // A second route change can show the same survey again.
    await page.getByRole('button', { name: 'Expenses', exact: true }).click();
    await selectTargetMonth(page, { month: 10 });
    assert.equal(await page.evaluate(() => window.dismissed), 2);
    assert.equal(await page.locator('#total').innerText(), '$0.00');
    // Cookie dismissal remains supported.
    await page.evaluate(() => {
      const cookie = document.createElement('button');
      cookie.textContent = 'CLOSE'; cookie.onclick = () => cookie.remove();
      document.body.append(cookie);
    });
    await selectTargetMonth(page, { month: 10 });
    assert.equal(await page.getByRole('button', { name: 'CLOSE', exact: true }).count(), 0);
    await assert.rejects(selectTargetMonth(page, { month: 9 }), /September month selector is not available/);
  } finally {
    await browser.close();
  }
});

test("expense entry waits for initialization and the selected month's transaction list", async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage();
    await page.route("https://portal.test/**", async (route) => {
      if (route.request().url().includes("/expenses/monthly")) {
        await new Promise((resolve) => setTimeout(resolve, 200));
        return route.fulfill({ json: {} });
      }
      await route.fulfill({ contentType: "text/html", body: `
        <button aria-label="current month January" class="selected">January</button>
        <button aria-label="previous month December" onclick="selectPrevious(this)">December</button>
        <a href="#/trip-recording/expenses" onclick="initialize()">Expenses</a>
        <script>
          function load(month, year) {
            return fetch('/vanpools/vanpool/expenses/monthly?month=' + month + '&year=' + year)
              .then(response => response.json());
          }
          async function initialize() {
            await load(1, 2027);
            await load(12, 2026);
            window.initialized = true;
          }
          async function selectPrevious(button) {
            window.selectedAfterInit = window.initialized === true;
            button.classList.add('selected');
            await load(12, 2026);
            window.transactionsLoaded = true;
          }
        </script>` });
    });
    await page.goto("https://portal.test/");
    await openExpenseMonth(page, { month: 12, year: 2026 }, { month: 1, year: 2027 });
    assert.deepEqual(await page.evaluate(() => [window.selectedAfterInit, window.transactionsLoaded]), [true, true]);
  } finally {
    await browser.close();
  }
});

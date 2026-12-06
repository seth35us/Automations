const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

async function installPopupHandlers(page) {
  // Surveys can appear after any route change, including during a pending click.
  const decline = page.getByText("No, Thanks", { exact: true });
  await page.addLocatorHandler(decline, async () => {
    await decline.click();
    await page.locator(".QSIPopOverShadowBox").waitFor({ state: "hidden", timeout: 10000 });
  });
  const closeCookies = page.getByRole("button", { name: "CLOSE", exact: true });
  await page.addLocatorHandler(closeCookies, async () => {
    await closeCookies.click();
  });
}

async function waitForReady(page) {
  // A visible month button does not mean its expenses/trips have loaded yet.
  await page.locator('.overlay[aria-busy="true"]:visible').first()
    .waitFor({ state: "hidden", timeout: 30000 });
}

async function selectTargetMonth(page, target) {
  await waitForReady(page);
  const monthName = MONTH_NAMES[target.month - 1];
  const button = page.getByRole("button", {
    name: new RegExp(`^(previous|current) month ${monthName}$`, "i"),
  });
  if ((await button.count()) !== 1) {
    throw new Error(`The ${monthName} month selector is not available; only the current and previous month can be automated.`);
  }
  await button.click();
  await page.waitForFunction(
    (label) => document.querySelector(`button[aria-label="${label}"]`)?.classList.contains("selected"),
    (await button.getAttribute("aria-label")),
    { timeout: 15000 }
  );
  await waitForReady(page);
}

async function monthlyExpenseRead(page, month) {
  const response = await page.waitForResponse((response) => {
    const url = new URL(response.url());
    return response.request().method() === "GET" &&
      url.pathname.endsWith("/vanpools/vanpool/expenses/monthly") &&
      Number(url.searchParams.get("month")) === month.month &&
      Number(url.searchParams.get("year")) === month.year;
  }, { timeout: 30000 });
  if (!response.ok() || await response.finished()) {
    throw new Error(`Could not load monthly expenses for ${month.year}-${month.month}.`);
  }
}

async function openExpenseMonth(page, target, today) {
  // On entry the portal reads current, then previous expenses. Its last response
  // replaces local edits even if the table already looks ready.
  await selectTargetMonth(page, today);
  const previous = new Date(Date.UTC(today.year, today.month - 2, 1));
  await Promise.all([
    monthlyExpenseRead(page, { month: previous.getUTCMonth() + 1, year: previous.getUTCFullYear() }),
    page.getByRole("link", { name: "Expenses", exact: true }).click(),
  ]);
  await page.waitForURL(/#\/trip-recording\/expenses/, { timeout: 20000 });
  if (target.month === today.month && target.year === today.year) {
    await selectTargetMonth(page, target);
  } else {
    await Promise.all([monthlyExpenseRead(page, target), selectTargetMonth(page, target)]);
  }
  await waitForReady(page);
}

module.exports = { installPopupHandlers, selectTargetMonth, openExpenseMonth };

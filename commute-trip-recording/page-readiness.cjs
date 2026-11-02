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

module.exports = { installPopupHandlers, selectTargetMonth };

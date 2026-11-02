const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../reserve-racquetball.cjs'), 'utf8');
const signInSource = source.slice(source.indexOf('async function signInIfNeeded('), source.indexOf('async function selectDate('));

for (const solverNavigates of [true, false]) {
  test(solverNavigates ? 'does not click a removed sign-in button after solver navigation' : 'still submits sign-in when the solver has not navigated', async () => {
    let signedIn = false;
    let clicks = 0;
    const email = { fill: async () => {} };
    const challenge = {};
    const page = {
      url: () => signedIn ? 'https://example.test/reservation/landing/quick' : 'https://example.test/signin',
      getByRole: role => role === 'textbox' ? email : {
        click: async () => {
          assert.equal(signedIn, false, 'must not wait for a button on the reservation page');
          if (++clicks === 2) signedIn = true;
        },
      },
      locator: selector => selector === 'input[type="password"]' ? { fill: async () => {} } : challenge,
      waitForTimeout: async () => {},
    };
    const scope = {
      process: { env: { ACTIVE_COMMUNITIES_EMAIL: 'fixture', ACTIVE_COMMUNITIES_PASSWORD: 'fixture' } },
      log: () => {}, RECAPTCHA_SELECTOR: 'iframe', CAPTCHA_RETRY_LIMIT: 3,
      visible: async locator => locator === email ? !signedIn : true,
      solveCaptchaWithCapsolver: async () => { signedIn = solverNavigates; return true; },
      runCaptchaRetryBudget: async ({ attemptFn }) => ({ resolved: await attemptFn() }),
      setTimeout,
    };
    vm.runInNewContext(signInSource, scope);
    await scope.signInIfNeeded(page, false);
    assert.equal(signedIn, true);
    assert.equal(clicks, solverNavigates ? 1 : 2);
  });
}

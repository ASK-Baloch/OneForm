const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  await page.goto('http://127.0.0.1:3000');
  await page.click('button[data-page="intake"]');
  await page.fill('#phoneInput', '2025550144');
  await page.click('#screenSubmitBtn');
  await page.waitForSelector('.candidate-card-v2', { timeout: 8000 });

  // 1. Light mode - Unconfirmed state
  await page.evaluate(() => window.applyTheme('light'));
  await page.waitForTimeout(300);
  const consentBtn = page.locator('#consentBtn');
  await consentBtn.screenshot({ path: path.join('screenshots', 'consent_btn_light_unconfirmed.png') });

  // 2. Light mode - Confirmed state
  await consentBtn.click();
  await page.waitForTimeout(300);
  await consentBtn.screenshot({ path: path.join('screenshots', 'consent_btn_light_confirmed.png') });

  // 3. Dark mode - Confirmed state
  await page.evaluate(() => window.applyTheme('dark'));
  await page.waitForTimeout(300);
  await consentBtn.screenshot({ path: path.join('screenshots', 'consent_btn_dark_confirmed.png') });

  // 4. Dark mode - Unconfirmed state
  await consentBtn.click();
  await page.waitForTimeout(300);
  await consentBtn.screenshot({ path: path.join('screenshots', 'consent_btn_dark_unconfirmed.png') });

  console.log('Consent button comparison screenshots captured successfully.');
  await browser.close();
})().catch(err => {
  console.error(err);
  process.exit(1);
});


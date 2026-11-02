const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  await page.goto('http://127.0.0.1:3000');
  await page.evaluate(() => window.applyTheme('light'));
  await page.click('button[data-page="intake"]');
  await page.fill('#phoneInput', '2025550104');
  await page.click('#screenSubmitBtn');
  
  // Wait for screening toast to appear
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join('screenshots', 'toast_light_mode_fixed.png') });

  // Switch to dark mode to verify toast there too
  await page.evaluate(() => window.applyTheme('dark'));
  await page.evaluate(() => toast('Mock screening cleared. Triggering multi-match customer lookup...'));
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join('screenshots', 'toast_dark_mode_fixed.png') });

  console.log('Toast verification screenshots captured.');
  await browser.close();
})().catch(err => {
  console.error(err);
  process.exit(1);
});


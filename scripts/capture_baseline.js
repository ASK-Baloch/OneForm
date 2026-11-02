const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  
  // 1. Overview
  await page.goto('http://127.0.0.1:3000');
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join('screenshots', 'baseline_overview.png') });

  // 2. Intake step 1 & 2
  await page.click('button[data-page="intake"]');
  await page.waitForTimeout(400);
  await page.fill('#phoneInput', '2025550144');
  await page.click('#screenSubmitBtn');
  await page.waitForSelector('.candidate-card-v2', { timeout: 8000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join('screenshots', 'baseline_intake.png'), fullPage: true });

  // 3. Submissions
  await page.click('button[data-page="submissions"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join('screenshots', 'baseline_submissions.png') });

  // 4. QA
  await page.click('button[data-page="qa"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join('screenshots', 'baseline_qa.png') });

  console.log('Baseline screenshots captured successfully.');
  await browser.close();
})().catch(e => {
  console.error('Error capturing baseline:', e);
  process.exit(1);
});


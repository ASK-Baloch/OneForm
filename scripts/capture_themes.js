const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  // Test both dark and light modes
  const themes = ['dark', 'light'];

  for (const theme of themes) {
    console.log(`Capturing pages for theme: ${theme}`);
    await page.goto('http://127.0.0.1:3000');
    await page.waitForTimeout(400);

    // Apply theme
    await page.evaluate((t) => window.applyTheme(t), theme);
    await page.waitForTimeout(300);

    // 1. Dashboard / Overview
    await page.click('button[data-page="overview"]');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join('screenshots', `redesign_overview_${theme}.png`) });

    // 2. Intake with Cleared Number & Multiple Candidates
    await page.click('button[data-page="intake"]');
    await page.waitForTimeout(300);
    await page.fill('#phoneInput', '2025550144');
    await page.click('#screenSubmitBtn');
    await page.waitForSelector('.candidate-card-v2', { timeout: 8000 });
    await page.waitForTimeout(400);

    // Select candidate fields to verify selection styling
    const firstTile = page.locator('#cand_card_CND-0144-A button.field-tile-btn:has-text("First Name")');
    if (await firstTile.count() > 0) {
      await firstTile.click();
    }
    const ageTile = page.locator('#cand_card_CND-0144-B button.field-tile-btn:has-text("Reported Age")');
    if (await ageTile.count() > 0) {
      await ageTile.click();
    }
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join('screenshots', `redesign_intake_step2_${theme}.png`), fullPage: true });

    // 3. Submissions
    await page.click('button[data-page="submissions"]');
    await page.waitForTimeout(300);
    // Fill search to check input readability
    await page.fill('#subSearchInput', 'Thomas');
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join('screenshots', `redesign_submissions_${theme}.png`) });

    // 4. QA
    await page.click('button[data-page="qa"]');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join('screenshots', `redesign_qa_${theme}.png`) });
  }

  console.log('All theme verification screenshots generated successfully.');
  await browser.close();
})().catch(err => {
  console.error('Theme capture failed:', err);
  process.exit(1);
});


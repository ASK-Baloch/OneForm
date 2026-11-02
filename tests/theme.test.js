const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const TEST_DB = path.join(__dirname, 'theme_test.json');
process.env.ONEFORM_DATA_PATH = TEST_DB;
process.env.NODE_ENV = 'test';

const lib = require('../lib');
const server = require('../server');

function cleanDB() {
  try { fs.unlinkSync(TEST_DB); } catch (e) {}
  try { fs.unlinkSync(TEST_DB + '.tmp'); } catch (e) {}
}

test.beforeEach(() => { cleanDB(); });
test.after(() => { cleanDB(); });

test('Theme System: Toggle, Persistence, and Input Contrast in Dark & Light Modes', { timeout: 30000 }, async () => {
  const PORT = 3295;
  await new Promise(r => server.listen(PORT, '127.0.0.1', r));

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  try {
    await page.goto(`http://127.0.0.1:${PORT}`);

    // Default theme should be dark
    const initialTheme = await page.evaluate(() => document.documentElement.getAttribute('data-theme') || 'dark');
    assert.equal(initialTheme, 'dark');

    // Click theme toggle button to switch to light mode
    const toggleBtn = page.locator('#themeToggleBtn');
    assert.equal(await toggleBtn.isVisible(), true, 'Theme toggle button must be visible in header');
    await toggleBtn.click();
    await page.waitForTimeout(100);

    // Verify root attribute updated to light
    const lightTheme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    assert.equal(lightTheme, 'light', 'Theme should switch to light');
    assert.equal(await page.textContent('#themeLabel'), 'Dark Mode');

    // Verify localStorage persistence
    const savedTheme = await page.evaluate(() => localStorage.getItem('oneform_theme'));
    assert.equal(savedTheme, 'light', 'Theme preference should be persisted in localStorage');

    // Test input contrast in light mode
    await page.click('button[data-page="intake"]');
    await page.fill('#phoneInput', '2025550104');
    await page.waitForTimeout(200);

    const lightStyles = await page.$eval('#phoneInput', el => {
      const s = window.getComputedStyle(el);
      return { color: s.color, bg: s.backgroundColor };
    });
    // Dark slate text on pure white background
    assert(lightStyles.color.includes('15, 23, 42'), 'Text must be dark slate in light mode');
    assert(lightStyles.bg.includes('255, 255, 255'), 'Background must be white in light mode');

    // Toggle back to dark mode
    await toggleBtn.click();
    await page.waitForTimeout(250);
    const darkTheme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    assert.equal(darkTheme, 'dark', 'Theme should switch back to dark');
    assert.equal(await page.textContent('#themeLabel'), 'Light Mode');

    const darkStyles = await page.$eval('#phoneInput', el => {
      const s = window.getComputedStyle(el);
      return { color: s.color, bg: s.backgroundColor };
    });
    // Light text on dark background
    assert(darkStyles.color.includes('248, 250, 252') || darkStyles.color.includes('255, 255, 255'), 'Text must be light in dark mode');
    assert(darkStyles.bg.includes('11, 15, 23'), 'Background must be dark in dark mode');

  } finally {
    await browser.close();
    server.close();
  }
});

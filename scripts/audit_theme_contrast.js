const { chromium } = require('playwright');
const assert = require('assert');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:3000');

  for (const theme of ['dark', 'light']) {
    await page.evaluate(t => window.applyTheme(t), theme);
    await page.click('button[data-page="intake"]');
    await page.fill('#phoneInput', '2025550104');

    const inputStyle = await page.$eval('#phoneInput', el => {
      const s = window.getComputedStyle(el);
      return {
        color: s.color,
        backgroundColor: s.backgroundColor,
        borderColor: s.borderColor,
        caretColor: s.caretColor
      };
    });

    console.log(`[${theme.toUpperCase()}] input styles:`, inputStyle);

    if (theme === 'dark') {
      // In dark mode, text must be light (#f8fafc -> rgb(248, 250, 252))
      assert(inputStyle.color.includes('248, 250, 252') || inputStyle.color.includes('255, 255, 255'), 'Dark mode text should be bright white');
      // Background must be dark (#0b0f17 -> rgb(11, 15, 23))
      assert(inputStyle.backgroundColor.includes('11, 15, 23'), 'Dark mode bg should be dark');
    } else {
      // In light mode, text must be dark slate (#0f172a -> rgb(15, 23, 42))
      assert(inputStyle.color.includes('15, 23, 42'), 'Light mode text should be dark slate');
      // Background must be white (rgb(255, 255, 255))
      assert(inputStyle.backgroundColor.includes('255, 255, 255'), 'Light mode bg should be white');
    }
  }

  await browser.close();
  console.log('✓ Input contrast and readability audit passed for both dark and light modes.');
})().catch(err => {
  console.error('Audit failed:', err);
  process.exit(1);
});


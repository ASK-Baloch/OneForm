import { test, expect } from '@playwright/test';

test.describe('OneForm End-to-End Visual & Portal Automation', () => {
  const BASE_URL = process.env.ONEFORM_BASE_URL || 'http://127.0.0.1:3000';

  test('E2E: Screen 2025550104, auto-prefill, verify, submit, and inspect 4 destination clone forms', async ({ page }) => {
    // 1. Open OneForm Dashboard
    await page.goto(`${BASE_URL}/`);
    await expect(page.locator('h1')).toContainText('Operations overview');

    // 2. Navigate to New Submission
    await page.click('button[data-page="intake"]');
    await expect(page.locator('#phoneInput')).toBeVisible();

    // 3. Screen 2025550104
    await page.fill('#phoneInput', '2025550104');
    await page.click('#screenSubmitBtn');

    // 4. Verify clearance and candidate cards
    await expect(page.locator('.notice.green')).toBeVisible();
    await expect(page.locator('.candidate-card-v2')).toHaveCount(2);

    // Click individual values from candidate records
    await page.click('button.val-btn:has-text("Eleanor") >> nth=0');
    await page.click('button.val-btn:has-text("Vance") >> nth=0');
    await page.click('button.val-btn:has-text("20001") >> nth=0');

    await expect(page.locator('#f_first_name')).toHaveValue('Eleanor');
    await expect(page.locator('#f_last_name')).toHaveValue('Vance');
    await expect(page.locator('#f_zip')).toHaveValue('20001');

    // 5. Agent Verification & Consent checkboxes
    await page.check('#verifyCheck');
    await page.check('#consentCheck');

    // 6. Submit Once
    const submitBtn = page.locator('#submitOnceBtn');
    await expect(submitBtn).toBeEnabled();
    await submitBtn.click();

    // 7. Verify step 5 distribution results
    await expect(page.locator('#step5Results')).toBeVisible();
    await expect(page.locator('.result-tile')).toHaveCount(4);

    // 8. Verify destination clone forms
    await page.goto(`${BASE_URL}/demo/portal-alpha`);
    await expect(page.locator('body')).toContainText('Eleanor');
    await expect(page.locator('body')).toContainText('Vance');

    await page.goto(`${BASE_URL}/demo/portal-beta`);
    await expect(page.locator('body')).toContainText('Eleanor');

    await page.goto(`${BASE_URL}/demo/portal-delta`);
    await expect(page.locator('body')).toContainText('Eleanor');
    await expect(page.locator('body')).toContainText('ARC-OF-');
  });

  test('Compliance: Blocked numbers (2025550101) never prefill or allow submission', async ({ page }) => {
    await page.goto(`${BASE_URL}/`);
    await page.click('button[data-page="intake"]');
    await page.fill('#phoneInput', '2025550101');
    await page.click('#screenSubmitBtn');

    await expect(page.locator('.notice.red')).toContainText('MOCK SCREENING BLOCKED');
    await expect(page.locator('#customerForm input')).toBeDisabled();
    await expect(page.locator('#submitOnceBtn')).toBeDisabled();
  });
});

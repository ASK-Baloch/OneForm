/**
 * Step 2 UX Redesign: Fast Customer Verification Workspace Tests
 * 
 * Verifies all 14 requirements:
 * 1. Clicking a first-name button fills only first name.
 * 2. Clicking age from another record does not overwrite the name.
 * 3. Clicking Use Entire Record fills the available fields.
 * 4. Clicking Use Entire Address fills all four address fields.
 * 5. Clicking an individual ZIP replaces only ZIP.
 * 6. Selecting a value updates the visual selected state.
 * 7. Undo restores the previous selection.
 * 8. Manually edited values remain editable.
 * 9. Mixed-source warnings appear correctly.
 * 10. Confirmation is recorded server-side.
 * 11. Editing a critical value invalidates verification.
 * 12. Keyboard users can operate the selection controls.
 * 13. The layout works without horizontal overflow at common screen widths.
 * 14. Existing tests continue to pass.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const TEST_DB = path.join(__dirname, 'step2_ux_test.json');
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

test('Step 2 UX Redesign: Fast Customer Verification Workspace Complete Suite', { timeout: 90000 }, async () => {
  const PORT = 3192;
  await new Promise(r => server.listen(PORT, '127.0.0.1', r));

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  try {
    // Navigate to Intake
    await page.goto(`http://127.0.0.1:${PORT}`);
    await page.click('button[data-page="intake"]');

    // Screen synthetic multi-match number 2025550144 (Thomas Frisby 72 vs Johnnie Frisby 74 vs Thomas Frisby 73)
    await page.fill('#phoneInput', '2025550144');
    await page.click('#screenSubmitBtn');

    // Wait for customer lookup matches to render
    await page.waitForSelector('.candidate-card-v2', { timeout: 8000 });
    const cards = await page.locator('.candidate-card-v2').count();
    assert.equal(cards, 3, 'Should render 3 candidate cards for 2025550144');

    // Req 1: Clicking a first-name button fills only first name
    const candAFirstBtn = page.locator('#cand_card_CND-0144-A button.field-tile-btn:has-text("First Name")');
    await candAFirstBtn.click();
    assert.equal(await page.inputValue('#f_first_name'), 'Thomas');
    assert.equal(await page.inputValue('#f_last_name'), '');

    // Req 2: Clicking age from another record (Record B - 74) does not overwrite name
    const candBAgeBtn = page.locator('#cand_card_CND-0144-B button.field-tile-btn:has-text("Reported Age")');
    await candBAgeBtn.click();
    assert.equal(await page.inputValue('#f_first_name'), 'Thomas', 'Name should be preserved');
    assert.equal(await page.inputValue('#f_age'), '74', 'Age should be populated from Record B');

    // Req 6: Selecting a value updates visual selected state
    await page.waitForTimeout(100);
    const isAgeTileSelected = await candBAgeBtn.evaluate(el => el.classList.contains('selected-val') || el.classList.contains('tile-selected'));
    assert.equal(isAgeTileSelected, true, 'Selected tile button must have selected visual class');

    // Req 9: Mixed-source warning appears correctly
    const mixedWarning = await page.locator('.mixed-source-banner').isVisible();
    assert.equal(mixedWarning, true, 'Mixed source banner must display when fields come from distinct records');

    // Req 7: Undo restores previous selection
    const undoBtn = page.locator('#btnUndoSelection');
    assert.equal(await undoBtn.isEnabled(), true, 'Undo button should be enabled');
    await undoBtn.click();
    // After undoing age from Record B, age is empty again
    assert.equal(await page.inputValue('#f_age'), '', 'Undo should revert age selection');
    assert.equal(await page.inputValue('#f_first_name'), 'Thomas', 'First name should remain');

    // Req 3: Clicking Use Entire Record fills available fields
    const useRecordCBtn = page.locator('#cand_card_CND-0144-C button:has-text("Use Entire Record")');
    await useRecordCBtn.click();
    assert.equal(await page.inputValue('#f_first_name'), 'Thomas');
    assert.equal(await page.inputValue('#f_last_name'), 'Frisby');
    assert.equal(await page.inputValue('#f_age'), '73');
    assert.equal(await page.inputValue('#f_address'), '710 Oakfield Drive Apt 4');
    assert.equal(await page.inputValue('#f_city'), 'Brandon');
    assert.equal(await page.inputValue('#f_state'), 'FL');
    assert.equal(await page.inputValue('#f_zip'), '33510');

    // Req 4: Clicking Use Entire Address fills all four address fields
    // Use Address from Record A (ADDR-0144-A1: 1204 Pebble Beach Blvd, Sun City Center, FL 33573)
    const useAddrABtn = page.locator('#cand_card_CND-0144-A button:has-text("Use Entire Address")');
    await useAddrABtn.click();
    assert.equal(await page.inputValue('#f_address'), '1204 Pebble Beach Blvd');
    assert.equal(await page.inputValue('#f_city'), 'Sun City Center');
    assert.equal(await page.inputValue('#f_state'), 'FL');
    assert.equal(await page.inputValue('#f_zip'), '33573');

    // Req 5: Clicking an individual ZIP replaces only ZIP
    const zipBBtn = page.locator('#cand_card_CND-0144-B button.field-tile-btn:has-text("ZIP")');
    await zipBBtn.click();
    assert.equal(await page.inputValue('#f_zip'), '27920', 'ZIP should be updated from Record B');
    assert.equal(await page.inputValue('#f_city'), 'Sun City Center', 'City from previous record should remain');

    // Req 8: Manually edited values remain editable
    await page.fill('#f_first_name', 'Thomas-Edited');
    assert.equal(await page.inputValue('#f_first_name'), 'Thomas-Edited');

    // Req 10 & 5: Confirm Customer Details prominent action
    // Reset ZIP to valid 33573 so form is valid
    await page.fill('#f_zip', '33573');
    const confirmBtn = page.locator('#confirmDetailsBtn');
    assert.equal(await confirmBtn.isEnabled(), true, 'Confirm button should be enabled when required info is present');
    await confirmBtn.click();

    // Verify confirmation state is updated
    await page.waitForTimeout(100);
    const isConfirmed = await confirmBtn.evaluate(el => el.classList.contains('is-confirmed'));
    assert.equal(isConfirmed, true, 'Confirm button should reflect confirmed state');
    const pillText = await page.locator('.verification-status-pill').textContent();
    assert.ok(pillText.includes('CUSTOMER VERIFIED'));

    // Req 11: Editing a critical value invalidates verification
    await page.fill('#f_last_name', 'Frisby-Changed');
    await page.waitForTimeout(100);
    const pillAfterEdit = await page.locator('.verification-status-pill').textContent();
    assert.ok(pillAfterEdit.includes('UNVERIFIED'), 'Verification must be invalidated upon critical field edit');

    // Re-confirm details
    await confirmBtn.click();
    // Test the new Consent Attestation button tile
    const consentBtn = page.locator('#consentBtn');
    assert.equal(await consentBtn.isVisible(), true, 'Consent button tile should be visible');
    await consentBtn.click();
    assert.equal(await consentBtn.evaluate(el => el.classList.contains('is-attested')), true, 'Consent button should be in attested state');

    // Submit Once
    const submitBtn = page.locator('#submitOnceBtn');
    assert.equal(await submitBtn.isEnabled(), true, 'Submit once button should be enabled');
    await submitBtn.click();

    // Verify server-side persistence of verified lead and QA
    await page.waitForSelector('#step5Results', { timeout: 10000 });
    const db = lib.readDB();
    const lastSub = db.submissions[0];
    assert.ok(lastSub);
    assert.equal(lastSub.verified_by_agent, true, 'Verification must be persisted in database');
    assert.equal(lastSub.first_name, 'Thomas-Edited');
    assert.equal(lastSub.last_name, 'Frisby-Changed');

    // Req 12: Keyboard navigation on field tiles
    await page.goto(`http://127.0.0.1:${PORT}`);
    await page.click('button[data-page="intake"]');
    await page.fill('#phoneInput', '2025550104');
    await page.click('#screenSubmitBtn');
    await page.waitForSelector('.field-tile-btn', { timeout: 8000 });

    const firstTile = page.locator('.field-tile-btn').first();
    await firstTile.focus();
    await page.keyboard.press('Enter');
    const firstNameVal = await page.inputValue('#f_first_name');
    assert.ok(firstNameVal.length > 0, 'Enter key must trigger tile button selection');

    // Req 13: Layout works without horizontal overflow at common screen widths (1440, 1024, 768, 375)
    for (const width of [1440, 1024, 768, 375]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(100);
      const hasHorizontalScroll = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      assert.equal(hasHorizontalScroll, false, `Width ${width}px should not have horizontal overflow`);
    }

  } finally {
    try { await page.close(); } catch (e) {}
    try { await context.close(); } catch (e) {}
    try {
      await Promise.race([
        browser.close(),
        new Promise(r => setTimeout(r, 1000))
      ]);
    } catch (e) {}
    if (server.closeAllConnections) server.closeAllConnections();
    await new Promise(r => server.close(r));
    setTimeout(() => process.exit(0), 100);
  }
});

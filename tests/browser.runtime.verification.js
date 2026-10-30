/**
 * Step 1 Browser Verification Script
 * Launches server with AUTOMATION_MODE=browser, HEADLESS=true/false, TYPING_PROFILE=SLOW
 * Uses real Google Chrome channel
 * Navigates to the 4 portals, verifies form filling, submitting, and receipt generation.
 */

const http = require('node:http');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

// Ensure unique isolated data path for verification run
const RUNTIME_DB = path.join(__dirname, 'runtime_test_db.json');
process.env.ONEFORM_DATA_PATH = RUNTIME_DB;
process.env.AUTOMATION_MODE = 'browser';
process.env.HEADLESS = process.env.HEADLESS || 'true';
process.env.TYPING_PROFILE = 'SLOW';
process.env.NODE_ENV = 'development';

const server = require('../server');
const lib = require('../lib');

async function runBrowserVerification() {
  console.log('--- Starting Step 1: Real Browser Verification ---');

  // Start HTTP server on dynamic port
  const PORT = 3099;
  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
  console.log(`[RuntimeVerification] Test server listening on http://127.0.0.1:${PORT}`);

  try {
    // 1. Create screening for synthetic multi-match lead Eleanor Vance
    const screening = lib.createScreening({ phone: '2025550104' });
    console.log(`[Screening] Created screening: ${screening.id} (${screening.result})`);
    assert.equal(screening.result, 'CLEARED');

    // 2. Perform customer lookup
    const lookup = await lib.lookupCustomer('2025550104', screening.id);
    console.log(`[Lookup] Candidates found: ${lookup.count}`);
    assert.equal(lookup.count, 2);

    // 3. Assemble canonical verified lead
    const candA = lookup.candidates[0];
    const addr = candA.addresses[0];

    const submissionPayload = {
      screening_id: screening.id,
      candidate_id: candA.candidate_id,
      address_id: addr.address_id,
      verified_by_agent: true,
      verified_at: new Date().toISOString(),
      first_name: candA.first_name,
      last_name: candA.last_name,
      age: candA.age,
      email: candA.email,
      address: addr.street,
      city: addr.city,
      state: addr.state,
      zip: addr.zip,
      agent_name: 'Verified Agent 007',
      agent_id: 'AG-77',
      campaign: 'Medicare • VERIFICATION',
      consent_attested: true,
      idempotency_key: `IDEM-RUNTIME-${Date.now()}`
    };

    const submission = await lib.createSubmission(submissionPayload);
    console.log(`[Submission] Created submission: ${submission.id}`);
    assert.equal(submission.deliveries.length, 4);

    // 4. Initialize real Playwright browser driver
    const { RealPlaywrightBrowserDriver } = require('../automation');
    const browserDriver = new RealPlaywrightBrowserDriver({
      baseUrl: `http://127.0.0.1:${PORT}`,
      headless: process.env.HEADLESS === 'true',
      profile: 'SLOW'
    });

    console.log('[Browser] Launching real Google Chrome browser...');
    await browserDriver.initBrowser();
    console.log('[Browser] Chrome launched successfully!');

    console.log('[Browser] Opening 4 portal tabs...');
    const tabs = await browserDriver.openFourPortalTabs();
    const tabKeys = Object.keys(tabs);
    console.log(`[Browser] Opened ${tabKeys.length} tabs:`, tabKeys);
    assert.equal(tabKeys.length, 4);

    const db = lib.readDB();

    // 5. Deliver to all 4 destination forms through real browser typing
    const results = {};
    for (const targetId of tabKeys) {
      console.log(`[Browser] Delivering to destination tab: ${targetId}...`);
      // For gamma attempt 1 simulated failure handling
      let res = await browserDriver.deliverToDestination(targetId, submission.canonical, 1, db);
      if (res.status === 'FAILED' && targetId === 'portal_gamma') {
        console.log(`[Browser] Target ${targetId} attempt 1 failed as simulated. Retrying attempt 2...`);
        res = await browserDriver.deliverToDestination(targetId, submission.canonical, 2, db);
      }
      console.log(`[Browser] Target ${targetId} result: ${res.status}, receipt: ${res.receipt}`);
      assert.equal(res.status, 'DELIVERED');
      assert.ok(res.receipt.startsWith('RCPT-'));
      results[targetId] = res.receipt;

      // Update PostgreSQL delivery job receipt
      try {
        const { postgresRepo } = require('../repository');
        if (postgresRepo && postgresRepo.isAvailable()) {
          postgresRepo.updateDeliveryReceipt(submission.id, targetId, res.receipt, 'DELIVERED');
        }
      } catch (_) {}
    }

    // 6. Verify destination portal backends persisted the submitted records
    for (const targetId of tabKeys) {
      const portalRecords = lib.getPortalRecords(targetId);
      console.log(`[Portal:${targetId}] Stored records: ${portalRecords.records.length}`);
      assert.ok(portalRecords.records.length >= 1);
      const rec = portalRecords.records.find(r => r.lead_id === submission.id);
      assert.ok(rec, `Expected lead ${submission.id} to be persisted in ${targetId}`);
      console.log(`[Portal:${targetId}] Confirmed receipt: ${rec.receipt}`);
    }

    // 7. Verify QA records
    const state = lib.summary();
    const qaCase = state.qa.find(q => q.submission_id === submission.id);
    assert.ok(qaCase);
    console.log(`[QA Portal] Verified QA Case: ${qaCase.id}`);

    await browserDriver.close();
    console.log('[Browser] Chrome browser closed gracefully.');
    console.log('--- Step 1: Real Browser Verification PASSED ---');
    server.close();
    return {
      success: true,
      tabsOpened: tabKeys.length,
      receipts: results
    };
  } finally {
    try { server.close(); } catch (e) {}
    try { fs.unlinkSync(RUNTIME_DB); } catch (e) {}
    try { fs.unlinkSync(RUNTIME_DB + '.tmp'); } catch (e) {}
  }
}

if (require.main === module) {
  runBrowserVerification()
    .then(res => {
      console.log('Result:', JSON.stringify(res, null, 2));
      process.exit(0);
    })
    .catch(err => {
      console.error('Browser Verification Error:', err);
      process.exit(1);
    });
}

module.exports = { runBrowserVerification };


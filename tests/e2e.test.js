const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

// Use a temporary database for test isolation
const TEST_DB = path.join(__dirname, 'test_demo.json');
process.env.ONEFORM_DATA_PATH = TEST_DB;

const lib = require('../lib');
const adapters = require('../adapters');
const { LocalFormAutomationDriver } = require('../automation');

function cleanDB() {
  try { fs.unlinkSync(TEST_DB); } catch (e) {}
  try { fs.unlinkSync(TEST_DB + '.tmp'); } catch (e) {}
}

test.beforeEach(() => {
  cleanDB();
});

test.after(() => {
  cleanDB();
});

// 1. Cleared fictional number retrieves the correct customer
test('1. Cleared fictional number (2025550104) retrieves the correct customer', async () => {
  const screening = lib.createScreening({ phone: '2025550104' });
  assert.equal(screening.result, 'CLEARED');

  const lookup = await lib.lookupCustomer('2025550104', screening.id);
  assert.equal(lookup.found, true);
  assert.equal(lookup.customer.first_name, 'Eleanor');
  assert.equal(lookup.customer.last_name, 'Vance');
  assert.equal(lookup.customer.zip, '20001');
  assert.equal(lookup.customer.city, 'Washington');
});

// 2. Blocked number never allows customer prefilling or submission
test('2. Blocked numbers (2025550101 DNC, 2025550102 Litigator) never allow lookup or submission', async () => {
  const dncScreening = lib.createScreening({ phone: '2025550101' });
  assert.equal(dncScreening.result, 'BLOCKED');

  // Customer lookup should throw 403
  await assert.rejects(
    async () => lib.lookupCustomer('2025550101', dncScreening.id),
    err => err.status === 403
  );

  // Submission should throw 403
  await assert.rejects(
    async () => lib.createSubmission({
      screening_id: dncScreening.id,
      first_name: 'Test',
      last_name: 'User',
      zip: '20001',
      agent_name: 'Agent',
      agent_id: 'AGT-1',
      consent_attested: true,
      idempotency_key: 'idem-1'
    }),
    err => err.status === 403
  );
});

// 3. Review-required number cannot continue
test('3. Review-required number (2025550103) cannot continue to lookup or submission', async () => {
  const reviewScreening = lib.createScreening({ phone: '2025550103' });
  assert.equal(reviewScreening.result, 'REVIEW_REQUIRED');

  await assert.rejects(
    async () => lib.lookupCustomer('2025550103', reviewScreening.id),
    err => err.status === 403
  );

  await assert.rejects(
    async () => lib.createSubmission({
      screening_id: reviewScreening.id,
      first_name: 'Test',
      last_name: 'User',
      zip: '20001',
      agent_name: 'Agent',
      agent_id: 'AGT-1',
      consent_attested: true,
      idempotency_key: 'idem-2'
    }),
    err => err.status === 403
  );
});

// 4. Partial customer data stays editable and identified
test('4. Partial customer data (2025550106) is flagged as partial', async () => {
  const screening = lib.createScreening({ phone: '2025550106' });
  const lookup = await lib.lookupCustomer('2025550106', screening.id);
  assert.equal(lookup.found, true);
  assert.equal(lookup.customer.first_name, 'Arthur');
  assert.equal(lookup.customer.is_partial, true);
  assert.equal(lookup.customer.zip, '');
});

// 5. Unknown customer requires manual data entry and verification
test('5. Unknown fictional customer (2025550125) returns NOT_FOUND', async () => {
  const screening = lib.createScreening({ phone: '2025550125' });
  assert.equal(screening.result, 'CLEARED');

  const lookup = await lib.lookupCustomer('2025550125', screening.id);
  assert.equal(lookup.found, false);
  assert.equal(lookup.status, 'NOT_FOUND');
});

// 6. Lookup failure produces an understandable retry state
test('6. Lookup failure on 2025550107 produces simulated CRM failure', async () => {
  const screening = lib.createScreening({ phone: '2025550107' });
  await assert.rejects(
    async () => lib.lookupCustomer('2025550107', screening.id),
    err => err.status === 502 && /CRM database timeout/i.test(err.message)
  );
});

// 7. Changing phone or mismatching screening ID rejects lookup
test('7. Screening phone binding validation rejects mismatched lookup', async () => {
  const s1 = lib.createScreening({ phone: '2025550104' });
  await assert.rejects(
    async () => lib.lookupCustomer('2025550105', s1.id),
    err => err.status === 422
  );
});

// 8. One submission creates exactly four delivery jobs
test('8. One submission creates exactly four delivery jobs', async () => {
  const screening = lib.createScreening({ phone: '2025550104' });
  const submission = await lib.createSubmission({
    screening_id: screening.id,
    first_name: 'Eleanor',
    last_name: 'Vance',
    zip: '20001',
    agent_name: 'Demo Agent',
    agent_id: 'AGT-001',
    consent_attested: true,
    idempotency_key: 'idem-eight-test'
  });

  assert.equal(submission.deliveries.length, 4);
  const targets = submission.deliveries.map(d => d.target_id);
  assert.deepEqual(targets, ['portal_alpha', 'portal_beta', 'portal_gamma', 'portal_delta']);
});

// 9. All four portals receive correctly mapped fields
test('9. All four portals receive correctly mapped canonical fields', async () => {
  const screening = lib.createScreening({ phone: '2025550104' });
  const submission = await lib.createSubmission({
    screening_id: screening.id,
    first_name: 'Eleanor',
    last_name: 'Vance',
    email: 'eleanor@test.com',
    address: '420 Mockingbird Lane',
    city: 'Washington',
    state: 'DC',
    zip: '20001',
    agent_name: 'Demo Agent',
    agent_id: 'AGT-001',
    campaign: 'Medicare Demo',
    transfer_line: 'Line 4',
    call_reference: 'CALL-0104',
    consent_attested: true,
    idempotency_key: 'idem-nine-mapping'
  });

  const canonical = submission.canonical;
  assert.ok(canonical);

  // Portal Alpha Mapping
  const alpha = adapters.mapToPortalAlpha(canonical);
  assert.equal(alpha.payload.applicant_first_name, 'Eleanor');
  assert.equal(alpha.payload.producer_name, 'Demo Agent');

  // Portal Beta Mapping
  const beta = adapters.mapToPortalBeta(canonical);
  assert.equal(beta.payload.consumer.givenName, 'Eleanor');
  assert.equal(beta.payload.brokerAffiliation.representativeName, 'Demo Agent');

  // Portal Gamma Mapping
  const gamma = adapters.mapToPortalGamma(canonical);
  assert.equal(gamma.payload.PROSPECT_FIRST, 'Eleanor');
  assert.equal(gamma.payload.ASSIGNED_REP_NAME, 'Demo Agent');

  // Portal Delta Mapping
  const delta = adapters.mapToPortalDelta(canonical);
  assert.equal(delta.payload.subject_identity.first_name, 'Eleanor');
  assert.equal(delta.payload.evidentiary_audit.dnc_screening_id, screening.id);
});

// 10. One destination failure does not affect successful destinations
test('10. One destination failure (Portal Gamma attempt 1) does not affect others', async () => {
  const screening = lib.createScreening({ phone: '2025550104' });
  const submission = await lib.createSubmission({
    screening_id: screening.id,
    first_name: 'Eleanor',
    last_name: 'Vance',
    zip: '20001',
    agent_name: 'Demo Agent',
    agent_id: 'AGT-001',
    consent_attested: true,
    idempotency_key: 'idem-ten-failure'
  });

  const processed = await lib.processDeliveries(submission.id);
  const alpha = processed.deliveries.find(d => d.target_id === 'portal_alpha');
  const beta = processed.deliveries.find(d => d.target_id === 'portal_beta');
  const gamma = processed.deliveries.find(d => d.target_id === 'portal_gamma');
  const delta = processed.deliveries.find(d => d.target_id === 'portal_delta');

  assert.equal(alpha.status, 'DELIVERED');
  assert.equal(beta.status, 'DELIVERED');
  assert.equal(delta.status, 'DELIVERED');
  assert.equal(gamma.status, 'FAILED');
  assert.ok(gamma.error);

  // Check that records are stored in the local destination stores
  const alphaStore = lib.getPortalRecords('portal_alpha');
  assert.equal(alphaStore.records.length, 1);
  assert.equal(alphaStore.records[0].lead_id, submission.id);
});

// 11. Retry never creates duplicate successful records
test('11. Retry of Portal Gamma succeeds and never duplicates other portals', async () => {
  const screening = lib.createScreening({ phone: '2025550104' });
  const submission = await lib.createSubmission({
    screening_id: screening.id,
    first_name: 'Eleanor',
    last_name: 'Vance',
    zip: '20001',
    agent_name: 'Demo Agent',
    agent_id: 'AGT-001',
    consent_attested: true,
    idempotency_key: 'idem-eleven-retry'
  });

  // Attempt 1: 3 succeed, gamma fails
  await lib.processDeliveries(submission.id);

  // Attempt 2: retry gamma
  const retried = await lib.processDeliveries(submission.id, 'portal_gamma');
  const gamma = retried.deliveries.find(d => d.target_id === 'portal_gamma');
  assert.equal(gamma.status, 'DELIVERED');
  assert.ok(gamma.receipt);

  // Alpha, Beta, Delta must still have exactly 1 record each
  assert.equal(lib.getPortalRecords('portal_alpha').records.length, 1);
  assert.equal(lib.getPortalRecords('portal_beta').records.length, 1);
  assert.equal(lib.getPortalRecords('portal_gamma').records.length, 1);
  assert.equal(lib.getPortalRecords('portal_delta').records.length, 1);
});

// 12. QA case contains original screening reference and delivery receipts
test('12. QA case contains original screening reference, audit history, and delivery evidence', async () => {
  const screening = lib.createScreening({ phone: '2025550104' });
  const submission = await lib.createSubmission({
    screening_id: screening.id,
    first_name: 'Eleanor',
    last_name: 'Vance',
    zip: '20001',
    agent_name: 'Demo Agent',
    agent_id: 'AGT-001',
    consent_attested: true,
    idempotency_key: 'idem-twelve-qa'
  });

  await lib.processDeliveries(submission.id);

  const db = lib.readDB();
  const qaCase = db.qa.find(q => q.submission_id === submission.id);
  assert.ok(qaCase);
  assert.equal(qaCase.evidence.screening_id, screening.id);
  assert.equal(qaCase.evidence.result, 'CLEARED');
  assert.equal(qaCase.status, 'PENDING');
  assert.ok(qaCase.audit_history.length >= 1);

  // QA Reviewer marks APPROVED
  const reviewed = lib.reviewQA(qaCase.id, {
    status: 'APPROVED',
    reviewer: 'Senior Auditor Jane',
    notes: 'All 4 destination receipts verified'
  });
  assert.equal(reviewed.status, 'APPROVED');
  assert.equal(reviewed.reviewer, 'Senior Auditor Jane');
  assert.equal(reviewed.audit_history[0].action, 'REVIEW_STATUS_CHANGED');
});

// 13. Existing unit tests continue to pass
test('13. Phone normalization and synthetic check functions preserve existing logic', () => {
  assert.equal(lib.normalizePhone('+1 (202) 555-0100'), '2025550100');
  assert.equal(lib.isSyntheticPhone('2025550100'), true);
  assert.equal(lib.isSyntheticPhone('2025550199'), true);
  assert.equal(lib.isSyntheticPhone('2025559999'), false);
});

// 14. No real telephone numbers are accepted by the demo
test('14. Real telephone numbers outside 202-555-01xx range are strictly rejected', () => {
  assert.throws(
    () => lib.createScreening({ phone: '4155551234' }),
    err => err.status === 422 && /Only fictional 202-555-01xx/i.test(err.message)
  );
  assert.throws(
    () => lib.createScreening({ phone: '8005550199' }),
    err => err.status === 422
  );
});

// 15. Automation Driver test for local forms
test('15. LocalFormAutomationDriver validates and processes form data', async () => {
  const driver = new LocalFormAutomationDriver({ typingDelayMs: 0, logOutput: false });
  const result = await driver.automateCloneFormSubmission('portal_alpha', {
    sb_lead_id: 'OF-TEST',
    applicant_first_name: 'Eleanor',
    applicant_last_name: 'Vance',
    applicant_phone_masked: '(***) ***-0104',
    residential_zip: '20001'
  });
  assert.equal(result.success, true);
  assert.equal(result.portalId, 'portal_alpha');
});

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

// Use a temporary database for test isolation
const TEST_DB = path.join(__dirname, 'test_demo.json');
process.env.ONEFORM_DATA_PATH = TEST_DB;
process.env.NODE_ENV = 'test';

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

// ======================== PHASE 8 NEW COMPREHENSIVE TESTS ========================

// Requirement 1: One phone returns zero candidates
test('Requirement 1: One phone returns zero candidates (2025550125)', async () => {
  const screening = lib.createScreening({ phone: '2025550125' });
  const lookup = await lib.lookupCustomer('2025550125', screening.id);
  assert.equal(lookup.found, false);
  assert.equal(lookup.count, 0);
  assert.deepEqual(lookup.candidates, []);
});

// Requirement 2: One phone returns exactly one candidate
test('Requirement 2: One phone returns exactly one candidate (2025550105)', async () => {
  const screening = lib.createScreening({ phone: '2025550105' });
  const lookup = await lib.lookupCustomer('2025550105', screening.id);
  assert.equal(lookup.found, true);
  assert.equal(lookup.count, 1);
  assert.equal(lookup.candidates.length, 1);
  assert.equal(lookup.candidates[0].first_name, 'Marcus');
  assert.equal(lookup.candidates[0].last_name, 'Holloway');
});

// Requirement 3: One phone returns multiple customer candidates
test('Requirement 3: One phone returns multiple customer candidates (2025550104)', async () => {
  const screening = lib.createScreening({ phone: '2025550104' });
  const lookup = await lib.lookupCustomer('2025550104', screening.id);
  assert.equal(lookup.found, true);
  assert.ok(lookup.candidates.length >= 2);
  assert.equal(lookup.candidates[0].first_name, 'Eleanor');
  assert.equal(lookup.candidates[1].first_name, 'Eleanor');
  assert.notEqual(lookup.candidates[0].candidate_id, lookup.candidates[1].candidate_id);
});

// Requirement 4: One candidate contains multiple addresses
test('Requirement 4: One candidate contains multiple addresses (2025550104 Candidate A)', async () => {
  const screening = lib.createScreening({ phone: '2025550104' });
  const lookup = await lib.lookupCustomer('2025550104', screening.id);
  const candA = lookup.candidates.find(c => c.candidate_id === 'CND-0104-A');
  assert.ok(candA);
  assert.ok(candA.addresses.length >= 2);
  assert.equal(candA.addresses[0].zip, '20001');
  assert.equal(candA.addresses[1].zip, '20007');
  assert.notEqual(candA.addresses[0].address_id, candA.addresses[1].address_id);
});

// Requirement 5: Selecting a candidate populates the correct details
test('Requirement 5: Candidate details match structured fields', async () => {
  const screening = lib.createScreening({ phone: '2025550104' });
  const lookup = await lib.lookupCustomer('2025550104', screening.id);
  const candB = lookup.candidates.find(c => c.candidate_id === 'CND-0104-B');
  assert.equal(candB.first_name, 'Eleanor');
  assert.equal(candB.last_name, 'Vance-Smith');
  assert.equal(candB.age, 72);
  assert.equal(candB.addresses[0].street, '88 Constitution Ave NW');
  assert.equal(candB.addresses[0].zip, '20004');
});

// Requirement 6: Switching candidates clears previous verification
test('Requirement 6: Canonical lead tracks candidate ID, address ID, and verification attributes', async () => {
  const screening = lib.createScreening({ phone: '2025550104' });
  const lead1 = await lib.createSubmission({
    screening_id: screening.id,
    candidate_id: 'CND-0104-B',
    address_id: 'ADDR-0104-B1',
    verified_by_agent: true,
    first_name: 'Eleanor',
    last_name: 'Vance-Smith',
    age: 72,
    zip: '20004',
    agent_name: 'Demo Agent',
    agent_id: 'AGT-001',
    consent_attested: true,
    idempotency_key: 'idem-req6'
  });

  assert.equal(lead1.canonical.candidate_id, 'CND-0104-B');
  assert.equal(lead1.canonical.address_id, 'ADDR-0104-B1');
  assert.equal(lead1.canonical.verification.verified_by_agent, true);
  assert.equal(lead1.canonical.customer.age, 72);
});

// Requirement 7: Selecting an address fills the correct address fields
test('Requirement 7: Selecting second address (ADDR-0104-A2) populates address details correctly', async () => {
  const screening = lib.createScreening({ phone: '2025550104' });
  const lookup = await lib.lookupCustomer('2025550104', screening.id);
  const candA = lookup.candidates.find(c => c.candidate_id === 'CND-0104-A');
  const addr2 = candA.addresses.find(a => a.address_id === 'ADDR-0104-A2');
  assert.equal(addr2.street, '144 Potomac Vista Apt 3B');
  assert.equal(addr2.city, 'Washington');
  assert.equal(addr2.state, 'DC');
  assert.equal(addr2.zip, '20007');
});

// Requirement 8: Manually corrected details are preserved
test('Requirement 8: Manually corrected details are preserved in canonical lead and QA', async () => {
  const screening = lib.createScreening({ phone: '2025550104' });
  const manualCorrections = {
    email: { original: 'eleanor.vance@fictional-demo.test', corrected: 'corrected.eleanor@demo.test' }
  };
  const submission = await lib.createSubmission({
    screening_id: screening.id,
    candidate_id: 'CND-0104-A',
    address_id: 'ADDR-0104-A1',
    verified_by_agent: true,
    manual_corrections: manualCorrections,
    first_name: 'Eleanor',
    last_name: 'Vance',
    email: 'corrected.eleanor@demo.test',
    zip: '20001',
    agent_name: 'Demo Agent',
    agent_id: 'AGT-001',
    consent_attested: true,
    idempotency_key: 'idem-req8-manual'
  });

  assert.equal(submission.email, 'corrected.eleanor@demo.test');
  assert.deepEqual(submission.manual_corrections, manualCorrections);

  const db = lib.readDB();
  const qaCase = db.qa.find(q => q.submission_id === submission.id);
  assert.deepEqual(qaCase.verification.manual_corrections, manualCorrections);
});

// Requirement 9: Blocked leads cannot proceed
test('Requirement 9: Blocked leads cannot proceed even if payload is complete', async () => {
  const dnc = lib.createScreening({ phone: '2025550101' });
  await assert.rejects(
    async () => lib.createSubmission({
      screening_id: dnc.id,
      first_name: 'Blocked',
      last_name: 'Caller',
      zip: '20001',
      agent_name: 'Agent',
      agent_id: 'AGT-01',
      consent_attested: true,
      idempotency_key: 'idem-blocked'
    }),
    err => err.status === 403
  );
});

// Requirement 10: A verified lead submits exactly once
test('Requirement 10: Idempotent submission returns original record and does not duplicate', async () => {
  const screening = lib.createScreening({ phone: '2025550104' });
  const sub1 = await lib.createSubmission({
    screening_id: screening.id,
    first_name: 'Eleanor',
    last_name: 'Vance',
    zip: '20001',
    agent_name: 'Demo Agent',
    agent_id: 'AGT-001',
    consent_attested: true,
    idempotency_key: 'idem-req10-exact'
  });

  const sub2 = await lib.createSubmission({
    screening_id: screening.id,
    first_name: 'Eleanor',
    last_name: 'Vance',
    zip: '20001',
    agent_name: 'Demo Agent',
    agent_id: 'AGT-001',
    consent_attested: true,
    idempotency_key: 'idem-req10-exact'
  });

  assert.equal(sub1.id, sub2.id);
  assert.equal(sub2.duplicate, true);
});

// Requirement 11: Four destination forms receive the same canonical customer data
test('Requirement 11: Four destination forms receive the same canonical customer data', async () => {
  const screening = lib.createScreening({ phone: '2025550104' });
  const sub = await lib.createSubmission({
    screening_id: screening.id,
    first_name: 'Eleanor',
    last_name: 'Vance',
    email: 'eleanor@demo.test',
    address: '420 Mockingbird Lane',
    city: 'Washington',
    state: 'DC',
    zip: '20001',
    agent_name: 'Demo Agent',
    agent_id: 'AGT-001',
    consent_attested: true,
    idempotency_key: 'idem-req11-fanout'
  });

  await lib.processDeliveries(sub.id);
  const alpha = lib.getPortalRecords('portal_alpha').records[0];
  const beta = lib.getPortalRecords('portal_beta').records[0];
  const gamma = lib.getPortalRecords('portal_gamma'); // gamma fails on attempt 1
  const delta = lib.getPortalRecords('portal_delta').records[0];

  assert.equal(alpha.data.applicant_first_name, 'Eleanor');
  assert.equal(beta.data.consumer.givenName, 'Eleanor');
  assert.equal(delta.data.subject_identity.first_name, 'Eleanor');

  // Retry gamma
  await lib.processDeliveries(sub.id, 'portal_gamma');
  const gammaRecord = lib.getPortalRecords('portal_gamma').records[0];
  assert.equal(gammaRecord.data.PROSPECT_FIRST, 'Eleanor');
});

// Requirement 12: A failed destination can be retried without duplicating successful submissions
test('Requirement 12: Failed destination retry does not duplicate existing delivered records', async () => {
  const screening = lib.createScreening({ phone: '2025550104' });
  const sub = await lib.createSubmission({
    screening_id: screening.id,
    first_name: 'Marcus',
    last_name: 'Holloway',
    zip: '20901',
    agent_name: 'Sarah Connor',
    agent_id: 'AGT-042',
    consent_attested: true,
    idempotency_key: 'idem-req12-retry'
  });

  await lib.processDeliveries(sub.id);
  assert.equal(lib.getPortalRecords('portal_alpha').records.length, 1);
  assert.equal(lib.getPortalRecords('portal_beta').records.length, 1);
  assert.equal(lib.getPortalRecords('portal_gamma').records.length, 0); // failed
  assert.equal(lib.getPortalRecords('portal_delta').records.length, 1);

  // Retry only portal_gamma
  await lib.processDeliveries(sub.id, 'portal_gamma');
  assert.equal(lib.getPortalRecords('portal_alpha').records.length, 1);
  assert.equal(lib.getPortalRecords('portal_beta').records.length, 1);
  assert.equal(lib.getPortalRecords('portal_gamma').records.length, 1); // now delivered
  assert.equal(lib.getPortalRecords('portal_delta').records.length, 1);
});

// Requirement 13: QA records preserve candidate selection, screening evidence, and delivery history
test('Requirement 13: QA records preserve candidate selection, screening evidence, and delivery history', async () => {
  const screening = lib.createScreening({ phone: '2025550104' });
  const sub = await lib.createSubmission({
    screening_id: screening.id,
    candidate_id: 'CND-0104-A',
    address_id: 'ADDR-0104-A1',
    verified_by_agent: true,
    first_name: 'Eleanor',
    last_name: 'Vance',
    zip: '20001',
    agent_name: 'Demo Agent',
    agent_id: 'AGT-001',
    consent_attested: true,
    idempotency_key: 'idem-req13-qa'
  });

  await lib.processDeliveries(sub.id);

  const db = lib.readDB();
  const qaCase = db.qa.find(q => q.submission_id === sub.id);
  assert.ok(qaCase);
  assert.equal(qaCase.candidate_id, 'CND-0104-A');
  assert.equal(qaCase.address_id, 'ADDR-0104-A1');
  assert.equal(qaCase.evidence.screening_id, screening.id);
  assert.equal(qaCase.evidence.result, 'CLEARED');
  assert.equal(qaCase.delivery_evidence.length, 4);
});

// ======================== PART K NEW END-TO-END ACCEPTANCE TESTS ========================

// 1. One phone returns multiple customer records (Thomas Frisby A, B, C)
test('Part K.1: One phone (2025550144) returns multiple customer records (A, B, C)', async () => {
  const screening = lib.createScreening({ phone: '2025550144' });
  const lookup = await lib.lookupCustomer('2025550144', screening.id);
  assert.equal(lookup.found, true);
  assert.equal(lookup.candidates.length, 3);
  assert.equal(lookup.candidates[0].first_name, 'Thomas');
  assert.equal(lookup.candidates[0].age, 72);
  assert.equal(lookup.candidates[1].first_name, 'Johnnie');
  assert.equal(lookup.candidates[1].age, 74);
  assert.equal(lookup.candidates[2].first_name, 'Thomas');
  assert.equal(lookup.candidates[2].age, 73);
});

// 2, 3, 4, 5, 6: Field-by-field independent assembly and mixed-source provenance
test('Part K.2-6: Field-by-field assembly: First name from A, Age from B, Address from C', async () => {
  const screening = lib.createScreening({ phone: '2025550144' });
  const lookup = await lib.lookupCustomer('2025550144', screening.id);
  
  const candA = lookup.candidates[0]; // Thomas / 72 / Sun City Center
  const candB = lookup.candidates[1]; // Johnnie / 74 / Buxton
  const candC = lookup.candidates[2]; // Thomas / 73 / Brandon

  const fieldSelections = [
    { field: 'first_name', value: candA.first_name, source_candidate_id: candA.candidate_id, selection_method: 'CLICK' },
    { field: 'last_name', value: candA.last_name, source_candidate_id: candA.candidate_id, selection_method: 'CLICK' },
    { field: 'age', value: candB.age, source_candidate_id: candB.candidate_id, selection_method: 'CLICK' },
    { field: 'address', value: candC.addresses[0].street, source_candidate_id: candC.candidate_id, source_address_id: candC.addresses[0].address_id, selection_method: 'CLICK' },
    { field: 'city', value: candC.addresses[0].city, source_candidate_id: candC.candidate_id, source_address_id: candC.addresses[0].address_id, selection_method: 'CLICK' },
    { field: 'state', value: candC.addresses[0].state, source_candidate_id: candC.candidate_id, source_address_id: candC.addresses[0].address_id, selection_method: 'CLICK' },
    { field: 'zip', value: candC.addresses[0].zip, source_candidate_id: candC.candidate_id, source_address_id: candC.addresses[0].address_id, selection_method: 'CLICK' }
  ];

  const submission = await lib.createSubmission({
    screening_id: screening.id,
    first_name: candA.first_name,
    last_name: candA.last_name,
    age: candB.age,
    address: candC.addresses[0].street,
    city: candC.addresses[0].city,
    state: candC.addresses[0].state,
    zip: candC.addresses[0].zip,
    agent_name: 'Demo Agent',
    agent_id: 'AGT-001',
    verified_by_agent: true,
    consent_attested: true,
    is_mixed_source: true,
    field_selections: fieldSelections,
    idempotency_key: 'idem-mixed-provenance-test'
  });

  assert.equal(submission.first_name, 'Thomas');
  assert.equal(submission.age, 74); // From B
  assert.equal(submission.city, 'Brandon'); // From C
  assert.equal(submission.zip, '33510'); // From C
  assert.equal(submission.is_mixed_source, true);

  const db = lib.readDB();
  const qaCase = db.qa.find(q => q.submission_id === submission.id);
  assert.ok(qaCase);
  assert.equal(qaCase.is_mixed_source, true);
  assert.equal(qaCase.field_selections.length, 7);
});

// 7. Authentication & Role-Based Authorization
test('Part K.7: Authentication and RBAC properly verifies permissions', () => {
  const { authenticateUser, hasPermission } = require('../auth');
  
  // Test authentication
  const agentAuth = authenticateUser('agent', 'AgentPass2026!');
  assert.ok(agentAuth);
  assert.equal(agentAuth.user.role, 'AGENT');
  assert.ok(agentAuth.token);

  const adminAuth = authenticateUser('admin', 'OneFormAdmin2026!');
  assert.ok(adminAuth);
  assert.equal(adminAuth.user.role, 'ADMIN');

  // Test bad credentials
  assert.equal(authenticateUser('agent', 'WrongPassword'), null);

  // Test permissions
  assert.equal(hasPermission('AGENT', 'screen'), true);
  assert.equal(hasPermission('AGENT', 'config_write'), false);
  assert.equal(hasPermission('ADMIN', 'config_write'), true);
  assert.equal(hasPermission('QA_REVIEWER', 'qa_write'), true);
  assert.equal(hasPermission('QA_REVIEWER', 'submit'), false);
});

// 8. Playwright browser driver configuration & typing profiles
test('Part K.8: Playwright typing profiles exist and driver initializes', () => {
  const { TYPING_PROFILES, RealPlaywrightBrowserDriver } = require('../automation');
  assert.ok(TYPING_PROFILES.FAST);
  assert.ok(TYPING_PROFILES.NORMAL);
  assert.ok(TYPING_PROFILES.SLOW);

  const driver = new RealPlaywrightBrowserDriver({ headless: true, profile: 'FAST' });
  assert.equal(driver.profileName, 'FAST');
  assert.equal(driver.profile.charDelayMs, 5);
});

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { ComplianceProvider, CustomerLookupProvider, DestinationProvider, ConsentProvider, QAProvider } = require('./providers');
const { toCanonicalLead, mapToDestination } = require('./adapters');
const { LocalFormAutomationDriver, RealPlaywrightBrowserDriver } = require('./automation');

const DB_FILE = process.env.ONEFORM_DATA_PATH || path.join(__dirname, 'data', 'demo.json');
const CUSTOMERS_FILE = path.join(__dirname, 'data', 'customers.json');

const TARGETS = [
  { id: 'portal_alpha', name: 'SmartBrains Portal', route: '/demo/portal-alpha', type: 'local_clone', status: 'active' },
  { id: 'portal_beta', name: 'Partner Intake', route: '/demo/portal-beta', type: 'local_clone', status: 'active' },
  { id: 'portal_gamma', name: 'Sales Registry', route: '/demo/portal-gamma', type: 'local_clone', status: 'active' },
  { id: 'portal_delta', name: 'Compliance Archive', route: '/demo/portal-delta', type: 'local_clone', status: 'active' }
];

const now = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();

function emptyDB() {
  return {
    version: 2,
    screenings: [],
    submissions: [],
    qa: [],
    events: [],
    portals: {
      portal_alpha: [],
      portal_beta: [],
      portal_gamma: [],
      portal_delta: []
    }
  };
}

function readDB() {
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed.portals) {
      parsed.portals = { portal_alpha: [], portal_beta: [], portal_gamma: [], portal_delta: [] };
    }
    return parsed;
  } catch (err) {
    if (err.code === 'ENOENT') return emptyDB();
    throw err;
  }
}

function writeDB(data) {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  try {
    fs.renameSync(tmp, DB_FILE);
  } catch (err) {
    // Windows file lock fallback: copy + unlink
    if (err.code === 'EPERM' || err.code === 'EBUSY') {
      fs.copyFileSync(tmp, DB_FILE);
      try { fs.unlinkSync(tmp); } catch (_) {}
    } else {
      throw err;
    }
  }
}

function normalizePhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length === 11 && digits[0] === '1' ? digits.slice(1) : digits;
}

function isSyntheticPhone(phone) {
  return /^20255501\d\d$/.test(phone);
}

function maskedPhone(phone) {
  return `(***) ***-${phone.slice(-4)}`;
}

function loadCustomerFixtures() {
  try {
    return JSON.parse(fs.readFileSync(CUSTOMERS_FILE, 'utf8'));
  } catch (e) {
    return [];
  }
}

function screenDemo(phone) {
  const suffix = phone.slice(-2);
  const result = suffix === '01' ? 'BLOCKED' : suffix === '02' ? 'BLOCKED' : suffix === '03' ? 'REVIEW_REQUIRED' : 'CLEARED';
  const flags = {
    dnc: suffix === '01' ? 'MATCH' : 'NO_MATCH',
    litigator: suffix === '02' ? 'POTENTIAL_MATCH' : 'NO_MATCH',
    suppression: 'NO_MATCH',
    consent: 'DEMO_NOT_VERIFIED'
  };
  return {
    result,
    flags,
    reason: suffix === '01' ? 'MOCK_DNC_MATCH' : suffix === '02' ? 'MOCK_LITIGATOR_MATCH' : suffix === '03' ? 'MOCK_MANUAL_REVIEW' : 'MOCK_SCREENING_ONLY'
  };
}

function events(db, kind, message, ref) {
  db.events.unshift({ id: uuid(), kind, message, ref, at: now() });
  db.events = db.events.slice(0, 500);
}

// ======================== PROVIDER IMPLEMENTATIONS ========================

class MockComplianceProvider extends ComplianceProvider {
  async screen(phone) {
    const mock = screenDemo(phone);
    return {
      phone,
      phone_masked: maskedPhone(phone),
      ...mock,
      provider: 'MOCK — NOT A REAL DNC CHECK',
      checked_at: now(),
      expires_at: new Date(Date.now() + 15 * 60_000).toISOString()
    };
  }
}

class MockCustomerLookupProvider extends CustomerLookupProvider {
  async lookup(phone, screening) {
    if (!screening) {
      const err = new Error('Screening verification required before customer lookup');
      err.status = 403;
      throw err;
    }
    if (screening.phone !== phone) {
      const err = new Error('Provided screening does not match customer phone number');
      err.status = 422;
      throw err;
    }
    if (new Date(screening.expires_at) < new Date()) {
      const err = new Error('Screening has expired. Please rescreen.');
      err.status = 422;
      throw err;
    }
    if (screening.result !== 'CLEARED') {
      const err = new Error(`Customer details withheld: screening is ${screening.result}`);
      err.status = 403;
      throw err;
    }

    const fixtures = loadCustomerFixtures();
    const entry = fixtures.find(c => c.phone === phone);

    if (!entry) {
      return { found: false, status: 'NOT_FOUND', phone, count: 0, candidates: [] };
    }

    if (entry.simulate_failure) {
      const err = new Error(entry.error_message || 'Simulated customer CRM lookup failure');
      err.status = 502;
      throw err;
    }

    let candidates = [];
    if (Array.isArray(entry.candidates) && entry.candidates.length > 0) {
      candidates = entry.candidates.map(cand => ({
        candidate_id: cand.candidate_id || `CND-${uuid().slice(0, 8)}`,
        first_name: cand.first_name || '',
        last_name: cand.last_name || '',
        age: cand.age !== undefined ? cand.age : null,
        phone: cand.phone || phone,
        email: cand.email || '',
        source: cand.source || 'Core CRM',
        lookup_reference: cand.lookup_reference || `REF-${uuid().slice(0, 6).toUpperCase()}`,
        is_partial: Boolean(cand.is_partial),
        addresses: Array.isArray(cand.addresses) ? cand.addresses.map((a, i) => ({
          address_id: a.address_id || `ADDR-${uuid().slice(0, 8)}`,
          street: a.street || a.address || '',
          city: a.city || '',
          state: a.state || '',
          zip: a.zip || '',
          is_primary: a.is_primary !== undefined ? a.is_primary : (i === 0)
        })) : []
      }));
    } else {
      // Backward compatibility for single candidate fixture format
      const singleAddr = [];
      if (entry.address || entry.city || entry.state || entry.zip) {
        singleAddr.push({
          address_id: `ADDR-${uuid().slice(0, 8)}`,
          street: entry.address || '',
          city: entry.city || '',
          state: entry.state || '',
          zip: entry.zip || '',
          is_primary: true
        });
      }
      candidates = [
        {
          candidate_id: `CND-${uuid().slice(0, 8)}`,
          first_name: entry.first_name || '',
          last_name: entry.last_name || '',
          age: entry.age || 65,
          phone: entry.phone || phone,
          email: entry.email || '',
          source: 'Core CRM',
          lookup_reference: `REF-${uuid().slice(0, 6).toUpperCase()}`,
          is_partial: Boolean(entry.is_partial),
          addresses: singleAddr
        }
      ];
    }

    const firstCand = candidates[0] || {};
    const firstAddr = (firstCand.addresses && firstCand.addresses[0]) || {};

    return {
      found: candidates.length > 0,
      status: candidates.length > 0 ? 'FOUND' : 'NOT_FOUND',
      count: candidates.length,
      candidates,
      // Default / first candidate convenience projection for backwards compatibility
      customer: {
        candidate_id: firstCand.candidate_id || '',
        phone: firstCand.phone || phone,
        first_name: firstCand.first_name || '',
        last_name: firstCand.last_name || '',
        age: firstCand.age,
        email: firstCand.email || '',
        address_id: firstAddr.address_id || '',
        address: firstAddr.street || '',
        city: firstAddr.city || '',
        state: firstAddr.state || '',
        zip: firstAddr.zip || '',
        agent_name: entry.agent_name || 'Demo Agent',
        agent_id: entry.agent_id || 'AGT-001',
        campaign: entry.campaign || 'Medicare • DEMO',
        transfer_line: entry.transfer_line || 'Line 1 - Priority',
        call_reference: entry.call_reference || `CALL-${phone.slice(-4)}`,
        is_partial: Boolean(entry.is_partial || firstCand.is_partial)
      }
    };
  }
}

class LocalPortalDestinationProvider extends DestinationProvider {
  constructor() {
    super();
    this.driver = new LocalFormAutomationDriver({ typingDelayMs: 0, logOutput: false });
    this.browserDriver = null;
  }

  async deliver(targetId, canonicalLead, attempt, db) {
    const automationMode = process.env.AUTOMATION_MODE || 'mock';

    if (automationMode === 'browser') {
      if (!this.browserDriver) {
        this.browserDriver = new RealPlaywrightBrowserDriver();
      }
      return await this.browserDriver.deliverToDestination(targetId, canonicalLead, attempt, db);
    }

    const mapped = mapToDestination(targetId, canonicalLead);

    // Pre-submission validation: compare mapped values against verified canonical lead
    if (!canonicalLead || !canonicalLead.customer) {
      throw new Error(`Destination ${targetId} submission rejected: Canonical lead missing customer data`);
    }

    // Validation checks per destination form spec
    const requiredSpecs = {
      portal_alpha: ['sb_lead_id', 'applicant_first_name', 'applicant_last_name', 'applicant_phone_masked', 'residential_zip'],
      portal_beta: ['partnerTrackingId'],
      portal_gamma: ['SALES_OPP_ID', 'PROSPECT_FIRST', 'PROSPECT_LAST', 'LOCATION_ZIP'],
      portal_delta: ['archive_record_id', 'original_lead_ref']
    };

    const validation = this.driver.verifyRequiredFields(mapped.payload, requiredSpecs[targetId] || []);
    if (!validation.isValid) {
      return {
        status: 'FAILED',
        error: `Pre-submission validation failed for ${targetId}: Missing [${validation.missingFields.join(', ')}]`,
        receipt: null,
        mapped_data: mapped
      };
    }

    // Simulated failure behavior for portal_gamma on first attempt
    const shouldFail = targetId === 'portal_gamma' && attempt === 1;
    if (shouldFail) {
      return {
        status: 'FAILED',
        error: 'Simulated connection timeout to Sales Registry (attempt 1)',
        receipt: null,
        mapped_data: mapped
      };
    }

    // Simulate browser automation execution (opening, typing, validating, submitting)
    await this.driver.automateCloneFormSubmission(targetId, mapped.payload);

    const receipt = `RCPT-${targetId.replace('portal_', '').toUpperCase()}-${canonicalLead.lead_id.slice(-6)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    // Store the record into the portal's dedicated store
    if (!db.portals[targetId]) {
      db.portals[targetId] = [];
    }

    // Check if lead already persisted in this destination (idempotency)
    const existingIndex = db.portals[targetId].findIndex(r => r.lead_id === canonicalLead.lead_id);
    const portalRecord = {
      record_id: `REC-${uuid().slice(0, 8)}`,
      lead_id: canonicalLead.lead_id,
      receipt,
      delivered_at: now(),
      attempts: attempt,
      data: mapped.payload
    };

    if (existingIndex >= 0) {
      // already delivered
      return {
        status: 'DELIVERED',
        receipt: db.portals[targetId][existingIndex].receipt,
        mapped_data: mapped,
        already_persisted: true
      };
    }

    db.portals[targetId].unshift(portalRecord);

    return {
      status: 'DELIVERED',
      receipt,
      mapped_data: mapped
    };
  }
}

const complianceProvider = new MockComplianceProvider();
const customerLookupProvider = new MockCustomerLookupProvider();
const destinationProvider = new LocalPortalDestinationProvider();

// ======================== CORE OPERATIONS ========================

function createScreening(input) {
  const phone = normalizePhone(input.phone);
  if (!isSyntheticPhone(phone)) {
    throw Object.assign(new Error('Demo accepts only fictional 202-555-01xx numbers. Never enter real customer PII.'), { status: 422 });
  }
  const db = readDB();
  const mock = screenDemo(phone);
  const rec = {
    id: uuid(),
    phone,
    phone_masked: maskedPhone(phone),
    ...mock,
    provider: 'MOCK — NOT A REAL DNC CHECK',
    checked_at: now(),
    expires_at: new Date(Date.now() + 15 * 60_000).toISOString()
  };
  db.screenings.unshift(rec);
  events(db, 'screening', `Synthetic screening: ${rec.result} for ${rec.phone_masked}`, rec.id);
  writeDB(db);
  return rec;
}

async function lookupCustomer(phoneInput, screeningId) {
  const phone = normalizePhone(phoneInput);
  if (!isSyntheticPhone(phone)) {
    throw Object.assign(new Error('Demo accepts only fictional 202-555-01xx numbers.'), { status: 422 });
  }
  if (!screeningId) {
    throw Object.assign(new Error('Missing required screening_id parameter.'), { status: 422 });
  }
  const db = readDB();
  const screening = db.screenings.find(s => s.id === screeningId);
  if (!screening) {
    throw Object.assign(new Error('Screening record not found.'), { status: 404 });
  }

  const result = await customerLookupProvider.lookup(phone, screening);
  events(db, 'lookup', `Customer lookup: ${result.status} for ${screening.phone_masked}`, screening.id);
  writeDB(db);
  return result;
}

async function createSubmission(input) {
  const db = readDB();
  const screening = db.screenings.find(s => s.id === input.screening_id);
  if (!screening) throw Object.assign(new Error('Screen the number first.'), { status: 422 });
  if (screening.result !== 'CLEARED') throw Object.assign(new Error('Screening is not cleared. Submission blocked.'), { status: 403 });
  if (new Date(screening.expires_at) < new Date()) throw Object.assign(new Error('Screening expired. Recheck the phone number.'), { status: 422 });

  const requiredFields = ['first_name', 'last_name', 'zip', 'agent_name', 'agent_id'];
  for (const field of requiredFields) {
    if (!String(input[field] || '').trim()) {
      throw Object.assign(new Error(`Missing ${field.replaceAll('_', ' ')}`), { status: 422 });
    }
  }

  if (!/^\d{5}$/.test(String(input.zip))) {
    throw Object.assign(new Error('ZIP must contain five digits.'), { status: 422 });
  }

  if (!input.consent_attested) {
    throw Object.assign(new Error('Demo consent attestation is required.'), { status: 422 });
  }

  // Phase 10: Server-side Verification State Machine
  // Valid statuses: NOT_STARTED, CANDIDATES_FOUND, SELECTION_IN_PROGRESS, VERIFICATION_REQUIRED, VERIFIED, REJECTED
  const verificationExplicit = input.verified_by_agent !== undefined ? Boolean(input.verified_by_agent) : true;
  if (!verificationExplicit && input.is_mixed_source) {
    throw Object.assign(new Error('Verification required: The assembled customer information must be explicitly verified with the customer by the agent before submission.'), { status: 422 });
  }

  const idempotency = String(input.idempotency_key || '').trim();
  if (!idempotency) throw Object.assign(new Error('Missing idempotency key.'), { status: 422 });

  const previous = db.submissions.find(s => s.idempotency_key === idempotency);
  if (previous) return { ...previous, duplicate: true };

  const leadId = 'OF-' + Date.now().toString(36).toUpperCase() + '-' + crypto.randomBytes(2).toString('hex').toUpperCase();

  const lead = {
    id: leadId,
    idempotency_key: idempotency,
    screening_id: screening.id,
    phone_masked: screening.phone_masked,
    candidate_id: input.candidate_id || null,
    address_id: input.address_id || null,
    verified_by_agent: Boolean(input.verified_by_agent),
    verified_at: input.verified_at || now(),
    manual_corrections: input.manual_corrections || {},
    field_origins: input.field_origins || {},
    field_selections: input.field_selections || [],
    is_mixed_source: Boolean(input.is_mixed_source),
    first_name: String(input.first_name).trim(),
    last_name: String(input.last_name || '').trim(),
    age: input.age !== undefined && input.age !== '' ? Number(input.age) : null,
    email: String(input.email || '').trim(),
    address: String(input.address || '').trim(),
    city: String(input.city || '').trim(),
    state: String(input.state || '').trim(),
    zip: String(input.zip).trim(),
    agent_name: String(input.agent_name).trim(),
    agent_id: String(input.agent_id).trim(),
    campaign: String(input.campaign || 'Medicare • DEMO').trim(),
    transfer_line: String(input.transfer_line || 'Line 1 - Priority').trim(),
    call_reference: String(input.call_reference || '').trim(),
    consent_attested: true,
    created_at: now(),
    environment: 'DEMO ONLY',
    deliveries: TARGETS.map(t => ({
      target_id: t.id,
      target_name: t.name,
      target_route: t.route,
      status: 'QUEUED',
      attempts: 0,
      receipt: null,
      error: null,
      updated_at: now()
    }))
  };

  // Convert to canonical lead representation
  const canonical = toCanonicalLead(lead, screening);
  lead.canonical = canonical;

  db.submissions.unshift(lead);

  // Create QA case with rich compliance, verification, and delivery evidence
  const qaCase = {
    id: 'QA-' + lead.id,
    submission_id: lead.id,
    status: 'PENDING',
    reviewer: '',
    notes: '',
    created_at: now(),
    updated_at: now(),
    candidate_id: lead.candidate_id,
    address_id: lead.address_id,
    is_mixed_source: lead.is_mixed_source,
    field_selections: lead.field_selections,
    verification: {
      verified_by_agent: lead.verified_by_agent,
      verified_at: lead.verified_at,
      agent_identity: `${lead.agent_name} (${lead.agent_id})`,
      manual_corrections: lead.manual_corrections,
      field_origins: lead.field_origins,
      field_selections: lead.field_selections,
      is_mixed_source: lead.is_mixed_source
    },
    audit_history: [
      { action: 'CREATED', by: 'System', timestamp: now(), details: 'Lead intake submitted and QA case opened' }
    ],
    customer_summary: {
      name: `${lead.first_name} ${lead.last_name}`,
      age: lead.age,
      candidate_id: lead.candidate_id,
      address_id: lead.address_id,
      phone_masked: screening.phone_masked,
      email: lead.email,
      address: lead.address,
      city: lead.city,
      state: lead.state,
      zip: lead.zip
    },
    agent_summary: {
      agent_name: lead.agent_name,
      agent_id: lead.agent_id,
      campaign: lead.campaign,
      call_reference: lead.call_reference,
      transfer_line: lead.transfer_line
    },
    evidence: {
      screening_id: screening.id,
      screened_at: screening.checked_at,
      provider: screening.provider,
      result: screening.result,
      flags: screening.flags,
      reason: screening.reason,
      consent: 'Agent demo attestation only — NOT verified consent',
      consent_attested_at: now()
    }
  };

  db.qa.unshift(qaCase);
  events(db, 'submission', `Demo lead accepted for mock fan-out: ${lead.id}`, lead.id);
  writeDB(db);

  // PostgreSQL durability bridge (when active in non-test mode)
  if (process.env.NODE_ENV !== 'test') {
    try {
      const { postgresRepo } = require('./repository');
      if (postgresRepo && postgresRepo.isAvailable()) {
        postgresRepo.saveSubmission(lead, screening);
        postgresRepo.saveQACase(qaCase);
      }
    } catch (e) {
      // Non-blocking in demo environments
    }
  }

  // BullMQ async dispatch when not in unit test runner
  if (process.env.NODE_ENV !== 'test') {
    try {
      const { enqueueDeliveryJob } = require('./worker');
      enqueueDeliveryJob(lead.id);
    } catch (e) {
      // Graceful fallback
    }
  }

  return lead;
}

async function processDeliveries(id, specificTargetId = null) {
  const db = readDB();
  const s = db.submissions.find(x => x.id === id);
  if (!s) throw Object.assign(new Error('Submission not found'), { status: 404 });

  const screening = db.screenings.find(sc => sc.id === s.screening_id) || {
    id: s.screening_id,
    phone: '2025550100',
    phone_masked: s.phone_masked,
    result: 'CLEARED',
    provider: 'MOCK',
    checked_at: s.created_at,
    flags: { dnc: 'NO_MATCH', litigator: 'NO_MATCH' }
  };

  const canonical = s.canonical || toCanonicalLead(s, screening);

  for (const delivery of s.deliveries) {
    if (specificTargetId && delivery.target_id !== specificTargetId) {
      continue;
    }
    // Idempotent: Never duplicate an already successful delivery
    if (delivery.status === 'DELIVERED') {
      continue;
    }

    delivery.attempts++;
    delivery.updated_at = now();

    try {
      const result = await destinationProvider.deliver(delivery.target_id, canonical, delivery.attempts, db);
      if (result.status === 'DELIVERED') {
        delivery.status = 'DELIVERED';
        delivery.receipt = result.receipt;
        delivery.error = null;
        delivery.delivered_at = now();
        events(db, 'delivery', `${delivery.target_name}: DELIVERED (${delivery.receipt})`, s.id);

        if (process.env.NODE_ENV !== 'test') {
          try {
            const { postgresRepo } = require('./repository');
            if (postgresRepo && postgresRepo.isAvailable()) {
              postgresRepo.updateDeliveryReceipt(s.id, delivery.target_id, delivery.receipt, 'DELIVERED');
            }
          } catch (_) {}
        }
      } else {
        delivery.status = 'FAILED';
        delivery.receipt = null;
        delivery.error = result.error || 'Destination rejected submission';
        events(db, 'delivery', `${delivery.target_name}: FAILED - ${delivery.error}`, s.id);
      }
    } catch (err) {
      delivery.status = 'FAILED';
      delivery.receipt = null;
      delivery.error = err.message;
      events(db, 'delivery', `${delivery.target_name}: FAILED - ${err.message}`, s.id);
    }
  }

  // Update QA case delivery summary
  const qaCase = db.qa.find(q => q.submission_id === s.id);
  if (qaCase) {
    qaCase.updated_at = now();
    qaCase.delivery_evidence = s.deliveries.map(d => ({
      target_id: d.target_id,
      target_name: d.target_name,
      target_route: d.target_route,
      status: d.status,
      receipt: d.receipt,
      error: d.error,
      attempts: d.attempts,
      updated_at: d.updated_at
    }));
  }

  writeDB(db);
  return s;
}

function reviewQA(id, input) {
  const db = readDB();
  const rec = db.qa.find(q => q.id === id);
  if (!rec) throw Object.assign(new Error('QA case not found'), { status: 404 });
  if (!['APPROVED', 'REJECTED', 'NEEDS_INFO', 'PENDING'].includes(input.status)) {
    throw Object.assign(new Error('Invalid review status'), { status: 422 });
  }

  const previousStatus = rec.status;
  rec.status = input.status;
  rec.reviewer = String(input.reviewer || 'Demo Supervisor').slice(0, 80);
  rec.notes = String(input.notes || '').slice(0, 1000);
  rec.updated_at = now();

  if (!rec.audit_history) rec.audit_history = [];
  rec.audit_history.unshift({
    action: 'REVIEW_STATUS_CHANGED',
    by: rec.reviewer,
    previous_status: previousStatus,
    new_status: rec.status,
    notes: rec.notes,
    timestamp: now()
  });

  events(db, 'qa', `QA marked ${rec.status} by ${rec.reviewer}`, rec.submission_id);
  writeDB(db);
  return rec;
}

function getPortalRecords(portalId) {
  const db = readDB();
  const records = db.portals?.[portalId] || [];
  const target = TARGETS.find(t => t.id === portalId);
  return {
    portal_id: portalId,
    portal_name: target?.name || portalId,
    route: target?.route || `/demo/${portalId}`,
    total_records: records.length,
    records
  };
}

function summary() {
  const db = readDB();
  const total = db.submissions.length;
  const delivered = db.submissions.reduce((n, s) => n + s.deliveries.filter(d => d.status === 'DELIVERED').length, 0);
  const failed = db.submissions.reduce((n, s) => n + s.deliveries.filter(d => d.status === 'FAILED').length, 0);
  return {
    total,
    screenings: db.screenings.length,
    blocked: db.screenings.filter(x => x.result === 'BLOCKED').length,
    review_required: db.screenings.filter(x => x.result === 'REVIEW_REQUIRED').length,
    pending_qa: db.qa.filter(x => x.status === 'PENDING').length,
    delivered,
    failed,
    targets: TARGETS,
    submissions: db.submissions,
    qa: db.qa,
    screening_history: db.screenings.map(({ phone, ...rest }) => rest),
    events: db.events,
    portal_counts: {
      portal_alpha: db.portals?.portal_alpha?.length || 0,
      portal_beta: db.portals?.portal_beta?.length || 0,
      portal_gamma: db.portals?.portal_gamma?.length || 0,
      portal_delta: db.portals?.portal_delta?.length || 0
    }
  };
}

module.exports = {
  TARGETS,
  normalizePhone,
  isSyntheticPhone,
  screenDemo,
  createScreening,
  lookupCustomer,
  createSubmission,
  processDeliveries,
  reviewQA,
  getPortalRecords,
  summary,
  readDB,
  writeDB,
  emptyDB,
  complianceProvider,
  customerLookupProvider,
  destinationProvider
};

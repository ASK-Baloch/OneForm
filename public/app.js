const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

let store = {
  total: 0, screenings: 0, blocked: 0, review_required: 0, pending_qa: 0,
  delivered: 0, failed: 0, submissions: [], qa: [], events: [],
  targets: [], screening_history: [], portal_counts: {}
};

let page = 'overview';
let qaFilter = 'ALL';
let submissionSearchQuery = '';
let qaSearchQuery = '';

let intake = {
  phone: '',
  screening: null,
  screening_id: null,
  lookupStatus: 'IDLE', // IDLE | LOADING | FOUND | NOT_FOUND | FAILED | BLOCKED
  lookupError: null,
  candidates: [],
  selectedCandidateId: null,
  selectedAddressId: null,
  expandedAddresses: {}, // { [candidateId]: boolean }
  isPartial: false,
  verifiedByAgent: false,
  verifiedAt: null,
  prefilledFields: {},   // { [field]: boolean }
  editedFields: {},      // { [field]: boolean }
  fieldOrigins: {},      // { [field]: 'RETRIEVED' | 'SELECTED' | 'MANUAL' | 'UNAVAILABLE' }
  fieldProvenance: {},   // { [field]: { field, value, source_candidate_id, source_address_id, selection_method, original_value } }
  manualCorrections: {}, // { [field]: { original: any, corrected: any } }
  formData: {
    first_name: '',
    last_name: '',
    age: '',
    email: '',
    address: '',
    city: '',
    state: '',
    zip: '',
    agent_name: 'Operations Agent',
    agent_id: 'AGT-001',
    campaign: 'Medicare Advantage Intake',
    transfer_line: 'Line 1 - Priority Intake',
    call_reference: '',
    consent_attested: false
  },
  workerStatuses: {
    portal_alpha: { status: 'QUEUED', message: 'Waiting for submission...', step: 0 },
    portal_beta: { status: 'QUEUED', message: 'Waiting for submission...', step: 0 },
    portal_gamma: { status: 'QUEUED', message: 'Waiting for submission...', step: 0 },
    portal_delta: { status: 'QUEUED', message: 'Waiting for submission...', step: 0 }
  },
  lastSubmission: null
};

const pill = (txt) => {
  const upper = String(txt || '').toUpperCase();
  const cls = /CLEARED|DELIVERED|APPROVED|CONNECTED|FOUND|VERIFIED/.test(upper) ? 'good' :
              /BLOCKED|FAILED|REJECTED/.test(upper) ? 'bad' :
              /REVIEW|PENDING|QUEUED|NEEDS_INFO|PARTIAL|UNVERIFIED|OPENING|FILLING|VALIDATING|SUBMITTING/.test(upper) ? 'warn' : 'blue';
  return `<span class="tag ${cls}">${esc(String(txt || '').replaceAll('_', ' '))}</span>`;
};

const date = (v) => v ? new Date(v).toLocaleString('en-US', {
  month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
}) : '—';

const toast = (text) => {
  const el = $('#toast');
  el.textContent = text;
  el.style.display = 'block';
  clearTimeout(window.__toast);
  window.__toast = setTimeout(() => el.style.display = 'none', 4500);
};

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return data;
}

async function refresh() {
  try {
    store = await api('/api/state');
    $('#qaCount').textContent = store.pending_qa;
  } catch (err) {
    console.error('Failed to refresh state:', err);
  }
}

function go(name) {
  page = name;
  document.querySelectorAll('nav button[data-page]').forEach(btn =>
    btn.classList.toggle('active', btn.dataset.page === name)
  );
  $('#crumb').textContent = ({
    overview: 'Dashboard',
    intake: 'New Lead Intake',
    submissions: 'Submissions',
    qa: 'QA & Compliance Review',
    integrations: 'Integrations & Providers',
    activity: 'Activity Log'
  })[name] || name;
  render();
  window.scrollTo(0, 0);
}

function heading(title, subtitle, action = '') {
  return `<div class="heading">
    <div class="heading-title-group">
      <div class="heading-top-tag">OneForm Operations v2.0</div>
      <h1>${title}</h1>
      <p class="sub">${subtitle}</p>
    </div>
    ${action}
  </div>`;
}

const newBtn = `<button class="btn primary" onclick="resetIntake();go('intake')">
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
  New Lead Submission
</button>`;

function resetIntake() {
  intake = {
    phone: '',
    screening: null,
    screening_id: null,
    lookupStatus: 'IDLE',
    lookupError: null,
    candidates: [],
    selectedCandidateId: null,
    selectedAddressId: null,
    expandedAddresses: {},
    isPartial: false,
    verifiedByAgent: false,
    verifiedAt: null,
    prefilledFields: {},
    editedFields: {},
    fieldOrigins: {},
    fieldProvenance: {},
    manualCorrections: {},
    formData: {
      first_name: '',
      last_name: '',
      age: '',
      email: '',
      address: '',
      city: '',
      state: '',
      zip: '',
      agent_name: 'Operations Agent',
      agent_id: 'AGT-001',
      campaign: 'Medicare Advantage Intake',
      transfer_line: 'Line 1 - Priority Intake',
      call_reference: '',
      consent_attested: false
    },
    workerStatuses: {
      portal_alpha: { status: 'QUEUED', message: 'Waiting for submission...', step: 0 },
      portal_beta: { status: 'QUEUED', message: 'Waiting for submission...', step: 0 },
      portal_gamma: { status: 'QUEUED', message: 'Waiting for submission...', step: 0 },
      portal_delta: { status: 'QUEUED', message: 'Waiting for submission...', step: 0 }
    },
    lastSubmission: null
  };
}

// ========================== OVERVIEW / DASHBOARD ==========================

function renderOverview() {
  const latest = store.submissions.slice(0, 5);
  return heading('Compliance & Intake Operations', 'Automated compliance screening, verified multi-match CRM prefill, and multi-portal distribution.', newBtn) +
    `<!-- METRICS GRID -->
    <div class="metrics">
      <div class="metric">
        <div class="metric-head">Total Canonical Leads <span class="metric-icon">▥</span></div>
        <div class="num">${store.total}</div>
        <div class="desc">Intake records created</div>
      </div>
      <div class="metric">
        <div class="metric-head">Destination Deliveries <span class="metric-icon">✓</span></div>
        <div class="num">${store.delivered}</div>
        <div class="desc">Delivered across 4 portal forms</div>
      </div>
      <div class="metric">
        <div class="metric-head">Compliance Stops <span class="metric-icon">⊘</span></div>
        <div class="num">${store.blocked}</div>
        <div class="desc">DNC & Litigator blocked calls</div>
      </div>
      <div class="metric">
        <div class="metric-head">Pending QA Audits <span class="metric-icon">◷</span></div>
        <div class="num">${store.pending_qa}</div>
        <div class="desc">Cases awaiting supervisor review</div>
      </div>
    </div>

    <!-- FOUR PORTALS QUICK STATUS BAR -->
    <div class="portal-cards-bar">
      <div class="portal-card-mini">
        <div class="title">1. SmartBrains (Alpha)</div>
        <div class="count">${store.portal_counts?.portal_alpha || 0} leads</div>
        <a href="/demo/portal-alpha" target="_blank" class="linkish">Open Portal Form ↗</a>
      </div>
      <div class="portal-card-mini">
        <div class="title">2. Partner Intake (Beta)</div>
        <div class="count">${store.portal_counts?.portal_beta || 0} leads</div>
        <a href="/demo/portal-beta" target="_blank" class="linkish">Open Portal Form ↗</a>
      </div>
      <div class="portal-card-mini">
        <div class="title">3. Sales Registry (Gamma)</div>
        <div class="count">${store.portal_counts?.portal_gamma || 0} leads</div>
        <a href="/demo/portal-gamma" target="_blank" class="linkish">Open Portal Form ↗</a>
      </div>
      <div class="portal-card-mini">
        <div class="title">4. Compliance Archive (Delta)</div>
        <div class="count">${store.portal_counts?.portal_delta || 0} leads</div>
        <a href="/demo/portal-delta" target="_blank" class="linkish">Open Portal Form ↗</a>
      </div>
    </div>

    <div class="columns">
      <section class="panel">
        <div class="panel-title">
          <h2>Recent Submissions</h2>
          <button class="linkish" onclick="go('submissions')">View all leads ↗</button>
        </div>
        ${latest.length ? `
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>LEAD ID</th>
                  <th>CUSTOMER</th>
                  <th>PHONE</th>
                  <th>CANDIDATE ID</th>
                  <th>FOUR DELIVERIES</th>
                  <th>ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                ${latest.map(s => `
                  <tr>
                    <td><strong>${esc(s.id)}</strong></td>
                    <td>${esc(s.first_name)} ${esc(s.last_name)}</td>
                    <td>${esc(s.phone_masked)}</td>
                    <td><code>${esc(s.candidate_id || 'MANUAL')}</code></td>
                    <td>${pill(s.deliveries.filter(x => x.status === 'DELIVERED').length + '/4 DELIVERED')}</td>
                    <td><button class="btn secondary sm" onclick="deliver('${esc(s.id)}')">View / Retry</button></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : empty('No submissions yet', 'Click "New Lead Submission" above to begin lead intake.')}
      </section>

      <section class="panel">
        <div class="panel-title">
          <h2>Compliance Audit Stream</h2>
          <small>Live event feed</small>
        </div>
        <div class="panel-body timeline">
          ${store.events.length ? store.events.slice(0, 7).map(e => `
            <div class="event">
              <span class="event-icon">${e.kind === 'screening' ? '◇' : e.kind === 'qa' ? '✓' : e.kind === 'lookup' ? '🔍' : '↗'}</span>
              <div>
                <b>${esc(e.message)}</b>
                <small>${date(e.at)} · <span class="tiny">${esc(e.ref || '')}</span></small>
              </div>
            </div>
          `).join('') : empty('No activity yet', 'Events appear as you run screenings and fan-out submissions.')}
        </div>
      </section>
    </div>

    <footer>OneForm Platform · Lead intake, screening & multi-portal distribution</footer>`;
}

function empty(title, text) {
  return `<div class="empty">
    <div class="big">◇</div>
    <b>${title}</b>
    <div>${text}</div>
  </div>`;
}

// ========================== INTAKE PAGE (PHASES 1 - 6) ==========================

function renderIntake() {
  const s = intake.screening;
  const result = s?.result;
  const isCleared = result === 'CLEARED';
  const isBlocked = result === 'BLOCKED';
  const isReview = result === 'REVIEW_REQUIRED';
  const fd = intake.formData;

  const isFormValid = isCleared && fd.first_name && fd.last_name && /^\d{5}$/.test(fd.zip) && fd.agent_name && fd.agent_id && fd.consent_attested && intake.verifiedByAgent;

  return heading('New Lead Intake & Multi-Match Verification', 'Compliance screening, multi-match customer resolution, agent verification, and single-click 4-destination distribution.') +
    `<div class="form-split">
      <div>
        <!-- STEP 1: PHONE VERIFICATION & COMPLIANCE -->
        <div class="stage ${s ? 'stage-done' : ''}">
          <div class="stephead">
            <div class="stepindex">1</div>
            <div>
              <h2>Step 1: Phone Verification & Compliance Screening</h2>
              <p>Performs TCPA, DNC, Litigator, and internal suppression clearance prior to intake.</p>
            </div>
          </div>

          <form id="screenForm">
            <div class="grid-form">
              <div class="field">
                <label>Phone Number *</label>
                <input id="phoneInput" name="phone" value="${esc(intake.phone)}" placeholder="(202) 555-0104" required />
              </div>
              <div class="field">
                <label>Screening Engine Provider</label>
                <input value="Automated Compliance Provider" disabled />
              </div>
            </div>

            <div class="samplegrid">
              <button type="button" class="sample" data-phone="2025550104">✓ 0104: Multi-Match (Eleanor Vance - 2 Matches)</button>
              <button type="button" class="sample" data-phone="2025550105">✓ 0105: Single Candidate (Marcus Holloway)</button>
              <button type="button" class="sample" data-phone="2025550108">✓ 0108: Multi-Address (Clara Oswald - 2 Addresses)</button>
              <button type="button" class="sample" data-phone="2025550106">✓ 0106: Partial Record (Arthur Dent)</button>
              <button type="button" class="sample" data-phone="2025550107">⚠️ 0107: Sim Retry (CRM Timeout)</button>
              <button type="button" class="sample" data-phone="2025550125">✓ 0125: Manual Entry (0 Candidates)</button>
              <button type="button" class="sample" data-phone="2025550101">⊘ 0101: DNC Blocked</button>
              <button type="button" class="sample" data-phone="2025550102">⊘ 0102: Litigator Blocked</button>
              <button type="button" class="sample" data-phone="2025550103">◷ 0103: Review Required</button>
            </div>

            <div class="actionrow">
              <button type="submit" class="btn primary" id="screenSubmitBtn">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                Run Compliance Check
              </button>
              <button type="button" class="btn secondary sm" onclick="resetIntake();render()">Clear / Reset</button>
            </div>
          </form>

          ${s ? `
            <div style="margin-top:16px" class="notice ${isCleared ? 'green' : isBlocked ? 'red' : 'amber'}">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
                <strong>${isCleared ? '✓ SCREENING CLEARED' : isBlocked ? '⊘ SCREENING BLOCKED' : '◷ MANUAL REVIEW REQUIRED'}</strong>
                <span class="tiny">${date(s.checked_at)}</span>
              </div>
              <div style="margin-top:4px;font-size:11.5px">
                Reason: <b>${esc(s.reason)}</b> · Provider: <code>${esc(s.provider)}</code> · Screening ID: <code>${esc(s.id)}</code>
              </div>
              ${isBlocked ? '<div style="margin-top:8px;font-weight:bold;color:#f87171">❌ Compliance Block: The intake and submission workflow is strictly disabled for this telephone number.</div>' : ''}
              ${isReview ? '<div style="margin-top:8px;font-weight:bold;color:#fbbf24">⚠️ Manual Review Hold: This number flagged internal review requirements. Customer candidate lookup and submission are blocked.</div>' : ''}
            </div>

            <div class="screening-grid">
              <div class="screening-tile">
                <small>DNC REGISTRY</small>
                <b>${esc(s.flags.dnc)}</b>
              </div>
              <div class="screening-tile">
                <small>KNOWN LITIGATOR</small>
                <b>${esc(s.flags.litigator)}</b>
              </div>
              <div class="screening-tile">
                <small>INTERNAL SUPPRESSION</small>
                <b>${esc(s.flags.suppression)}</b>
              </div>
              <div class="screening-tile">
                <small>CONSENT STATUS</small>
                <b>${esc(s.flags.consent)}</b>
              </div>
            </div>
          ` : ''}
        </div>

        <!-- STEP 2 & STEP 3: MODERN TWO-COLUMN WORKFLOW (PART A & PART B) -->
        <div class="stage ${isCleared ? '' : 'stage-disabled'}">
          <div class="stephead">
            <div class="stepindex">2</div>
            <div>
              <h2>Step 2: Candidate Resolution & Field-by-Field Customer Selection</h2>
              <p>Compare candidates side by side. Click individual values (e.g. name, age, address components) to populate the customer record.</p>
            </div>
          </div>

          ${isCleared ? `
            <div class="lookup-status-banner">
              ${intake.lookupStatus === 'LOADING' ? `
                <div class="notice" style="display:flex;align-items:center;gap:10px">
                  <span class="spinner"></span> Querying customer lookup service for candidate matches on ${esc(s.phone_masked)}...
                </div>
              ` : intake.lookupStatus === 'FOUND' ? `
                <div class="notice green">
                  <strong>✓ Found ${intake.candidates.length} customer candidate${intake.candidates.length === 1 ? '' : 's'}</strong>
                  <div>Click any individual field value to select it, or click "Select All From This Record". Mix-and-match fields as verified with the caller.</div>
                </div>
              ` : intake.lookupStatus === 'NOT_FOUND' ? `
                <div class="notice">
                  <strong>ℹ No candidate records found (0 matches)</strong>
                  Phone ${esc(s.phone_masked)} is cleared, but does not match any existing candidate profile. Enter details manually below.
                </div>
              ` : intake.lookupStatus === 'FAILED' ? `
                <div class="notice red">
                  <strong>⚠️ Candidate lookup failed:</strong> ${esc(intake.lookupError)}
                  <div style="margin-top:8px">
                    <button type="button" class="btn secondary sm" onclick="triggerCustomerLookup('${esc(intake.phone)}', '${esc(intake.screening_id)}')">↻ Retry CRM Lookup</button>
                    <span class="tiny" style="margin-left:8px">Or fallback to manual entry below.</span>
                  </div>
                </div>
              ` : ''}
            </div>

            <!-- TWO-COLUMN WORKFLOW: LEFT = LOOKUP RESULTS, RIGHT = FINAL CUSTOMER INFORMATION -->
            <div class="modern-lookup-grid">
              
              <!-- LEFT COLUMN: CUSTOMER LOOKUP RESULTS & CLICKABLE FIELD VALUES -->
              <div>
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
                  <h3 style="color:var(--text-white);font-size:14px">Available Customer Records (${intake.candidates.length})</h3>
                  <small style="color:var(--text-muted)">Click any value to populate</small>
                </div>

                ${intake.candidates.length > 0 ? intake.candidates.map((cand, idx) => {
                  const candLetter = String.fromCharCode(65 + idx);
                  const isRecordFullySelected = intake.selectedCandidateId === cand.candidate_id;
                  return `
                    <div class="candidate-card-v2" id="cand_card_${esc(cand.candidate_id)}">
                      <div class="candidate-header">
                        <div>
                          <strong style="color:var(--text-white);font-size:14px">Record ${candLetter} — </strong>
                          <button type="button" class="val-btn ${intake.formData.first_name === cand.first_name && intake.fieldProvenance.first_name?.source_candidate_id === cand.candidate_id ? 'selected-val' : ''}" 
                            title="Click to select First Name"
                            onclick="selectIndividualField('first_name', '${esc(cand.first_name)}', '${esc(cand.candidate_id)}')">
                            ${esc(cand.first_name)}
                          </button>
                          <button type="button" class="val-btn ${intake.formData.last_name === cand.last_name && intake.fieldProvenance.last_name?.source_candidate_id === cand.candidate_id ? 'selected-val' : ''}" 
                            title="Click to select Last Name"
                            onclick="selectIndividualField('last_name', '${esc(cand.last_name)}', '${esc(cand.candidate_id)}')">
                            ${esc(cand.last_name)}
                          </button>
                          <span class="badge-source" style="margin-left:6px">${esc(cand.source || 'CRM')}</span>
                        </div>
                        <div>
                          <button type="button" class="btn secondary sm" style="font-size:11px;padding:3px 8px" onclick="selectAllFromRecord('${esc(cand.candidate_id)}')">
                            Select All From Record ${candLetter}
                          </button>
                        </div>
                      </div>

                      <div class="candidate-fields-row">
                        <span>Reported Age:</span>
                        ${cand.age !== null && cand.age !== undefined ? `
                          <button type="button" class="val-btn ${String(intake.formData.age) === String(cand.age) && intake.fieldProvenance.age?.source_candidate_id === cand.candidate_id ? 'selected-val' : ''}" 
                            title="Click to select Age"
                            onclick="selectIndividualField('age', '${esc(cand.age)}', '${esc(cand.candidate_id)}')">
                            ${esc(cand.age)}
                          </button>
                        ` : '<span class="tiny" style="color:var(--text-muted)">N/A</span>'}

                        ${cand.email ? `
                          <span style="margin-left:8px">Email:</span>
                          <button type="button" class="val-btn ${intake.formData.email === cand.email && intake.fieldProvenance.email?.source_candidate_id === cand.candidate_id ? 'selected-val' : ''}" 
                            title="Click to select Email"
                            onclick="selectIndividualField('email', '${esc(cand.email)}', '${esc(cand.candidate_id)}')">
                            ${esc(cand.email)}
                          </button>
                        ` : ''}
                      </div>

                      <!-- ADDRESSES FOR THIS RECORD -->
                      <div style="margin-top:10px">
                        <small style="color:var(--text-muted);font-weight:600">Available Addresses (${(cand.addresses || []).length}):</small>
                        ${(cand.addresses || []).map((addr, aIdx) => `
                          <div class="address-box-v2">
                            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                              <span class="tiny" style="font-weight:700;color:var(--text-muted)">Address ${aIdx + 1} ${addr.is_primary ? '(Primary)' : ''}</span>
                              <button type="button" class="btn secondary sm" style="font-size:10.5px;padding:2px 7px" onclick="selectEntireAddress('${esc(cand.candidate_id)}', '${esc(addr.address_id)}')">
                                Select Entire Address
                              </button>
                            </div>
                            <div style="display:flex;flex-wrap:wrap;gap:4px;align-items:center">
                              <button type="button" class="val-btn ${intake.formData.address === addr.street && intake.fieldProvenance.address?.source_address_id === addr.address_id ? 'selected-val' : ''}" 
                                title="Click to select Street Only"
                                onclick="selectIndividualField('address', '${esc(addr.street)}', '${esc(cand.candidate_id)}', '${esc(addr.address_id)}')">
                                ${esc(addr.street)}
                              </button>
                              <button type="button" class="val-btn ${intake.formData.city === addr.city && intake.fieldProvenance.city?.source_address_id === addr.address_id ? 'selected-val' : ''}" 
                                title="Click to select City Only"
                                onclick="selectIndividualField('city', '${esc(addr.city)}', '${esc(cand.candidate_id)}', '${esc(addr.address_id)}')">
                                ${esc(addr.city)}
                              </button>
                              <button type="button" class="val-btn ${intake.formData.state === addr.state && intake.fieldProvenance.state?.source_address_id === addr.address_id ? 'selected-val' : ''}" 
                                title="Click to select State Only"
                                onclick="selectIndividualField('state', '${esc(addr.state)}', '${esc(cand.candidate_id)}', '${esc(addr.address_id)}')">
                                ${esc(addr.state)}
                              </button>
                              <button type="button" class="val-btn ${intake.formData.zip === addr.zip && intake.fieldProvenance.zip?.source_address_id === addr.address_id ? 'selected-val' : ''}" 
                                title="Click to select ZIP Only"
                                onclick="selectIndividualField('zip', '${esc(addr.zip)}', '${esc(cand.candidate_id)}', '${esc(addr.address_id)}')">
                                ${esc(addr.zip)}
                              </button>
                            </div>
                          </div>
                        `).join('')}
                      </div>
                    </div>
                  `;
                }).join('') : '<div class="empty"><b>No candidate records available</b></div>'}
              </div>

              <!-- RIGHT COLUMN: FINAL CUSTOMER INFORMATION & AGENT VERIFICATION -->
              <div>
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
                  <h3 style="color:var(--text-white);font-size:14px">Final Customer Information</h3>
                  <span class="verification-status-pill ${intake.verifiedByAgent ? 'verified' : 'unverified'}">
                    ${intake.verifiedByAgent ? '✓ CUSTOMER VERIFIED' : '◷ UNVERIFIED'}
                  </span>
                </div>

                ${isMixedSource() ? `
                  <div class="mixed-source-banner">
                    <span style="font-size:16px">⚠️</span>
                    <div>
                      <strong>Mixed-Source Selection Detected</strong>
                      <div class="tiny" style="margin-top:2px">
                        Fields have been selected from multiple distinct records. Combining fields from different candidates does not establish caller identity. You must explicitly review every field with the customer.
                      </div>
                    </div>
                  </div>
                ` : ''}

                ${isAddressInconsistent() ? `
                  <div class="notice amber" style="margin-top:10px;font-size:11.5px">
                    <strong>Address Inconsistency Warning:</strong> City, state, or ZIP originate from different addresses or records. Verify full physical address with the caller.
                  </div>
                ` : ''}

                <form id="customerForm" style="margin-top:12px">
                  <div class="grid-form">
                    <div class="field">
                      <label>First Name * ${renderOriginBadge('first_name')}</label>
                      <input name="first_name" id="f_first_name" value="${esc(fd.first_name)}" placeholder="Jane" ${isCleared ? '' : 'disabled'} required />
                    </div>
                    <div class="field">
                      <label>Last Name * ${renderOriginBadge('last_name')}</label>
                      <input name="last_name" id="f_last_name" value="${esc(fd.last_name)}" placeholder="Doe" ${isCleared ? '' : 'disabled'} required />
                    </div>
                    <div class="field">
                      <label>Reported Age / DOB ${renderOriginBadge('age')}</label>
                      <input name="age" id="f_age" type="number" value="${esc(fd.age)}" placeholder="65" ${isCleared ? '' : 'disabled'} />
                    </div>
                    <div class="field">
                      <label>Email Address ${renderOriginBadge('email')}</label>
                      <input name="email" id="f_email" type="email" value="${esc(fd.email)}" placeholder="jane.doe@example.com" ${isCleared ? '' : 'disabled'} />
                    </div>
                    <div class="field">
                      <label>Street Address ${renderOriginBadge('address')}</label>
                      <input name="address" id="f_address" value="${esc(fd.address)}" placeholder="123 Main St" ${isCleared ? '' : 'disabled'} />
                    </div>
                    <div class="field">
                      <label>City ${renderOriginBadge('city')}</label>
                      <input name="city" id="f_city" value="${esc(fd.city)}" placeholder="Washington" ${isCleared ? '' : 'disabled'} />
                    </div>
                    <div class="field">
                      <label>State ${renderOriginBadge('state')}</label>
                      <input name="state" id="f_state" value="${esc(fd.state)}" placeholder="DC" maxlength="30" ${isCleared ? '' : 'disabled'} />
                    </div>
                    <div class="field">
                      <label>ZIP Code * (5 Digits) ${renderOriginBadge('zip')}</label>
                      <input name="zip" id="f_zip" value="${esc(fd.zip)}" placeholder="20001" maxlength="5" pattern="[0-9]{5}" ${isCleared ? '' : 'disabled'} required />
                    </div>
                    <div class="field">
                      <label>Campaign ${renderOriginBadge('campaign')}</label>
                      <input name="campaign" id="f_campaign" value="${esc(fd.campaign)}" ${isCleared ? '' : 'disabled'} />
                    </div>
                    <div class="field">
                      <label>Inbound Transfer Line ${renderOriginBadge('transfer_line')}</label>
                      <input name="transfer_line" id="f_transfer_line" value="${esc(fd.transfer_line)}" ${isCleared ? '' : 'disabled'} />
                    </div>
                    <div class="field">
                      <label>Call Session Reference ${renderOriginBadge('call_reference')}</label>
                      <input name="call_reference" id="f_call_reference" value="${esc(fd.call_reference)}" placeholder="CALL-2026-XXXX" ${isCleared ? '' : 'disabled'} />
                    </div>
                    <div class="field">
                      <label>Agent Name *</label>
                      <input name="agent_name" id="f_agent_name" value="${esc(fd.agent_name)}" ${isCleared ? '' : 'disabled'} required />
                    </div>
                    <div class="field">
                      <label>Agent ID *</label>
                      <input name="agent_id" id="f_agent_id" value="${esc(fd.agent_id)}" ${isCleared ? '' : 'disabled'} required />
                    </div>
                  </div>

                  <!-- FIELD PROVENANCE SUMMARY TABLE -->
                  <div style="margin-top:14px;background:var(--bg-card-subtle);border:1px solid var(--border-subtle);border-radius:var(--radius-sm);padding:8px 12px">
                    <small style="font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px">Field Provenance Audit</small>
                    <table class="provenance-table">
                      <thead>
                        <tr>
                          <th>Field</th>
                          <th>Value</th>
                          <th>Source Record</th>
                          <th>Method</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${['first_name', 'last_name', 'age', 'address', 'city', 'state', 'zip'].map(f => {
                          const prov = intake.fieldProvenance[f] || {};
                          return `
                            <tr>
                              <td><strong>${esc(f)}</strong></td>
                              <td>${esc(intake.formData[f] || '—')}</td>
                              <td><code>${esc(prov.source_candidate_id || (intake.editedFields[f] ? 'MANUAL' : 'DEFAULT'))}</code></td>
                              <td><span class="tiny">${esc(prov.selection_method || (intake.editedFields[f] ? 'EDIT' : 'NONE'))}</span></td>
                            </tr>
                          `;
                        }).join('')}
                      </tbody>
                    </table>
                  </div>

                  <!-- VERIFICATION & CONSENT CHECKBOXES -->
                  <div style="margin-top:14px;border-top:1px solid var(--border-subtle);padding-top:12px">
                    <label class="checkline" style="margin-bottom:8px">
                      <input type="checkbox" id="verifyCheck" ${intake.verifiedByAgent ? 'checked' : ''} ${isCleared ? '' : 'disabled'} />
                      <span><strong>Agent Verification:</strong> I confirm that I have reviewed all assembled customer details directly with the caller.</span>
                    </label>

                    <label class="checkline">
                      <input type="checkbox" id="consentCheck" ${fd.consent_attested ? 'checked' : ''} ${isCleared ? '' : 'disabled'} />
                      <span><strong>Consent Attestation:</strong> Customer provided affirmative consent for plan review.</span>
                    </label>
                  </div>
                </form>
              </div>
            </div>
          ` : ''}
        </div>

        <!-- STEP 4: SUBMIT ONCE TO FOUR DESTINATION FORMS -->
        <div class="stage ${isCleared ? '' : 'stage-disabled'}">
          <div class="stephead">
            <div class="stepindex">4</div>
            <div>
              <h2>Step 4: Submit Once to Four Local Clone Destination Workers</h2>
              <p>OneForm maps the verified canonical lead and initiates Playwright browser form workers.</p>
            </div>
          </div>

          <div class="destination-preview-grid">
            <div class="dest-preview-card">
              <div class="dest-num">1</div>
              <div>
                <strong>SmartBrains Portal (Alpha)</strong>
                <small>/demo/portal-alpha · Contact & Producer Worker</small>
              </div>
            </div>
            <div class="dest-preview-card">
              <div class="dest-num">2</div>
              <div>
                <strong>Partner Intake (Beta)</strong>
                <small>/demo/portal-beta · Nested consumer & broker Worker</small>
              </div>
            </div>
            <div class="dest-preview-card">
              <div class="dest-num">3</div>
              <div>
                <strong>Sales Registry (Gamma)</strong>
                <small>/demo/portal-gamma · Sales opportunity pipeline Worker</small>
              </div>
            </div>
            <div class="dest-preview-card">
              <div class="dest-num">4</div>
              <div>
                <strong>Compliance Archive (Delta)</strong>
                <small>/demo/portal-delta · Evidentiary audit archive Worker</small>
              </div>
            </div>
          </div>

          <!-- LIVE DELIVERY WORKERS STATUS DASHBOARD -->
          <div style="margin-top:16px">
            <h3 style="font-size:12px;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px">Live Form Worker Delivery Status</h3>
            <div class="delivery-workers-grid">
              ${['portal_alpha', 'portal_beta', 'portal_gamma', 'portal_delta'].map((targetId, i) => {
                const names = {
                  portal_alpha: '1. SmartBrains (Alpha)',
                  portal_beta: '2. Partner Intake (Beta)',
                  portal_gamma: '3. Sales Registry (Gamma)',
                  portal_delta: '4. Compliance Archive (Delta)'
                };
                const w = intake.workerStatuses[targetId] || { status: 'QUEUED', message: 'Ready', step: 0 };
                return `
                  <div class="worker-card status-${esc(w.status)}">
                    <div style="display:flex;justify-content:space-between;align-items:center">
                      <strong style="font-size:12.5px">${esc(names[targetId])}</strong>
                      ${pill(w.status)}
                    </div>
                    <div class="worker-step-indicator">${esc(w.message)}</div>
                    <div style="font-size:11px;color:var(--text-secondary);margin-top:auto">
                      ${w.receipt ? `Receipt: <code>${esc(w.receipt)}</code>` : 'Browser driver: Playwright Local'}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <div class="actionrow" style="margin-top:20px;display:flex;align-items:center;gap:12px;flex-wrap:wrap">
            <button type="button" class="btn action-cta" id="submitOnceBtn" ${isFormValid ? '' : 'disabled'}>
              🚀 Submit Once to Four Portals
            </button>
            <button type="button" class="btn secondary" id="launchVisibleDemoBtn" style="background:#1e293b;border:1px solid #3b82f6;color:#60a5fa" onclick="launchVisibleDemoSubmission()">
              👁️ Launch Visible Demo Submission (Watch Live Chrome Typing)
            </button>
            ${!isFormValid && isCleared ? `
              <span class="tiny" style="color:#fbbf24">
                Requirement: Verify customer details, valid 5-digit ZIP, and confirm both verification and consent checkboxes.
              </span>
            ` : ''}
          </div>

          <!-- BROWSER AUTOMATION DEMO CONTROLS & LIVE LOG STREAM -->
          <div class="stage" style="margin-top:20px;background:#090d14;border:1px solid #1e293b;border-radius:8px;padding:16px">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
              <div style="display:flex;align-items:center;gap:8px">
                <span style="font-size:16px;color:#3b82f6">◈</span>
                <strong style="color:#fff;font-size:13px">Browser Automation Demo Controls</strong>
                <span class="badge" style="background:rgba(37,99,235,0.2);color:#93c5fd;font-size:10px;padding:2px 6px">LOCAL WORKER</span>
              </div>
              <div>
                <button type="button" class="btn sm secondary" onclick="refreshDemoLogs()">↻ Refresh Logs</button>
              </div>
            </div>

            <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(160px, 1fr));gap:10px;font-size:11.5px;color:#94a3b8;margin-bottom:14px">
              <div>
                <label style="display:block;margin-bottom:4px">Automation Mode</label>
                <select id="cfg_mode" class="tiny" style="width:100%;background:#0f172a;color:#fff;border:1px solid #334155;padding:4px;border-radius:4px" onchange="updateAutomationConfig()">
                  <option value="browser" selected>Browser (Playwright)</option>
                  <option value="mock">Mock Fast</option>
                </select>
              </div>
              <div>
                <label style="display:block;margin-bottom:4px">Visual Demo</label>
                <select id="cfg_visual" class="tiny" style="width:100%;background:#0f172a;color:#fff;border:1px solid #334155;padding:4px;border-radius:4px" onchange="updateAutomationConfig()">
                  <option value="true" selected>On (Visible Chrome)</option>
                  <option value="false">Off (Headless)</option>
                </select>
              </div>
              <div>
                <label style="display:block;margin-bottom:4px">Typing Cadence</label>
                <select id="cfg_profile" class="tiny" style="width:100%;background:#0f172a;color:#fff;border:1px solid #334155;padding:4px;border-radius:4px" onchange="updateAutomationConfig()">
                  <option value="DEMO" selected>DEMO (Human-like ~140ms)</option>
                  <option value="SLOW">SLOW (65ms)</option>
                  <option value="NORMAL">NORMAL (25ms)</option>
                  <option value="FAST">FAST (5ms)</option>
                </select>
              </div>
              <div>
                <label style="display:block;margin-bottom:4px">Human Corrections</label>
                <select id="cfg_corrections" class="tiny" style="width:100%;background:#0f172a;color:#fff;border:1px solid #334155;padding:4px;border-radius:4px" onchange="updateAutomationConfig()">
                  <option value="true" selected>Enabled (Backspace typos)</option>
                  <option value="false">Disabled</option>
                </select>
              </div>
              <div>
                <label style="display:block;margin-bottom:4px">Keep Browser Open</label>
                <select id="cfg_keep_open" class="tiny" style="width:100%;background:#0f172a;color:#fff;border:1px solid #334155;padding:4px;border-radius:4px" onchange="updateAutomationConfig()">
                  <option value="true" selected>Yes (Inspect tabs after)</option>
                  <option value="false">No (Auto close)</option>
                </select>
              </div>
            </div>

            <!-- LIVE STREAM CONSOLE -->
            <div style="background:#020617;border:1px solid #1e293b;border-radius:6px;padding:10px;font-family:ui-monospace,SFMono-Regular,monospace;font-size:11px;color:#38bdf8;max-height:160px;overflow-y:auto" id="demoLogStream">
              <div style="color:#64748b">// Playwright Live Automation Stream ready. Click "Launch Visible Demo Submission" to observe.</div>
            </div>
          </div>
        </div>

        <!-- STEP 5: DISTRIBUTION RESULTS & SUMMARY -->
        ${intake.lastSubmission ? `
          <div class="stage stage-results" id="step5Results">
            <div class="stephead">
              <div class="stepindex">5</div>
              <div>
                <h2>Step 5: Four-Portal Delivery Receipts & Persistence Evidence</h2>
                <p>Lead ID: <code>${esc(intake.lastSubmission.id)}</code> · QA Case: <code>QA-${esc(intake.lastSubmission.id)}</code></p>
              </div>
            </div>

            <div class="results-grid">
              ${intake.lastSubmission.deliveries.map(d => `
                <div class="result-tile ${d.status === 'DELIVERED' ? 'result-success' : 'result-fail'}">
                  <div style="display:flex;justify-content:space-between;align-items:flex-start">
                    <strong>${esc(d.target_name)}</strong>
                    ${pill(d.status)}
                  </div>
                  <div style="margin-top:6px;font-size:12px">
                    ${d.status === 'DELIVERED' ? `
                      <div>Receipt: <code>${esc(d.receipt)}</code></div>
                      <div class="tiny" style="margin-top:4px">Attempts: ${d.attempts} · Verified Persistence</div>
                      <div style="margin-top:8px">
                        <a href="${esc(d.target_route)}" target="_blank" class="linkish">Inspect Stored Destination Record ↗</a>
                      </div>
                    ` : `
                      <div style="color:#f87171"><strong>Error:</strong> ${esc(d.error || 'Destination failed')}</div>
                      <div class="tiny" style="margin-top:4px">Attempts: ${d.attempts}</div>
                      <div style="margin-top:8px">
                        <button type="button" class="btn secondary sm" onclick="retryTarget('${esc(intake.lastSubmission.id)}', '${esc(d.target_id)}')">
                          ↻ Retry ${esc(d.target_name)}
                        </button>
                      </div>
                    `}
                  </div>
                </div>
              `).join('')}
            </div>

            <div class="actionrow" style="margin-top:18px;justify-content:space-between">
              <div>
                <a href="${esc(intake.lastSubmission.deliveries[0].target_route)}" target="_blank" class="btn secondary sm">Inspect Local Clone Form</a>
                <button type="button" class="btn secondary sm" onclick="go('qa')">Open in QA Review Queue →</button>
              </div>
              <button type="button" class="btn primary sm" onclick="resetIntake();go('intake')">＋ Start Another Lead</button>
            </div>
          </div>
        ` : ''}
      </div>

      <!-- RIGHT SIDEBAR CONTEXT -->
      <aside>
        <div class="panel side-note">
          <h2>OneForm Intake Architecture</h2>
          <div class="mini-step">
            <i>1</i>
            <div>
              <b>Phone Screening Gate</b>
              <small>Verifies DNC, Litigator, and suppression clearance before intake.</small>
            </div>
          </div>
          <div class="mini-step">
            <i>2</i>
            <div>
              <b>Multi-Match Candidate Lookup</b>
              <small>Returns candidate array with multiple addresses; never defaults to first candidate.</small>
            </div>
          </div>
          <div class="mini-step">
            <i>3</i>
            <div>
              <b>Agent Verification & Tracking</b>
              <small>Tracks retrieved vs manually corrected fields; resets on candidate switch.</small>
            </div>
          </div>
          <div class="mini-step">
            <i>4</i>
            <div>
              <b>Single Submit Fan-Out</b>
              <small>4 independent browser workers execute Playwright automation profiles.</small>
            </div>
          </div>
          <div class="mini-step">
            <i>5</i>
            <div>
              <b>Complete QA Audit Record</b>
              <small>Stores candidate ID, address ID, manual edits, and all 4 delivery receipts.</small>
            </div>
          </div>
        </div>

        <div class="panel side-note" style="margin-top:16px">
          <h2>Destination Clone Portals</h2>
          <p class="tiny" style="margin-bottom:8px">Each portal maintains an independent destination UI and storage:</p>
          <ul style="padding-left:16px;margin:0;font-size:11.5px;line-height:1.7;color:var(--text-secondary)">
            <li><a href="/demo/portal-alpha" target="_blank" class="linkish">SmartBrains Portal</a> (Alpha)</li>
            <li><a href="/demo/portal-beta" target="_blank" class="linkish">Partner Intake</a> (Beta)</li>
            <li><a href="/demo/portal-gamma" target="_blank" class="linkish">Sales Registry</a> (Gamma)</li>
            <li><a href="/demo/portal-delta" target="_blank" class="linkish">Compliance Archive</a> (Delta)</li>
          </ul>
        </div>
      </aside>
    </div>`;
}

function renderOriginBadge(field) {
  const origin = intake.fieldOrigins[field];
  if (!origin) return '';
  const labels = {
    RETRIEVED: 'Retrieved',
    SELECTED: 'Selected Addr',
    MANUAL: 'Edited',
    UNAVAILABLE: 'Unavailable'
  };
  return `<span class="field-origin-badge origin-${origin.toLowerCase()}">${labels[origin] || origin}</span>`;
}

function isMixedSource() {
  const sources = new Set();
  const fields = ['first_name', 'last_name', 'age', 'email', 'address', 'city', 'state', 'zip'];
  for (const f of fields) {
    const prov = intake.fieldProvenance[f];
    if (prov && prov.source_candidate_id) {
      sources.add(prov.source_candidate_id);
    }
  }
  return sources.size > 1;
}

function isAddressInconsistent() {
  const addrSources = new Set();
  const fields = ['address', 'city', 'state', 'zip'];
  for (const f of fields) {
    const prov = intake.fieldProvenance[f];
    if (prov && prov.source_address_id) {
      addrSources.add(prov.source_address_id);
    }
  }
  return addrSources.size > 1;
}

function selectIndividualField(fieldName, value, candidateId, addressId = null) {
  intake.formData[fieldName] = value;
  intake.fieldOrigins[fieldName] = addressId ? 'SELECTED' : 'RETRIEVED';
  intake.fieldProvenance[fieldName] = {
    field: fieldName,
    value: String(value),
    original_value: String(value),
    source_candidate_id: candidateId,
    source_address_id: addressId,
    selection_method: 'CLICK',
    timestamp: new Date().toISOString()
  };

  // If selecting individual field, reset verifiedByAgent to require fresh confirmation
  intake.verifiedByAgent = false;
  intake.verifiedAt = null;

  updateSubmitButtonState();
  render();
  toast(`Selected ${fieldName.replace('_', ' ')}: "${value}"`);
}

function selectAllFromRecord(candidateId) {
  const cand = intake.candidates.find(c => c.candidate_id === candidateId);
  if (!cand) return;

  intake.selectedCandidateId = candidateId;
  intake.verifiedByAgent = false;
  intake.verifiedAt = null;

  intake.formData.first_name = cand.first_name || '';
  intake.formData.last_name = cand.last_name || '';
  intake.formData.age = cand.age !== null && cand.age !== undefined ? String(cand.age) : '';
  intake.formData.email = cand.email || '';

  const candFields = ['first_name', 'last_name', 'age', 'email'];
  candFields.forEach(f => {
    if (cand[f] !== undefined && cand[f] !== null) {
      intake.fieldOrigins[f] = 'RETRIEVED';
      intake.fieldProvenance[f] = {
        field: f,
        value: String(cand[f]),
        original_value: String(cand[f]),
        source_candidate_id: candidateId,
        source_address_id: null,
        selection_method: 'ALL',
        timestamp: new Date().toISOString()
      };
    }
  });

  if (Array.isArray(cand.addresses) && cand.addresses.length > 0) {
    const primary = cand.addresses.find(a => a.is_primary) || cand.addresses[0];
    selectEntireAddress(candidateId, primary.address_id);
  } else {
    updateSubmitButtonState();
    render();
  }

  toast(`Populated all available fields from Record ${candidateId}`);
}

function selectEntireAddress(candidateId, addressId) {
  const cand = intake.candidates.find(c => c.candidate_id === candidateId);
  if (!cand) return;

  const addr = (cand.addresses || []).find(a => a.address_id === addressId);
  if (!addr) return;

  intake.selectedAddressId = addressId;
  intake.formData.address = addr.street || '';
  intake.formData.city = addr.city || '';
  intake.formData.state = addr.state || '';
  intake.formData.zip = addr.zip || '';

  const addrFields = { address: addr.street, city: addr.city, state: addr.state, zip: addr.zip };
  for (const [f, v] of Object.entries(addrFields)) {
    intake.fieldOrigins[f] = 'SELECTED';
    intake.fieldProvenance[f] = {
      field: f,
      value: String(v || ''),
      original_value: String(v || ''),
      source_candidate_id: candidateId,
      source_address_id: addressId,
      selection_method: 'ALL_ADDRESS',
      timestamp: new Date().toISOString()
    };
  }

  updateSubmitButtonState();
  render();
  toast(`Selected complete address: ${addr.street}, ${addr.city}`);
}

function selectCandidate(candidateId) {
  selectAllFromRecord(candidateId);
}

function selectCandidateAddress(candidateId, addressId) {
  selectEntireAddress(candidateId, addressId);
}

function toggleExpandAddresses(candidateId) {
  intake.expandedAddresses[candidateId] = !intake.expandedAddresses[candidateId];
  render();
}

function markFieldUnavailable(field) {
  intake.formData[field] = 'UNAVAILABLE';
  intake.fieldOrigins[field] = 'UNAVAILABLE';
  intake.fieldProvenance[field] = {
    field,
    value: 'UNAVAILABLE',
    original_value: 'N/A',
    source_candidate_id: null,
    source_address_id: null,
    selection_method: 'UNAVAILABLE',
    timestamp: new Date().toISOString()
  };
  intake.manualCorrections[field] = { original: 'N/A', corrected: 'UNAVAILABLE' };
  updateSubmitButtonState();
  render();
  toast(`Field ${field} marked as UNAVAILABLE.`);
}

// ========================== SUBMISSIONS PAGE ==========================

function renderSubmissions() {
  const query = submissionSearchQuery.toLowerCase().trim();
  const filtered = store.submissions.filter(s => {
    if (!query) return true;
    return (s.id || '').toLowerCase().includes(query) ||
           (s.first_name || '').toLowerCase().includes(query) ||
           (s.last_name || '').toLowerCase().includes(query) ||
           (s.phone_masked || '').toLowerCase().includes(query) ||
           (s.candidate_id || '').toLowerCase().includes(query) ||
           (s.agent_name || '').toLowerCase().includes(query);
  });

  return heading('Canonical Submissions', 'Central repository of all verified leads distributed across the four destination portals.', newBtn) +
    `<section class="panel">
      <div class="table-toolbar">
        <div style="display:flex;align-items:center;gap:10px">
          <input type="text" class="table-search-input" id="subSearchInput" placeholder="Filter submissions by lead, customer, candidate..." value="${esc(submissionSearchQuery)}" />
          <small style="color:var(--text-muted)">Showing ${filtered.length} of ${store.total} leads</small>
        </div>
      </div>
      ${filtered.length ? `
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>LEAD ID</th>
                <th>CUSTOMER</th>
                <th>PHONE</th>
                <th>CANDIDATE / ADDR</th>
                <th>AGENT</th>
                <th>CREATED</th>
                <th>PORTAL DELIVERIES</th>
                <th>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.map(s => {
                const deliveredCount = s.deliveries.filter(d => d.status === 'DELIVERED').length;
                return `
                  <tr>
                    <td>
                      <strong>${esc(s.id)}</strong><br/>
                      <span class="tiny">QA: QA-${esc(s.id)}</span>
                    </td>
                    <td>
                      <b>${esc(s.first_name)} ${esc(s.last_name)}</b><br/>
                      <span class="tiny">${esc(s.city || '')}, ${esc(s.state || '')} ${esc(s.zip || '')}</span>
                    </td>
                    <td>${esc(s.phone_masked)}</td>
                    <td>
                      <code>${esc(s.candidate_id || 'MANUAL')}</code><br/>
                      <span class="tiny">${esc(s.address_id || 'ADDR-MANUAL')}</span>
                    </td>
                    <td>${esc(s.agent_name)} (${esc(s.agent_id)})</td>
                    <td>${date(s.created_at)}</td>
                    <td>
                      ${s.deliveries.map(d => `
                        <div style="margin:2px 0;display:flex;align-items:center;gap:6px">
                          <span style="font-size:11px;font-weight:600;min-width:110px">${esc(d.target_name)}:</span>
                          ${pill(d.status)}
                          ${d.status === 'DELIVERED' ? `<a href="${esc(d.target_route)}" target="_blank" class="tiny linkish">view ↗</a>` : ''}
                        </div>
                      `).join('')}
                    </td>
                    <td>
                      ${deliveredCount < 4 ? `
                        <button class="btn secondary sm" onclick="deliver('${esc(s.id)}')">↻ Retry Failed</button>
                      ` : `
                        <span class="tag good">All 4 Delivered</span>
                      `}
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      ` : empty('No matching lead records', 'Try adjusting your search filter or create a new lead.')}
    </section>`;
}

// ========================== QA REVIEW PAGE ==========================

function renderQA() {
  const query = qaSearchQuery.toLowerCase().trim();
  const filtered = store.qa.filter(q => {
    if (qaFilter !== 'ALL' && q.status !== qaFilter) return false;
    if (!query) return true;
    const s = store.submissions.find(x => x.id === q.submission_id);
    return (q.id || '').toLowerCase().includes(query) ||
           (q.submission_id || '').toLowerCase().includes(query) ||
           (q.candidate_id || '').toLowerCase().includes(query) ||
           (s?.first_name || '').toLowerCase().includes(query) ||
           (s?.last_name || '').toLowerCase().includes(query) ||
           (s?.phone_masked || '').toLowerCase().includes(query);
  });

  return heading('QA Review & Compliance Verification', 'Review candidate selection, customer verification evidence, manual edits, and cross-check destination receipts.') +
    `<div class="qa-filter-bar">
      <button class="filter-btn ${qaFilter === 'ALL' ? 'active' : ''}" onclick="setQAFilter('ALL')">All Cases (${store.qa.length})</button>
      <button class="filter-btn ${qaFilter === 'PENDING' ? 'active' : ''}" onclick="setQAFilter('PENDING')">Pending (${store.qa.filter(q => q.status === 'PENDING').length})</button>
      <button class="filter-btn ${qaFilter === 'APPROVED' ? 'active' : ''}" onclick="setQAFilter('APPROVED')">Approved (${store.qa.filter(q => q.status === 'APPROVED').length})</button>
      <button class="filter-btn ${qaFilter === 'NEEDS_INFO' ? 'active' : ''}" onclick="setQAFilter('NEEDS_INFO')">Needs Info (${store.qa.filter(q => q.status === 'NEEDS_INFO').length})</button>
      <button class="filter-btn ${qaFilter === 'REJECTED' ? 'active' : ''}" onclick="setQAFilter('REJECTED')">Rejected (${store.qa.filter(q => q.status === 'REJECTED').length})</button>
    </div>

    <section class="panel">
      <div class="table-toolbar">
        <input type="text" class="table-search-input" id="qaSearchInput" placeholder="Filter QA cases by ID, customer, candidate..." value="${esc(qaSearchQuery)}" />
        <small style="color:var(--text-muted)">Displaying ${filtered.length} cases</small>
      </div>

      <div class="panel-body">
        ${filtered.length ? filtered.map(q => {
          const s = store.submissions.find(x => x.id === q.submission_id);
          const history = q.audit_history || [];
          const corrections = q.verification?.manual_corrections || s?.manual_corrections || {};
          const correctionKeys = Object.keys(corrections);
          return `
            <div class="qa-detail">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;border-bottom:1px solid var(--border-subtle);padding-bottom:10px;margin-bottom:10px">
                <div>
                  <h3 style="font-size:14.5px;color:var(--text-white)">${esc(q.id)} — Customer: ${esc(s?.first_name || '')} ${esc(s?.last_name || '')}</h3>
                  <small style="color:var(--text-muted)">Lead ID: <code>${esc(q.submission_id)}</code> · Screened: ${date(q.evidence?.screened_at)} · Created: ${date(q.created_at)}</small>
                </div>
                ${pill(q.status)}
              </div>

              <div class="qa-columns-grid">
                <div>
                  <h4 style="font-size:11.5px;color:var(--text-muted);margin-bottom:4px;text-transform:uppercase;letter-spacing:0.5px">Customer & Candidate Details</h4>
                  <p><strong>Customer:</strong> ${esc(s?.first_name || '')} ${esc(s?.last_name || '')}</p>
                  <p><strong>Age:</strong> ${s?.age !== null && s?.age !== undefined ? esc(s.age) : 'Not Reported'}</p>
                  <p><strong>Phone:</strong> ${esc(s?.phone_masked || '')}</p>
                  <p><strong>Candidate ID:</strong> <code>${esc(q.candidate_id || s?.candidate_id || 'MANUAL')}</code></p>
                  <p><strong>Address ID:</strong> <code>${esc(q.address_id || s?.address_id || 'ADDR-MANUAL')}</code></p>
                  <p><strong>Address:</strong> ${esc(s?.address || 'N/A')}, ${esc(s?.city || '')} ${esc(s?.state || '')} ${esc(s?.zip || '')}</p>
                  <p><strong>Agent:</strong> ${esc(s?.agent_name || '')} (ID: ${esc(s?.agent_id || '')})</p>
                  <p><strong>Verification:</strong> ${pill(q.verification?.verified_by_agent ? 'VERIFIED' : 'UNVERIFIED')}</p>
                </div>

                <div>
                  <h4 style="font-size:11.5px;color:var(--text-muted);margin-bottom:4px;text-transform:uppercase;letter-spacing:0.5px">Compliance & Screening Evidence</h4>
                  <p><strong>Screening ID:</strong> <code>${esc(q.evidence?.screening_id)}</code></p>
                  <p><strong>Screening Result:</strong> ${pill(q.evidence?.result)} (${esc(q.evidence?.provider)})</p>
                  <p><strong>DNC Flag:</strong> ${esc(q.evidence?.flags?.dnc || 'NO_MATCH')} · <strong>Litigator:</strong> ${esc(q.evidence?.flags?.litigator || 'NO_MATCH')}</p>
                  <p><strong>Consent Attestation:</strong> ${esc(q.evidence?.consent)}</p>
                  <p><strong>Attested At:</strong> ${date(q.evidence?.consent_attested_at)}</p>
                  
                  <div style="margin-top:10px;border-top:1px solid var(--border-subtle);padding-top:8px">
                    <strong>Manual Corrections (${correctionKeys.length}):</strong>
                    ${correctionKeys.length > 0 ? `
                      <ul style="padding-left:16px;margin:4px 0;font-size:11px">
                        ${correctionKeys.map(k => `<li><code>${esc(k)}</code>: "${esc(corrections[k].original)}" → "<strong>${esc(corrections[k].corrected)}</strong>"</li>`).join('')}
                      </ul>
                    ` : '<div class="tiny" style="color:var(--text-muted)">None recorded</div>'}
                  </div>
                </div>

                <div>
                  <h4 style="font-size:11.5px;color:var(--text-muted);margin-bottom:4px;text-transform:uppercase;letter-spacing:0.5px">Destination Form Records</h4>
                  ${s?.deliveries ? s.deliveries.map(d => `
                    <div style="font-size:11.5px;margin-bottom:6px">
                      <b>${esc(d.target_name)}:</b> ${pill(d.status)}
                      ${d.receipt ? `<br/><span class="tiny">Receipt: <code>${esc(d.receipt)}</code></span>` : ''}
                      ${d.status === 'DELIVERED' ? ` · <a href="${esc(d.target_route)}" target="_blank" class="tiny linkish">Compare Destination Record ↗</a>` : ''}
                    </div>
                  `).join('') : '<span class="tiny">No deliveries recorded</span>'}
                </div>
              </div>

              <!-- AUDIT HISTORY -->
              <div style="margin-top:12px;background:rgba(255, 255, 255, 0.02);border:1px solid var(--border-subtle);border-radius:var(--radius-sm);padding:8px 12px">
                <div style="font-size:10px;font-weight:700;color:var(--text-muted);margin-bottom:4px;letter-spacing:0.5px">AUDIT TIMELINE</div>
                <div class="tiny" style="color:var(--text-secondary)">
                  ${history.map(h => `
                    <div style="margin-bottom:2px">
                      • <strong>${date(h.timestamp)}</strong> [${esc(h.action)} by ${esc(h.by)}]: ${esc(h.notes || h.details || 'Updated')}
                    </div>
                  `).join('')}
                </div>
              </div>

              <!-- QA REVIEW FORM -->
              <form class="qa-controls" data-qid="${esc(q.id)}" style="margin-top:12px">
                <select name="status">
                  <option value="PENDING" ${q.status === 'PENDING' ? 'selected' : ''}>Pending</option>
                  <option value="APPROVED" ${q.status === 'APPROVED' ? 'selected' : ''}>Approved</option>
                  <option value="NEEDS_INFO" ${q.status === 'NEEDS_INFO' ? 'selected' : ''}>Needs Information</option>
                  <option value="REJECTED" ${q.status === 'REJECTED' ? 'selected' : ''}>Rejected</option>
                </select>
                <input name="reviewer" placeholder="Reviewer Name" value="${esc(q.reviewer || 'QA Officer')}" style="max-width:160px"/>
                <input name="notes" placeholder="Compliance reviewer rationale & notes" value="${esc(q.notes || '')}" style="flex:1;min-width:200px"/>
                <button type="submit" class="btn primary sm">Save Review Decision</button>
              </form>
            </div>
          `;
        }).join('') : empty('No matching cases', 'Select another filter or submit a lead to create a QA case.')}
      </div>
    </section>`;
}

function setQAFilter(filter) {
  qaFilter = filter;
  render();
}

// ========================== INTEGRATIONS & ACTIVITY ==========================

function renderIntegrations() {
  return heading('Integrations & Provider Architecture', 'Configurable provider interfaces for Compliance, Multi-Match Candidate CRM, Destinations, Consent, and QA.') +
    `<div class="service-list">
      <div class="panel service-card">
        <h2 style="margin-bottom:12px">Configured Service Providers</h2>
        ${[
          ['ComplianceProvider', 'Compliance Screening Engine'],
          ['CustomerLookupProvider', 'Multi-Match Customer CRM Candidate Service'],
          ['DestinationProvider', 'Playwright Browser Worker & Dispatcher'],
          ['ConsentProvider', 'Consent Attestation Provider'],
          ['QAProvider', 'Integrated QA Evidence Generator']
        ].map(x => `
          <div class="integration">
            <span class="integration-icon">◇</span>
            <div class="integration-info">
              <b>${x[0]}</b>
              <small>${x[1]}</small>
            </div>
            ${pill('CONNECTED')}
          </div>
        `).join('')}
      </div>

      <div class="panel service-card">
        <h2 style="margin-bottom:12px">Four Destination Form Workers</h2>
        ${store.targets.map((t, i) => `
          <div class="integration">
            <span class="integration-icon">${i + 1}</span>
            <div class="integration-info">
              <b>${esc(t.name)}</b>
              <small>Route: <code>${esc(t.route)}</code> · Stored Leads: ${store.portal_counts?.[t.id] || 0}</small>
            </div>
            <a href="${esc(t.route)}" target="_blank" class="btn secondary sm">Open Form ↗</a>
          </div>
        `).join('')}
      </div>
    </div>`;
}

function renderActivity() {
  return heading('Activity & Audit Feed', 'Detailed immutable log of screening checks, customer candidate resolutions, deliveries, and QA reviews.') +
    `<section class="panel">
      <div class="panel-title">
        <h2>Audit Events (${store.events.length})</h2>
        <small>Latest 500 actions</small>
      </div>
      <div class="panel-body timeline">
        ${store.events.length ? store.events.map(e => `
          <div class="event">
            <span class="event-icon">${e.kind === 'screening' ? '◇' : e.kind === 'qa' ? '✓' : e.kind === 'lookup' ? '🔍' : '↗'}</span>
            <div>
              <b>${esc(e.message)}</b>
              <small>${date(e.at)} · Ref: <code>${esc(e.ref || 'SYSTEM')}</code></small>
            </div>
          </div>
        `).join('') : empty('No events recorded', 'Audit events will log here.')}
      </div>
    </section>`;
}

function render() {
  const views = {
    overview: renderOverview,
    intake: renderIntake,
    submissions: renderSubmissions,
    qa: renderQA,
    integrations: renderIntegrations,
    activity: renderActivity
  };
  $('#content').innerHTML = (views[page] || renderOverview)();
  bindIntakeEvents();
  bindSearchEvents();
}

// ========================== INTERACTION HANDLERS ==========================

function bindSearchEvents() {
  const subSearch = $('#subSearchInput');
  if (subSearch) {
    subSearch.addEventListener('input', e => {
      submissionSearchQuery = e.target.value;
      renderSubmissionsOnly();
    });
  }

  const qaSearch = $('#qaSearchInput');
  if (qaSearch) {
    qaSearch.addEventListener('input', e => {
      qaSearchQuery = e.target.value;
      renderQAOnly();
    });
  }

  const globalSearch = $('#globalSearch');
  if (globalSearch && !globalSearch.dataset.bound) {
    globalSearch.dataset.bound = 'true';
    globalSearch.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        const val = e.target.value.trim();
        if (val) {
          submissionSearchQuery = val;
          go('submissions');
        }
      }
    });
  }
}

function renderSubmissionsOnly() {
  if (page === 'submissions') {
    $('#content').innerHTML = renderSubmissions();
    bindSearchEvents();
  }
}

function renderQAOnly() {
  if (page === 'qa') {
    $('#content').innerHTML = renderQA();
    bindSearchEvents();
  }
}

function bindIntakeEvents() {
  if (page !== 'intake') return;

  const phoneInput = $('#phoneInput');
  if (phoneInput) {
    phoneInput.addEventListener('input', e => {
      const val = e.target.value;
      if (val !== intake.phone) {
        intake.phone = val;
        intake.screening = null;
        intake.screening_id = null;
        intake.lookupStatus = 'IDLE';
        intake.lookupError = null;
        intake.candidates = [];
        intake.selectedCandidateId = null;
        intake.selectedAddressId = null;
        intake.isPartial = false;
        intake.verifiedByAgent = false;
        intake.verifiedAt = null;
        intake.prefilledFields = {};
        intake.editedFields = {};
        intake.fieldOrigins = {};
        intake.manualCorrections = {};
        intake.formData = {
          first_name: '',
          last_name: '',
          age: '',
          email: '',
          address: '',
          city: '',
          state: '',
          zip: '',
          agent_name: 'Operations Agent',
          agent_id: 'AGT-001',
          campaign: 'Medicare Advantage Intake',
          transfer_line: 'Line 1 - Priority Intake',
          call_reference: '',
          consent_attested: false
        };
        intake.lastSubmission = null;
      }
    });
  }

  const customerForm = $('#customerForm');
  if (customerForm) {
    customerForm.querySelectorAll('input').forEach(inp => {
      inp.addEventListener('input', e => {
        const name = e.target.name;
        if (name) {
          const original = intake.formData[name];
          intake.formData[name] = e.target.value;
          intake.editedFields[name] = true;
          intake.fieldOrigins[name] = 'MANUAL';
          if (original !== e.target.value) {
            intake.manualCorrections[name] = {
              original: original || 'N/A',
              corrected: e.target.value
            };
          }
          updateSubmitButtonState();
        }
      });
    });

    const verifyCheck = $('#verifyCheck');
    if (verifyCheck) {
      verifyCheck.addEventListener('change', e => {
        intake.verifiedByAgent = e.target.checked;
        intake.verifiedAt = e.target.checked ? new Date().toISOString() : null;
        updateSubmitButtonState();
        const pillEl = $('.verification-status-pill');
        if (pillEl) {
          pillEl.className = `verification-status-pill ${intake.verifiedByAgent ? 'verified' : 'unverified'}`;
          pillEl.textContent = intake.verifiedByAgent ? '✓ CUSTOMER VERIFIED' : '◷ UNVERIFIED';
        }
      });
    }

    const consentCheck = $('#consentCheck');
    if (consentCheck) {
      consentCheck.addEventListener('change', e => {
        intake.formData.consent_attested = e.target.checked;
        updateSubmitButtonState();
      });
    }
  }

  const submitOnceBtn = $('#submitOnceBtn');
  if (submitOnceBtn) {
    submitOnceBtn.addEventListener('click', executeSubmitOnce);
  }
}

function updateSubmitButtonState() {
  const fd = intake.formData;
  const isCleared = intake.screening?.result === 'CLEARED';
  const isFormValid = isCleared && fd.first_name && fd.last_name && /^\d{5}$/.test(fd.zip) && fd.agent_name && fd.agent_id && fd.consent_attested && intake.verifiedByAgent;
  const btn = $('#submitOnceBtn');
  if (btn) {
    btn.disabled = !isFormValid;
  }
}

async function triggerCustomerLookup(phone, screeningId) {
  intake.lookupStatus = 'LOADING';
  render();

  try {
    const data = await api(`/api/customers/lookup?phone=${encodeURIComponent(phone)}&screening_id=${encodeURIComponent(screeningId)}`);
    if (data.found && Array.isArray(data.candidates) && data.candidates.length > 0) {
      intake.lookupStatus = 'FOUND';
      intake.candidates = data.candidates;

      // Note: Never automatically assume the first candidate is correct without agent confirmation!
      // However, if exactly 1 candidate exists, we can highlight it while requiring agent verification
      toast(`Retrieved ${data.candidates.length} customer match${data.candidates.length > 1 ? 'es' : ''}. Compare and select below.`);
    } else {
      intake.lookupStatus = 'NOT_FOUND';
      intake.candidates = [];
    }
  } catch (err) {
    intake.lookupStatus = 'FAILED';
    intake.lookupError = err.message;
    intake.candidates = [];
    toast(`Candidate lookup failed: ${err.message}`);
  }

  render();
}

async function executeSubmitOnce() {
  const fd = intake.formData;
  const submitBtn = $('#submitOnceBtn');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = `<span class="spinner"></span> Executing 4 Browser Workers...`;
  }

  const fieldSelections = Object.entries(intake.fieldProvenance).map(([field, prov]) => ({
    field,
    value: intake.formData[field] || '',
    source_candidate_id: prov.source_candidate_id || null,
    source_address_id: prov.source_address_id || null,
    selection_method: prov.selection_method || 'MANUAL',
    original_value: prov.original_value || '',
    verified_by_agent: intake.verifiedByAgent
  }));

  const payload = {
    ...fd,
    candidate_id: intake.selectedCandidateId,
    address_id: intake.selectedAddressId,
    verified_by_agent: intake.verifiedByAgent,
    verified_at: intake.verifiedAt || new Date().toISOString(),
    manual_corrections: intake.manualCorrections,
    field_origins: intake.fieldOrigins,
    field_selections: fieldSelections,
    is_mixed_source: isMixedSource(),
    phone: intake.phone,
    screening_id: intake.screening_id,
    idempotency_key: crypto.randomUUID()
  };

  try {
    // 1. Create canonical lead record
    const lead = await api('/api/submissions', { method: 'POST', body: JSON.stringify(payload) });
    toast(`Lead ${lead.id} created. Launching browser destination workers...`);

    // 2. Animate worker progress for the live dashboard
    const targets = ['portal_alpha', 'portal_beta', 'portal_gamma', 'portal_delta'];
    const steps = [
      { status: 'OPENING', message: 'Opening Playwright session...' },
      { status: 'FILLING', message: 'Simulating sequential typing...' },
      { status: 'VALIDATING', message: 'Validating destination fields...' },
      { status: 'SUBMITTING', message: 'Submitting form...' }
    ];

    for (const step of steps) {
      targets.forEach(t => {
        intake.workerStatuses[t].status = step.status;
        intake.workerStatuses[t].message = step.message;
      });
      render();
      await new Promise(r => setTimeout(r, 120));
    }

    // 3. Process delivery fan-out via destination provider
    const deliveryResult = await api(`/api/submissions/${encodeURIComponent(lead.id)}/deliver`, { method: 'POST', body: '{}' });

    deliveryResult.deliveries.forEach(d => {
      intake.workerStatuses[d.target_id] = {
        status: d.status,
        message: d.status === 'DELIVERED' ? 'Delivered & Stored' : (d.error || 'Failed'),
        receipt: d.receipt
      };
    });

    intake.lastSubmission = deliveryResult;
    await refresh();
    render();

    const deliveredCount = deliveryResult.deliveries.filter(d => d.status === 'DELIVERED').length;
    toast(`Fan-out complete: ${deliveredCount}/4 delivered. QA case opened.`);

    const resultsEl = $('#step5Results');
    if (resultsEl) resultsEl.scrollIntoView({ behavior: 'smooth' });
  } catch (err) {
    toast(`Submission failed: ${err.message}`);
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = `🚀 Submit Once to Four Portals`;
    }
  }
}

async function retryTarget(submissionId, targetId) {
  try {
    toast(`Retrying delivery to ${targetId}...`);
    const updated = await api(`/api/submissions/${encodeURIComponent(submissionId)}/deliver?target_id=${encodeURIComponent(targetId)}`, {
      method: 'POST',
      body: '{}'
    });

    if (intake.lastSubmission && intake.lastSubmission.id === submissionId) {
      intake.lastSubmission = updated;
      const targetDel = updated.deliveries.find(d => d.target_id === targetId);
      if (targetDel) {
        intake.workerStatuses[targetId] = {
          status: targetDel.status,
          message: targetDel.status === 'DELIVERED' ? 'Delivered & Stored' : targetDel.error,
          receipt: targetDel.receipt
        };
      }
    }
    await refresh();
    render();
    toast(`Retry finished for ${targetId}.`);
  } catch (err) {
    toast(`Retry failed: ${err.message}`);
  }
}

async function deliver(id) {
  try {
    toast(`Processing delivery queue for ${id}...`);
    const s = await api(`/api/submissions/${encodeURIComponent(id)}/deliver`, { method: 'POST', body: '{}' });
    await refresh();
    render();
    const count = s.deliveries.filter(x => x.status === 'DELIVERED').length;
    toast(`${count}/4 destinations delivered.`);
  } catch (e) {
    toast(e.message);
  }
}

// Global Event Listeners
document.addEventListener('click', e => {
  const nav = e.target.closest('nav button[data-page]');
  if (nav) go(nav.dataset.page);

  const sample = e.target.closest('[data-phone]');
  if (sample) {
    const phone = sample.dataset.phone;
    resetIntake();
    intake.phone = phone;
    render();
    const phoneInput = $('#phoneInput');
    if (phoneInput) phoneInput.value = phone;
  }
});

document.addEventListener('submit', async e => {
  if (e.target.id === 'screenForm') {
    e.preventDefault();
    const phone = $('#phoneInput')?.value || intake.phone;
    intake.phone = phone;

    try {
      toast('Running mock compliance screening...');
      const s = await api('/api/screenings', { method: 'POST', body: JSON.stringify({ phone }) });
      intake.screening = s;
      intake.screening_id = s.id;

      if (s.result === 'CLEARED') {
        toast('Mock screening cleared. Triggering multi-match customer lookup...');
        await triggerCustomerLookup(phone, s.id);
      } else if (s.result === 'BLOCKED') {
        intake.lookupStatus = 'BLOCKED';
        toast('Mock screening blocked: DNC or Litigator match.');
        render();
      } else {
        intake.lookupStatus = 'BLOCKED';
        toast('Mock screening hold: Manual compliance review required.');
        render();
      }

      await refresh();
    } catch (err) {
      toast(err.message);
    }
  } else if (e.target.matches('.qa-controls')) {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.target));
    const qid = e.target.dataset.qid;
    try {
      await api(`/api/qa/${encodeURIComponent(qid)}`, {
        method: 'PATCH',
        body: JSON.stringify(form)
      });
      await refresh();
      render();
      toast('QA review decision and audit trail saved.');
    } catch (err) {
      toast(err.message);
    }
  }
});

let demoLogInterval = null;
let lastDemoLogId = null;

async function refreshDemoLogs() {
  try {
    const res = await api('/api/automation/demo-logs' + (lastDemoLogId ? `?since=${lastDemoLogId}` : ''));
    const stream = $('#demoLogStream');
    if (!stream) return;
    if (res.logs && res.logs.length > 0) {
      res.logs.forEach(l => {
        lastDemoLogId = l.id;
        const line = document.createElement('div');
        line.style.marginBottom = '3px';
        line.style.lineHeight = '1.4';
        const color = l.level === 'error' ? '#f87171' : l.level === 'warn' ? '#fbbf24' : l.level === 'success' ? '#34d399' : '#38bdf8';
        line.innerHTML = `<span style="color:#64748b">[${new Date(l.timestamp).toLocaleTimeString()}]</span> <span style="color:${color}">${esc(l.message)}</span>`;
        stream.appendChild(line);
      });
      stream.scrollTop = stream.scrollHeight;
    }
  } catch (_) {}
}

async function updateAutomationConfig() {
  try {
    const cfg = {
      automation_mode: $('#cfg_mode')?.value,
      visual_demo: $('#cfg_visual')?.value === 'true',
      typing_profile: $('#cfg_profile')?.value,
      corrections_enabled: $('#cfg_corrections')?.value === 'true',
      keep_browser_open: $('#cfg_keep_open')?.value === 'true'
    };
    await api('/api/automation/config', {
      method: 'POST',
      body: JSON.stringify(cfg)
    });
    toast('Browser automation settings updated.');
  } catch (err) {
    toast(`Config error: ${err.message}`);
  }
}

async function launchVisibleDemoSubmission() {
  try {
    const subId = intake.lastSubmission?.id;
    toast('🚀 Launching real visible Chrome window on local display...');
    const stream = $('#demoLogStream');
    if (stream) stream.innerHTML = '<div style="color:#38bdf8">// Launching visible Chrome session...</div>';

    if (!demoLogInterval) {
      demoLogInterval = setInterval(refreshDemoLogs, 700);
    }

    const res = await api('/api/automation/launch-demo', {
      method: 'POST',
      body: JSON.stringify({ submission_id: subId })
    });

    toast(res.message);
  } catch (err) {
    toast(`Failed to launch visible demo: ${err.message}`);
  }
}

// Window helper bindings for inline onclick attributes
window.selectCandidate = selectCandidate;
window.selectCandidateAddress = selectCandidateAddress;
window.selectAllFromRecord = selectAllFromRecord;
window.selectEntireAddress = selectEntireAddress;
window.selectIndividualField = selectIndividualField;
window.toggleExpandAddresses = toggleExpandAddresses;
window.markFieldUnavailable = markFieldUnavailable;
window.resetIntake = resetIntake;
window.go = go;
window.deliver = deliver;
window.retryTarget = retryTarget;
window.setQAFilter = setQAFilter;
window.refreshDemoLogs = refreshDemoLogs;
window.updateAutomationConfig = updateAutomationConfig;
window.launchVisibleDemoSubmission = launchVisibleDemoSubmission;

// Init
$('#today').textContent = new Date().toLocaleDateString('en-US', {
  month: 'short', day: 'numeric', year: 'numeric'
});
refresh().then(render).catch(e => toast('Unable to load data: ' + e.message));

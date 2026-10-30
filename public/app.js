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
  isPartial: false,
  verifiedByAgent: false,
  prefilledFields: {}, // track which fields were prefilled
  editedFields: {},    // track fields manually edited by agent (do not overwrite)
  formData: {
    first_name: '',
    last_name: '',
    email: '',
    address: '',
    city: '',
    state: '',
    zip: '',
    agent_name: 'Demo Agent',
    agent_id: 'AGT-001',
    campaign: 'Medicare Advantage • DEMO',
    transfer_line: 'Line 1 - Priority Intake',
    call_reference: '',
    consent_attested: false
  },
  lastSubmission: null
};

const pill = (txt) => {
  const upper = String(txt || '').toUpperCase();
  const cls = /CLEARED|DELIVERED|APPROVED|CONNECTED|FOUND/.test(upper) ? 'good' :
              /BLOCKED|FAILED|REJECTED/.test(upper) ? 'bad' :
              /REVIEW|PENDING|QUEUED|NEEDS_INFO|PARTIAL/.test(upper) ? 'warn' : 'blue';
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
    isPartial: false,
    verifiedByAgent: false,
    prefilledFields: {},
    editedFields: {},
    formData: {
      first_name: '',
      last_name: '',
      email: '',
      address: '',
      city: '',
      state: '',
      zip: '',
      agent_name: 'Demo Agent',
      agent_id: 'AGT-001',
      campaign: 'Medicare Advantage • DEMO',
      transfer_line: 'Line 1 - Priority Intake',
      call_reference: '',
      consent_attested: false
    },
    lastSubmission: null
  };
}

// ========================== OVERVIEW / DASHBOARD ==========================

function renderOverview() {
  const latest = store.submissions.slice(0, 5);
  return heading('Compliance & Intake Operations', 'Continuous mock compliance screening, deterministic CRM prefill, and 4-portal fan-out.', newBtn) +
    `<!-- METRICS GRID -->
    <div class="metrics">
      <div class="metric">
        <div class="metric-head">Total Canonical Leads <span class="metric-icon">▥</span></div>
        <div class="num">${store.total}</div>
        <div class="desc">Deterministic intake records</div>
      </div>
      <div class="metric">
        <div class="metric-head">Destination Deliveries <span class="metric-icon">✓</span></div>
        <div class="num">${store.delivered}</div>
        <div class="desc">Stored across 4 clone forms</div>
      </div>
      <div class="metric">
        <div class="metric-head">Compliance Stops <span class="metric-icon">⊘</span></div>
        <div class="num">${store.blocked}</div>
        <div class="desc">DNC & Litigator mock blocks</div>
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
        <a href="/demo/portal-alpha" target="_blank" class="linkish">Open Local Form ↗</a>
      </div>
      <div class="portal-card-mini">
        <div class="title">2. Partner Intake (Beta)</div>
        <div class="count">${store.portal_counts?.portal_beta || 0} leads</div>
        <a href="/demo/portal-beta" target="_blank" class="linkish">Open Local Form ↗</a>
      </div>
      <div class="portal-card-mini">
        <div class="title">3. Sales Registry (Gamma)</div>
        <div class="count">${store.portal_counts?.portal_gamma || 0} leads</div>
        <a href="/demo/portal-gamma" target="_blank" class="linkish">Open Local Form ↗</a>
      </div>
      <div class="portal-card-mini">
        <div class="title">4. Compliance Archive (Delta)</div>
        <div class="count">${store.portal_counts?.portal_delta || 0} leads</div>
        <a href="/demo/portal-delta" target="_blank" class="linkish">Open Local Form ↗</a>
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
                    <td>${pill(s.deliveries.filter(x => x.status === 'DELIVERED').length + '/4 DELIVERED')}</td>
                    <td><button class="btn secondary sm" onclick="deliver('${esc(s.id)}')">View / Retry</button></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : empty('No submissions yet', 'Click "New Lead Submission" above to test the automated intake flow.')}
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

    <footer>OneForm demonstration · Local deterministic mocks · No external API traffic</footer>`;
}

function empty(title, text) {
  return `<div class="empty">
    <div class="big">◇</div>
    <b>${title}</b>
    <div>${text}</div>
  </div>`;
}

// ========================== INTAKE PAGE (4-STEP GUIDED WIZARD) ==========================

function renderIntake() {
  const s = intake.screening;
  const result = s?.result;
  const isCleared = result === 'CLEARED';
  const isBlocked = result === 'BLOCKED';
  const isReview = result === 'REVIEW_REQUIRED';
  const fd = intake.formData;

  const isFormValid = fd.first_name && fd.last_name && /^\d{5}$/.test(fd.zip) && fd.agent_name && fd.agent_id && fd.consent_attested && intake.verifiedByAgent;

  return heading('New Lead Intake & Auto-Prefill', 'Screen phone number, auto-populate fictional CRM record, verify completeness, and distribute to 4 portals.') +
    `<div class="banner-synthetic">
      <strong>⚠️ DEMO — SYNTHETIC DATA ONLY</strong>
      This intake pipeline operates entirely on deterministic fictional data. Never input real consumer or Medicare information.
    </div>

    <div class="form-split">
      <div>
        <!-- STEP 1: PHONE VERIFICATION & COMPLIANCE -->
        <div class="stage ${s ? 'stage-done' : ''}">
          <div class="stephead">
            <div class="stepindex">1</div>
            <div>
              <h2>Step 1: Phone Verification & Mock Screening</h2>
              <p>Simulates TCPA, DNC, Litigator, and internal suppression clearance before intake.</p>
            </div>
          </div>

          <form id="screenForm">
            <div class="grid-form">
              <div class="field">
                <label>Fictional Phone Number (202-555-01xx) *</label>
                <input id="phoneInput" name="phone" value="${esc(intake.phone)}" placeholder="(202) 555-0104" required />
              </div>
              <div class="field">
                <label>Screening Engine Provider</label>
                <input value="Deterministic Mock Compliance Provider (Local)" disabled />
              </div>
            </div>

            <div class="samplegrid">
              <button type="button" class="sample" data-phone="2025550104">✓ 0104: Cleared (Auto-fill Eleanor)</button>
              <button type="button" class="sample" data-phone="2025550105">✓ 0105: Cleared (Auto-fill Marcus)</button>
              <button type="button" class="sample" data-phone="2025550106">✓ 0106: Cleared (Partial Arthur)</button>
              <button type="button" class="sample" data-phone="2025550107">⚠️ 0107: Cleared (Simulate CRM fail)</button>
              <button type="button" class="sample" data-phone="2025550125">✓ 0125: Cleared (Unknown/Manual)</button>
              <button type="button" class="sample" data-phone="2025550101">⊘ 0101: DNC Blocked</button>
              <button type="button" class="sample" data-phone="2025550102">⊘ 0102: Litigator Blocked</button>
              <button type="button" class="sample" data-phone="2025550103">◷ 0103: Review Required</button>
            </div>

            <div class="actionrow">
              <button type="submit" class="btn primary" id="screenSubmitBtn">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                Run Mock Compliance Check
              </button>
              <button type="button" class="btn secondary sm" onclick="resetIntake();render()">Clear / Reset</button>
            </div>
          </form>

          ${s ? `
            <div style="margin-top:16px" class="notice ${isCleared ? 'green' : isBlocked ? 'red' : 'amber'}">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
                <strong>${isCleared ? '✓ MOCK SCREENING CLEARED' : isBlocked ? '⊘ MOCK SCREENING BLOCKED' : '◷ MOCK REVIEW REQUIRED'}</strong>
                <span class="tiny">${date(s.checked_at)}</span>
              </div>
              <div style="margin-top:4px;font-size:11.5px">
                Reason: <b>${esc(s.reason)}</b> · Provider: <code>${esc(s.provider)}</code> · Screening ID: <code>${esc(s.id)}</code>
              </div>
              ${isBlocked ? '<div style="margin-top:8px;font-weight:bold;color:#f87171">❌ Compliance Block: The intake and submission workflow has been strictly disabled for this telephone number.</div>' : ''}
              ${isReview ? '<div style="margin-top:8px;font-weight:bold;color:#fbbf24">⚠️ Manual Review Hold: This number flagged internal review requirements. Lead auto-prefill and submission are held.</div>' : ''}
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

        <!-- STEP 2: CUSTOMER INFORMATION & AUTO-PREFILL -->
        <div class="stage ${isCleared ? '' : 'stage-disabled'}">
          <div class="stephead">
            <div class="stepindex">2</div>
            <div>
              <h2>Step 2: Customer Information & Auto-Prefill</h2>
              <p>Automatically prefilled from mock customer fixture upon clearance. Agent reviews and verifies.</p>
            </div>
          </div>

          ${isCleared ? `
            <div class="lookup-status-banner">
              ${intake.lookupStatus === 'LOADING' ? `
                <div class="notice" style="display:flex;align-items:center;gap:10px">
                  <span class="spinner"></span> Querying mock customer lookup service for ${esc(s.phone_masked)}...
                </div>
              ` : intake.lookupStatus === 'FOUND' ? `
                <div class="notice green">
                  <strong>✓ Customer record retrieved and prefilled</strong>
                  ${intake.isPartial ? '<span class="tag warn" style="margin-top:4px">PARTIAL RECORD</span> Address details are missing. Please obtain and enter them manually.' : 'Fields have been populated with fictional customer details. Review or edit as needed.'}
                </div>
              ` : intake.lookupStatus === 'NOT_FOUND' ? `
                <div class="notice">
                  <strong>ℹ No existing customer record found</strong>
                  Phone ${esc(s.phone_masked)} is valid and cleared, but not in our CRM fixture. Please enter customer details manually.
                </div>
              ` : intake.lookupStatus === 'FAILED' ? `
                <div class="notice red">
                  <strong>⚠️ Customer lookup failed:</strong> ${esc(intake.lookupError)}
                  <div style="margin-top:8px">
                    <button type="button" class="btn secondary sm" onclick="triggerCustomerLookup('${esc(intake.phone)}', '${esc(intake.screening_id)}')">↻ Retry CRM Lookup</button>
                    <span class="tiny" style="margin-left:8px">Or enter details manually below.</span>
                  </div>
                </div>
              ` : ''}
            </div>
          ` : ''}

          <form id="customerForm">
            <div class="grid-form">
              <div class="field">
                <label>First Name * ${prefillBadge('first_name')}</label>
                <input name="first_name" id="f_first_name" value="${esc(fd.first_name)}" placeholder="Jane" ${isCleared ? '' : 'disabled'} required />
              </div>
              <div class="field">
                <label>Last Name * ${prefillBadge('last_name')}</label>
                <input name="last_name" id="f_last_name" value="${esc(fd.last_name)}" placeholder="Doe" ${isCleared ? '' : 'disabled'} required />
              </div>
              <div class="field">
                <label>Email Address ${prefillBadge('email')}</label>
                <input name="email" id="f_email" type="email" value="${esc(fd.email)}" placeholder="jane.doe@example.test" ${isCleared ? '' : 'disabled'} />
              </div>
              <div class="field">
                <label>Street Address ${prefillBadge('address')}</label>
                <input name="address" id="f_address" value="${esc(fd.address)}" placeholder="123 Main St" ${isCleared ? '' : 'disabled'} />
              </div>
              <div class="field">
                <label>City ${prefillBadge('city')}</label>
                <input name="city" id="f_city" value="${esc(fd.city)}" placeholder="Washington" ${isCleared ? '' : 'disabled'} />
              </div>
              <div class="field">
                <label>State ${prefillBadge('state')}</label>
                <input name="state" id="f_state" value="${esc(fd.state)}" placeholder="DC" maxlength="30" ${isCleared ? '' : 'disabled'} />
              </div>
              <div class="field">
                <label>ZIP Code * (5 Digits) ${prefillBadge('zip')}</label>
                <input name="zip" id="f_zip" value="${esc(fd.zip)}" placeholder="20001" maxlength="5" pattern="[0-9]{5}" ${isCleared ? '' : 'disabled'} required />
              </div>
              <div class="field">
                <label>Campaign ${prefillBadge('campaign')}</label>
                <input name="campaign" id="f_campaign" value="${esc(fd.campaign)}" ${isCleared ? '' : 'disabled'} />
              </div>
              <div class="field">
                <label>Inbound Transfer Line ${prefillBadge('transfer_line')}</label>
                <input name="transfer_line" id="f_transfer_line" value="${esc(fd.transfer_line)}" ${isCleared ? '' : 'disabled'} />
              </div>
              <div class="field">
                <label>Call Session Reference ${prefillBadge('call_reference')}</label>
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

            <div style="margin-top:18px;border-top:1px solid var(--border-subtle);padding-top:14px">
              <label class="checkline" style="margin-bottom:10px">
                <input type="checkbox" id="verifyCheck" ${intake.verifiedByAgent ? 'checked' : ''} ${isCleared ? '' : 'disabled'} />
                <span><strong>Agent Verification:</strong> I confirm that I have reviewed all customer and contact information with the caller for accuracy and completeness.</span>
              </label>

              <label class="checkline">
                <input type="checkbox" id="consentCheck" ${fd.consent_attested ? 'checked' : ''} ${isCleared ? '' : 'disabled'} />
                <span><strong>Mock Attestation:</strong> I acknowledge that this is a synthetic demonstration record and does not contact production registries or satisfy statutory compliance requirements.</span>
              </label>
            </div>
          </form>
        </div>

        <!-- STEP 3: SUBMISSION REVIEW & FAN-OUT -->
        <div class="stage ${isCleared ? '' : 'stage-disabled'}">
          <div class="stephead">
            <div class="stepindex">3</div>
            <div>
              <h2>Step 3: Submit Once to Four Local Clone Portals</h2>
              <p>OneForm will save the canonical lead and distribute mapped records to all four portals.</p>
            </div>
          </div>

          <div class="destination-preview-grid">
            <div class="dest-preview-card">
              <div class="dest-num">1</div>
              <div>
                <strong>SmartBrains Portal (Alpha)</strong>
                <small>/demo/portal-alpha · Contact & Producer schema</small>
              </div>
            </div>
            <div class="dest-preview-card">
              <div class="dest-num">2</div>
              <div>
                <strong>Partner Intake (Beta)</strong>
                <small>/demo/portal-beta · Nested consumer & broker schema</small>
              </div>
            </div>
            <div class="dest-preview-card">
              <div class="dest-num">3</div>
              <div>
                <strong>Sales Registry (Gamma)</strong>
                <small>/demo/portal-gamma · Sales opportunity pipeline schema</small>
              </div>
            </div>
            <div class="dest-preview-card">
              <div class="dest-num">4</div>
              <div>
                <strong>Compliance Archive (Delta)</strong>
                <small>/demo/portal-delta · Evidentiary audit archive schema</small>
              </div>
            </div>
          </div>

          <div class="actionrow" style="margin-top:20px">
            <button type="button" class="btn action-cta" id="submitOnceBtn" ${isFormValid ? '' : 'disabled'}>
              🚀 Submit Once to Four Portals
            </button>
            ${!isFormValid && isCleared ? `
              <span class="tiny" style="color:#fbbf24">
                Verify first name, last name, valid 5-digit ZIP, agent info, and both verification checkboxes.
              </span>
            ` : ''}
          </div>
        </div>

        <!-- STEP 4: DISTRIBUTION RESULTS -->
        ${intake.lastSubmission ? `
          <div class="stage stage-results" id="step4Results">
            <div class="stephead">
              <div class="stepindex">4</div>
              <div>
                <h2>Step 4: Four-Portal Distribution Results</h2>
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
                      <div class="tiny" style="margin-top:4px">Attempts: ${d.attempts} · Delivered</div>
                      <div style="margin-top:8px">
                        <a href="${esc(d.target_route)}" target="_blank" class="linkish">Inspect Local Form Record ↗</a>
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
                <a href="${esc(intake.lastSubmission.deliveries[0].target_route)}" target="_blank" class="btn secondary sm">Open Local Portals</a>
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
          <h2>OneForm Automation Architecture</h2>
          <div class="mini-step">
            <i>1</i>
            <div>
              <b>Phone Screening Gate</b>
              <small>Simulates DNC, Litigator, and suppression clearance before intake.</small>
            </div>
          </div>
          <div class="mini-step">
            <i>2</i>
            <div>
              <b>Deterministic Auto-Prefill</b>
              <small>Fictional customer records loaded into form with "Mock Prefilled" badges.</small>
            </div>
          </div>
          <div class="mini-step">
            <i>3</i>
            <div>
              <b>Agent Verification</b>
              <small>Agent validates completeness; manually edits fields without overwrite.</small>
            </div>
          </div>
          <div class="mini-step">
            <i>4</i>
            <div>
              <b>Single Submit Fan-Out</b>
              <small>Canonical lead saved once, mapped via 4 adapters to 4 local destination stores.</small>
            </div>
          </div>
          <div class="mini-step">
            <i>5</i>
            <div>
              <b>Automated QA Evidence</b>
              <small>QA case created with screening timestamp, flags, and delivery receipts.</small>
            </div>
          </div>
        </div>

        <div class="panel side-note" style="margin-top:16px">
          <h2>Local Clone Form Endpoints</h2>
          <p class="tiny" style="margin-bottom:8px">Each clone form maintains an independent local UI and storage:</p>
          <ul style="padding-left:16px;margin:0;font-size:11.5px;line-height:1.7;color:var(--text-secondary)">
            <li><a href="/demo/portal-alpha" target="_blank" class="linkish">SmartBrains Portal</a> (Alpha)</li>
            <li><a href="/demo/portal-beta" target="_blank" class="linkish">Partner Intake</a> (Beta)</li>
            <li><a href="/demo/portal-gamma" target="_blank" class="linkish">Sales Registry</a> (Gamma - Fails 1st try)</li>
            <li><a href="/demo/portal-delta" target="_blank" class="linkish">Compliance Archive</a> (Delta)</li>
          </ul>
        </div>
      </aside>
    </div>`;
}

function prefillBadge(fieldName) {
  if (intake.prefilledFields[fieldName]) {
    return `<span class="badge-prefilled">Mock Prefilled</span>`;
  }
  return '';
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
           (s.agent_name || '').toLowerCase().includes(query);
  });

  return heading('Canonical Submissions', 'Central repository of all canonical leads distributed across the four destination portals.', newBtn) +
    `<section class="panel">
      <div class="table-toolbar">
        <div style="display:flex;align-items:center;gap:10px">
          <input type="text" class="table-search-input" id="subSearchInput" placeholder="Filter submissions by lead, customer, agent..." value="${esc(submissionSearchQuery)}" />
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
           (s?.first_name || '').toLowerCase().includes(query) ||
           (s?.last_name || '').toLowerCase().includes(query) ||
           (s?.phone_masked || '').toLowerCase().includes(query);
  });

  return heading('QA Review & Compliance Verification', 'Review screening evidence, original submission payload, and cross-check destination receipts.') +
    `<div class="qa-filter-bar">
      <button class="filter-btn ${qaFilter === 'ALL' ? 'active' : ''}" onclick="setQAFilter('ALL')">All Cases (${store.qa.length})</button>
      <button class="filter-btn ${qaFilter === 'PENDING' ? 'active' : ''}" onclick="setQAFilter('PENDING')">Pending (${store.qa.filter(q => q.status === 'PENDING').length})</button>
      <button class="filter-btn ${qaFilter === 'APPROVED' ? 'active' : ''}" onclick="setQAFilter('APPROVED')">Approved (${store.qa.filter(q => q.status === 'APPROVED').length})</button>
      <button class="filter-btn ${qaFilter === 'NEEDS_INFO' ? 'active' : ''}" onclick="setQAFilter('NEEDS_INFO')">Needs Info (${store.qa.filter(q => q.status === 'NEEDS_INFO').length})</button>
      <button class="filter-btn ${qaFilter === 'REJECTED' ? 'active' : ''}" onclick="setQAFilter('REJECTED')">Rejected (${store.qa.filter(q => q.status === 'REJECTED').length})</button>
    </div>

    <section class="panel">
      <div class="table-toolbar">
        <input type="text" class="table-search-input" id="qaSearchInput" placeholder="Filter QA cases by ID, customer, lead..." value="${esc(qaSearchQuery)}" />
        <small style="color:var(--text-muted)">Displaying ${filtered.length} cases</small>
      </div>

      <div class="panel-body">
        ${filtered.length ? filtered.map(q => {
          const s = store.submissions.find(x => x.id === q.submission_id);
          const history = q.audit_history || [];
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
                  <h4 style="font-size:11.5px;color:var(--text-muted);margin-bottom:4px;text-transform:uppercase;letter-spacing:0.5px">Customer & Agent Details</h4>
                  <p><strong>Customer:</strong> ${esc(s?.first_name || '')} ${esc(s?.last_name || '')}</p>
                  <p><strong>Phone:</strong> ${esc(s?.phone_masked || '')}</p>
                  <p><strong>Address:</strong> ${esc(s?.address || 'N/A')}, ${esc(s?.city || '')} ${esc(s?.state || '')} ${esc(s?.zip || '')}</p>
                  <p><strong>Agent:</strong> ${esc(s?.agent_name || '')} (ID: ${esc(s?.agent_id || '')})</p>
                  <p><strong>Campaign:</strong> ${esc(s?.campaign || '')} · Ref: ${esc(s?.call_reference || 'N/A')}</p>
                </div>

                <div>
                  <h4 style="font-size:11.5px;color:var(--text-muted);margin-bottom:4px;text-transform:uppercase;letter-spacing:0.5px">Compliance & Screening Evidence</h4>
                  <p><strong>Screening ID:</strong> <code>${esc(q.evidence?.screening_id)}</code></p>
                  <p><strong>Screening Result:</strong> ${pill(q.evidence?.result)} (${esc(q.evidence?.provider)})</p>
                  <p><strong>DNC Flag:</strong> ${esc(q.evidence?.flags?.dnc || 'NO_MATCH')} · <strong>Litigator:</strong> ${esc(q.evidence?.flags?.litigator || 'NO_MATCH')}</p>
                  <p><strong>Consent Attestation:</strong> ${esc(q.evidence?.consent)}</p>
                  <p><strong>Attested At:</strong> ${date(q.evidence?.consent_attested_at)}</p>
                </div>

                <div>
                  <h4 style="font-size:11.5px;color:var(--text-muted);margin-bottom:4px;text-transform:uppercase;letter-spacing:0.5px">Destination Form Records</h4>
                  ${s?.deliveries ? s.deliveries.map(d => `
                    <div style="font-size:11.5px;margin-bottom:4px">
                      <b>${esc(d.target_name)}:</b> ${pill(d.status)}
                      ${d.receipt ? `<br/><span class="tiny">Receipt: <code>${esc(d.receipt)}</code></span>` : ''}
                      ${d.status === 'DELIVERED' ? ` · <a href="${esc(d.target_route)}" target="_blank" class="tiny linkish">Open Form ↗</a>` : ''}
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
                  <option value="APPROVED" ${q.status === 'APPROVED' ? 'selected' : ''}>Approved (Mock Clearance)</option>
                  <option value="NEEDS_INFO" ${q.status === 'NEEDS_INFO' ? 'selected' : ''}>Needs Information</option>
                  <option value="REJECTED" ${q.status === 'REJECTED' ? 'selected' : ''}>Rejected</option>
                </select>
                <input name="reviewer" placeholder="Reviewer Name" value="${esc(q.reviewer || 'Demo QA Lead')}" style="max-width:160px"/>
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
  return heading('Integrations & Provider Architecture', 'Pluggable provider interfaces for Compliance, CRM Lookup, Destinations, Consent, and QA.') +
    `<div class="service-list">
      <div class="panel service-card">
        <h2 style="margin-bottom:12px">Pluggable Service Providers</h2>
        ${[
          ['ComplianceProvider', 'MockComplianceProvider (isolated fictional 202-555-01xx allowlist)'],
          ['CustomerLookupProvider', 'MockCustomerLookupProvider (16 fictional customer records)'],
          ['DestinationProvider', 'LocalPortalDestinationProvider (4 independent local clone form stores)'],
          ['ConsentProvider', 'DemoConsentProvider (agent attestation capture)'],
          ['QAProvider', 'IntegratedQAProvider (evidentiary compliance case generator)']
        ].map(x => `
          <div class="integration">
            <span class="integration-icon">◇</span>
            <div class="integration-info">
              <b>${x[0]}</b>
              <small>${x[1]}</small>
            </div>
            ${pill('MOCK MODE')}
          </div>
        `).join('')}
      </div>

      <div class="panel service-card">
        <h2 style="margin-bottom:12px">Four Local Form Clone Destinations</h2>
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
    </div>

    <div class="notice" style="margin-top:18px">
      <strong>Enterprise Ready Design</strong>
      All mock providers follow abstract interface contracts (see <code>providers.js</code> and <code>adapters.js</code>). Real carrier APIs, CRM databases, or DNC engines can be swapped in via environment configuration without redesigning frontend or workflow components.
    </div>`;
}

function renderActivity() {
  return heading('Activity & Audit Feed', 'Detailed immutable log of screening checks, customer lookups, deliveries, and QA reviews.') +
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
        intake.isPartial = false;
        intake.verifiedByAgent = false;
        intake.prefilledFields = {};
        intake.editedFields = {};
        intake.formData = {
          first_name: '',
          last_name: '',
          email: '',
          address: '',
          city: '',
          state: '',
          zip: '',
          agent_name: 'Demo Agent',
          agent_id: 'AGT-001',
          campaign: 'Medicare Advantage • DEMO',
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
          intake.formData[name] = e.target.value;
          intake.editedFields[name] = true;
          updateSubmitButtonState();
        }
      });
    });

    const verifyCheck = $('#verifyCheck');
    if (verifyCheck) {
      verifyCheck.addEventListener('change', e => {
        intake.verifiedByAgent = e.target.checked;
        updateSubmitButtonState();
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
    if (data.found && data.customer) {
      const c = data.customer;
      intake.lookupStatus = 'FOUND';
      intake.isPartial = Boolean(c.is_partial);

      const fieldsToFill = ['first_name', 'last_name', 'email', 'address', 'city', 'state', 'zip', 'agent_name', 'agent_id', 'campaign', 'transfer_line', 'call_reference'];
      fieldsToFill.forEach(f => {
        if (!intake.editedFields[f] && c[f] !== undefined && c[f] !== '') {
          intake.formData[f] = c[f];
          intake.prefilledFields[f] = true;
        }
      });
      toast(`Customer details prefilled for ${c.first_name || 'record'}`);
    } else {
      intake.lookupStatus = 'NOT_FOUND';
    }
  } catch (err) {
    intake.lookupStatus = 'FAILED';
    intake.lookupError = err.message;
    toast(`Customer lookup failed: ${err.message}`);
  }

  render();
}

async function executeSubmitOnce() {
  const fd = intake.formData;
  const submitBtn = $('#submitOnceBtn');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = `<span class="spinner"></span> Distributing to 4 Portals...`;
  }

  const payload = {
    ...fd,
    phone: intake.phone,
    screening_id: intake.screening_id,
    idempotency_key: crypto.randomUUID()
  };

  try {
    const lead = await api('/api/submissions', { method: 'POST', body: JSON.stringify(payload) });
    toast(`Lead ${lead.id} created. Delivering to four local portals...`);

    const deliveryResult = await api(`/api/submissions/${encodeURIComponent(lead.id)}/deliver`, { method: 'POST', body: '{}' });

    intake.lastSubmission = deliveryResult;
    await refresh();
    render();

    const deliveredCount = deliveryResult.deliveries.filter(d => d.status === 'DELIVERED').length;
    toast(`Fan-out complete: ${deliveredCount}/4 delivered. QA case opened.`);

    const resultsEl = $('#step4Results');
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
        toast('Mock screening cleared. Triggering automatic customer lookup...');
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

// Init
$('#today').textContent = new Date().toLocaleDateString('en-US', {
  month: 'short', day: 'numeric', year: 'numeric'
});
refresh().then(render).catch(e => toast('Unable to load demo: ' + e.message));

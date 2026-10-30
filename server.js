const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const {
  createScreening,
  lookupCustomer,
  createSubmission,
  processDeliveries,
  reviewQA,
  getPortalRecords,
  summary,
  TARGETS
} = require('./lib');
const { authenticateUser, requireAuth, USERS } = require('./auth');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8'
};

function send(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(JSON.stringify(data));
}

function sendHtml(res, status, html) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(html);
}

function getBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => {
      data += chunk;
      if (data.length > 50000) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(data || '{}'));
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function escapeHtml(val) {
  return String(val ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

function renderPortalPage(portalId) {
  const portalData = getPortalRecords(portalId);
  const title = portalData.portal_name;
  const records = portalData.records;

  // Destination UI Form Field Mapping specs for visible browser typing & real submission
  const portalInputSpecs = {
    portal_alpha: [
      { name: 'applicant_first_name', label: 'Applicant First Name', placeholder: 'First Name' },
      { name: 'applicant_last_name', label: 'Applicant Last Name', placeholder: 'Last Name' },
      { name: 'applicant_phone_masked', label: 'Phone', placeholder: '(***) ***-****' },
      { name: 'applicant_email', label: 'Email', placeholder: 'email@example.com' },
      { name: 'residential_address', label: 'Street Address', placeholder: 'Address' },
      { name: 'residential_city', label: 'City', placeholder: 'City' },
      { name: 'residential_state', label: 'State', placeholder: 'State' },
      { name: 'residential_zip', label: 'Residential ZIP', placeholder: '00000' }
    ],
    portal_beta: [
      { name: 'givenName', label: 'Given Name', placeholder: 'First Name' },
      { name: 'familyName', label: 'Family Name', placeholder: 'Last Name' },
      { name: 'phoneMasked', label: 'Contact Phone', placeholder: '(***) ***-****' },
      { name: 'contactEmail', label: 'Contact Email', placeholder: 'email@example.com' },
      { name: 'street', label: 'Street', placeholder: 'Street' },
      { name: 'city', label: 'City', placeholder: 'City' },
      { name: 'stateCode', label: 'State Code', placeholder: 'State' },
      { name: 'postalCode', label: 'Postal Code', placeholder: '00000' }
    ],
    portal_gamma: [
      { name: 'PROSPECT_FIRST', label: 'Prospect First Name', placeholder: 'First Name' },
      { name: 'PROSPECT_LAST', label: 'Prospect Last Name', placeholder: 'Last Name' },
      { name: 'PROSPECT_PHONE', label: 'Prospect Phone', placeholder: '(***) ***-****' },
      { name: 'PROSPECT_EMAIL', label: 'Prospect Email', placeholder: 'email@example.com' },
      { name: 'LOCATION_STREET', label: 'Location Street', placeholder: 'Street' },
      { name: 'LOCATION_CITY', label: 'Location City', placeholder: 'City' },
      { name: 'LOCATION_STATE', label: 'Location State', placeholder: 'State' },
      { name: 'LOCATION_ZIP', label: 'Location ZIP', placeholder: '00000' }
    ],
    portal_delta: [
      { name: 'subject_first_name', label: 'Subject First Name', placeholder: 'First Name' },
      { name: 'subject_last_name', label: 'Subject Last Name', placeholder: 'Last Name' },
      { name: 'masked_ani', label: 'Masked ANI', placeholder: '(***) ***-****' },
      { name: 'email_val', label: 'Email Record', placeholder: 'email@example.com' },
      { name: 'jurisdiction_state', label: 'Jurisdiction State', placeholder: 'State' },
      { name: 'jurisdiction_zip', label: 'Jurisdiction ZIP', placeholder: '00000' }
    ]
  };

  const inputs = portalInputSpecs[portalId] || [];
  const formHtml = `
    <div style="background:#0d121c;border:1px solid #192231;border-radius:10px;padding:20px;margin-bottom:24px;box-shadow:0 4px 20px rgba(0,0,0,0.5)">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;border-bottom:1px solid #192231;padding-bottom:10px">
        <h3 style="font-size:14px;color:#f8fafc;margin:0">Interactive Destination Form (Playwright Automation Target)</h3>
        <span class="badge" style="background:rgba(16,185,129,0.15);color:#34d399;border-color:rgba(16,185,129,0.3)">READY FOR AUTOMATION</span>
      </div>
      <form id="destinationForm" action="#" method="POST" onsubmit="event.preventDefault(); window.__formSubmitted = true; const note = document.getElementById('submitStatus'); note.style.display='block'; return false;">
        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(220px, 1fr));gap:12px">
          ${inputs.map(inp => `
            <div>
              <label style="display:block;font-size:11px;font-weight:600;color:#94a3b8;margin-bottom:4px">${escapeHtml(inp.label)}</label>
              <input type="text" name="${escapeHtml(inp.name)}" id="${escapeHtml(inp.name)}" placeholder="${escapeHtml(inp.placeholder)}"
                style="width:100%;box-sizing:border-box;background:#06090e;border:1px solid #192231;border-radius:6px;padding:8px 10px;color:#f8fafc;font-size:12px;outline:none" />
            </div>
          `).join('')}
        </div>
        <div style="margin-top:16px;display:flex;align-items:center;gap:12px">
          <button type="submit" id="submitDestinationBtn" 
            style="background:#2563eb;color:#fff;border:none;border-radius:6px;padding:8px 18px;font-size:12.5px;font-weight:600;cursor:pointer">
            Submit Destination Form
          </button>
          <span id="submitStatus" style="display:none;font-size:12px;color:#34d399;font-weight:600">✓ Form successfully submitted to destination</span>
        </div>
      </form>
    </div>
  `;

  const recordsHtml = records.length ? records.map((rec, i) => {
    const fields = Object.entries(rec.data || {}).map(([k, v]) => {
      let val = v;
      if (typeof v === 'object' && v !== null) {
        val = `<pre style="margin:0;font-size:11px;background:#090d14;color:#a5b4fc;padding:8px 10px;border-radius:6px;border:1px solid #192231">${escapeHtml(JSON.stringify(v, null, 2))}</pre>`;
      } else {
        val = escapeHtml(String(v ?? ''));
      }
      return `<tr>
        <td style="font-weight:600;color:#94a3b8;width:240px;font-family:ui-monospace,SFMono-Regular,monospace;font-size:11px;border-bottom:1px solid rgba(255,255,255,0.04)">${escapeHtml(k)}</td>
        <td style="color:#f8fafc;font-size:12px;border-bottom:1px solid rgba(255,255,255,0.04)">${val}</td>
      </tr>`;
    }).join('');

    return `
      <div style="background:#0d121c;border:1px solid #192231;border-radius:10px;margin-bottom:18px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.5)">
        <div style="background:#121824;padding:12px 18px;border-bottom:1px solid #192231;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
          <div>
            <strong style="color:#60a5fa;font-size:13px;font-family:ui-monospace,monospace">Receipt: ${escapeHtml(rec.receipt)}</strong>
            <span style="margin-left:12px;font-size:11px;color:#94a3b8">Lead ID: <code style="color:#38bdf8">${escapeHtml(rec.lead_id)}</code></span>
          </div>
          <div style="font-size:11px;color:#64748b">
            Delivered: ${new Date(rec.delivered_at).toLocaleString()} (Attempt ${rec.attempts})
          </div>
        </div>
        <div style="padding:14px 18px;overflow-x:auto">
          <table style="width:100%;border-collapse:collapse;font-size:12px">
            <tbody>${fields}</tbody>
          </table>
        </div>
      </div>
    `;
  }).join('') : `
    <div style="text-align:center;padding:50px 20px;background:#0d121c;border-radius:10px;border:1px solid #192231;color:#64748b">
      <div style="font-size:32px;margin-bottom:10px;color:#3b82f6">◇</div>
      <b style="color:#e2e8f0;font-size:14px">No records received yet</b>
      <p style="margin-top:6px;font-size:12px">Submit a cleared lead from the OneForm dashboard to populate this destination form.</p>
    </div>
  `;

  return `<!doctype html>
  <html lang="en">
  <head>
    <meta charset="utf-8"/>
    <meta name="viewport" content="width=device-width, initial-scale=1"/>
    <title>${escapeHtml(title)} — Local Clone Destination</title>
    <style>
      body { margin:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; background:#06090e; color:#e2e8f0; font-size:13px; }
      header { background:#090d14; color:#fff; padding:14px 28px; display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #192231; }
      .badge { background:rgba(37,99,235,0.2); color:#93c5fd; border:1px solid rgba(37,99,235,0.4); font-size:9.5px; font-weight:700; padding:3px 9px; border-radius:999px; text-transform:uppercase; letter-spacing:0.5px; }
      .container { max-width:1100px; margin:28px auto; padding:0 20px; }
      .back-nav { display:inline-flex; align-items:center; gap:6px; color:#60a5fa; text-decoration:none; font-weight:600; font-size:12px; margin-bottom:18px; }
      .back-nav:hover { text-decoration:underline; color:#93c5fd; }
      .portal-header { background:#0d121c; border:1px solid #192231; border-radius:10px; padding:20px; margin-bottom:20px; box-shadow:0 4px 20px rgba(0,0,0,0.5); }
      .stats-bar { display:flex; gap:20px; margin-top:14px; border-top:1px solid #192231; padding-top:14px; font-size:12px; color:#94a3b8; }
      table td { padding:8px 12px; }
      .tabs { display:flex; gap:8px; margin-bottom:18px; flex-wrap:wrap; }
      .tab { padding:7px 14px; border-radius:6px; text-decoration:none; font-size:11.5px; font-weight:600; transition:all .15s; }
      .tab.active { background:linear-gradient(135deg,rgba(37,99,235,0.3),rgba(37,99,235,0.15)); color:#bfdbfe; border:1px solid rgba(37,99,235,0.5); box-shadow:0 0 12px rgba(37,99,235,0.2); }
      .tab.inactive { background:rgba(255,255,255,0.03); color:#94a3b8; border:1px solid #192231; }
      .tab.inactive:hover { background:rgba(255,255,255,0.06); color:#fff; }
      code { font-family:ui-monospace,monospace; background:rgba(255,255,255,0.05); padding:2px 6px; border-radius:4px; font-size:11px; }
    </style>
  </head>
  <body>
    <header>
      <div style="display:flex;align-items:center;gap:12px">
        <span style="font-size:18px;color:#3b82f6">◈</span>
        <strong style="font-size:15px;color:#fff">${escapeHtml(title)}</strong>
        <span class="badge">DESTINATION PORTAL</span>
      </div>
      <div>
        <span style="font-size:11px;color:#34d399;font-weight:700">● LIVE ENDPOINT</span>
      </div>
    </header>

    <div class="container">
      <a href="/" class="back-nav">← Return to OneForm Dashboard</a>

      <div class="tabs">
        <a href="/demo/portal-alpha" class="tab ${portalId === 'portal_alpha' ? 'active' : 'inactive'}">1. SmartBrains (Alpha)</a>
        <a href="/demo/portal-beta" class="tab ${portalId === 'portal_beta' ? 'active' : 'inactive'}">2. Partner Intake (Beta)</a>
        <a href="/demo/portal-gamma" class="tab ${portalId === 'portal_gamma' ? 'active' : 'inactive'}">3. Sales Registry (Gamma)</a>
        <a href="/demo/portal-delta" class="tab ${portalId === 'portal_delta' ? 'active' : 'inactive'}">4. Compliance Archive (Delta)</a>
      </div>

      <div class="portal-header">
        <h1 style="font-size:20px;margin:0 0 6px 0;color:#fff">${escapeHtml(title)}</h1>
        <p style="margin:0;color:#94a3b8;font-size:12.5px">
          This local form destination stores independent canonical payloads delivered via OneForm's fan-out adapter.
        </p>
        <div class="stats-bar">
          <div>Total Stored Leads: <strong style="color:#fff">${records.length}</strong></div>
          <div>Adapter ID: <code>${escapeHtml(portalId)}</code></div>
          <div>Status: <span style="color:#34d399;font-weight:600">● Live Local Clone</span></div>
        </div>
      </div>

      <!-- LIVE INTERACTIVE FORM -->
      ${formHtml}

      <h2 style="font-size:15px;margin:0 0 14px 0;color:#e2e8f0">Delivered Lead Records</h2>
      ${recordsHtml}
    </div>
  </body>
  </html>`;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline';");
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');

    // 1. Health & State API
    if (req.method === 'GET' && pathname === '/api/state') return send(res, 200, summary());
    if (req.method === 'GET' && pathname === '/api/health') {
      const { postgresRepo } = require('./repository');
      const pgOk = postgresRepo.isAvailable();
      return send(res, 200, {
        ok: true,
        postgres: pgOk,
        mode: process.env.ONEFORM_PROVIDER_MODE || 'DEMO',
        automation_mode: process.env.AUTOMATION_MODE || 'mock',
        typing_profile: process.env.TYPING_PROFILE || 'NORMAL',
        headless: process.env.HEADLESS === 'true',
        version: '10.0.0'
      });
    }

    // Monitoring & Operational Controls API (Phase 10.9)
    if (req.method === 'GET' && pathname === '/api/admin/metrics') {
      requireAuth(req, 'config_write');
      const { postgresRepo } = require('./repository');
      const { getDeliveryQueue } = require('./worker');
      const pgOk = postgresRepo.isAvailable();
      let jobCounts = { waiting: 0, active: 0, completed: 0, failed: 0 };
      try {
        const queue = getDeliveryQueue();
        if (queue) jobCounts = await queue.getJobCounts();
      } catch (_) {}

      return send(res, 200, {
        status: 'HEALTHY',
        database: {
          type: 'PostgreSQL 16 (Dedicated oneform-postgres)',
          connected: pgOk
        },
        queue: {
          type: 'BullMQ 6 (Dedicated oneform-redis:6381)',
          counts: jobCounts
        },
        workers: {
          concurrency: 2,
          browser_driver: 'Playwright (Chrome Channel)'
        },
        timestamp: new Date().toISOString()
      });
    }

    // Auth & User API
    if (req.method === 'POST' && pathname === '/api/auth/login') {
      const body = await getBody(req);
      const authResult = authenticateUser(body.username, body.password);
      if (!authResult) {
        return send(res, 401, { error: 'Invalid username or password' });
      }
      return send(res, 200, authResult);
    }

    if (req.method === 'GET' && pathname === '/api/auth/users') {
      requireAuth(req, 'users_manage');
      return send(res, 200, USERS.map(({ passwordHash, ...u }) => u));
    }

    // Automation Configuration & Demo Controls API
    if (req.method === 'POST' && pathname === '/api/automation/config') {
      requireAuth(req, 'config_write');
      const body = await getBody(req);
      if (body.automation_mode) process.env.AUTOMATION_MODE = body.automation_mode;
      if (body.typing_profile) process.env.TYPING_PROFILE = body.typing_profile;
      if (body.headless !== undefined) process.env.HEADLESS = String(body.headless);
      if (body.visual_demo !== undefined) process.env.AUTOMATION_VISUAL_DEMO = String(body.visual_demo);
      if (body.keep_browser_open !== undefined) process.env.KEEP_BROWSER_OPEN = String(body.keep_browser_open);
      if (body.run_mode) process.env.BROWSER_RUN_MODE = body.run_mode;
      if (body.corrections_enabled !== undefined) process.env.DEMO_CORRECTIONS_ENABLED = String(body.corrections_enabled);

      return send(res, 200, {
        automation_mode: process.env.AUTOMATION_MODE || 'browser',
        typing_profile: process.env.TYPING_PROFILE || 'DEMO',
        headless: process.env.HEADLESS === 'true',
        visual_demo: process.env.AUTOMATION_VISUAL_DEMO === 'true',
        keep_browser_open: process.env.KEEP_BROWSER_OPEN === 'true',
        run_mode: process.env.BROWSER_RUN_MODE || 'sequential',
        corrections_enabled: process.env.DEMO_CORRECTIONS_ENABLED !== 'false'
      });
    }

    if (req.method === 'GET' && pathname === '/api/automation/config') {
      return send(res, 200, {
        automation_mode: process.env.AUTOMATION_MODE || 'browser',
        typing_profile: process.env.TYPING_PROFILE || 'DEMO',
        headless: process.env.HEADLESS === 'true',
        visual_demo: process.env.AUTOMATION_VISUAL_DEMO === 'true',
        keep_browser_open: process.env.KEEP_BROWSER_OPEN === 'true',
        run_mode: process.env.BROWSER_RUN_MODE || 'sequential',
        corrections_enabled: process.env.DEMO_CORRECTIONS_ENABLED !== 'false'
      });
    }

    // Live Browser Automation Demo Logs Streaming API
    if (req.method === 'GET' && pathname === '/api/automation/demo-logs') {
      const { getDemoLogs } = require('./automation');
      const since = url.searchParams.get('since');
      return send(res, 200, { logs: getDemoLogs(since) });
    }

    // Direct Launch Visible Demo Submission API
    if (req.method === 'POST' && pathname === '/api/automation/launch-demo') {
      const { RealPlaywrightBrowserDriver, logDemo, clearDemoLogs } = require('./automation');
      clearDemoLogs();

      // Configure visible demonstration settings
      process.env.AUTOMATION_MODE = 'browser';
      process.env.AUTOMATION_VISUAL_DEMO = 'true';
      process.env.HEADLESS = 'false';
      process.env.TYPING_PROFILE = 'DEMO';
      process.env.KEEP_BROWSER_OPEN = 'true';

      const body = await getBody(req);
      const submissionId = body.submission_id;
      const db = summary();
      const submission = db.submissions.find(s => s.id === submissionId) || db.submissions[0];

      if (!submission) {
        return send(res, 400, { error: 'No verified submission available to demonstrate. Please submit or screen a lead first.' });
      }

      const driver = new RealPlaywrightBrowserDriver({
        baseUrl: `http://127.0.0.1:${PORT}`,
        headless: false,
        visualDemo: true,
        profile: 'DEMO',
        keepBrowserOpen: true
      });

      // Execute demonstration in background and return immediate session response
      logDemo({ message: `Session initiated for verified lead ${submission.id}` });
      driver.runFullVisibleDemo(submission.canonical, db).catch(err => {
        logDemo({ message: `Visible Demo execution error: ${err.message}`, level: 'error' });
      });

      return send(res, 200, {
        started: true,
        lead_id: submission.id,
        session_id: `DEMO-SESSION-${Date.now().toString(36).toUpperCase()}`,
        status: 'RUNNING',
        message: 'Visible Chrome browser launched on host display.'
      });
    }

    // 2. Compliance Screening API
    if (req.method === 'POST' && pathname === '/api/screenings') {
      requireAuth(req, 'screen');
      return send(res, 201, createScreening(await getBody(req)));
    }

    // 3. Customer Lookup API (Phase 1 & Part A)
    if (req.method === 'GET' && pathname === '/api/customers/lookup') {
      requireAuth(req, 'lookup');
      const phone = url.searchParams.get('phone');
      const screeningId = url.searchParams.get('screening_id');
      const result = await lookupCustomer(phone, screeningId);
      return send(res, 200, result);
    }

    // 4. Submissions API
    if (req.method === 'POST' && pathname === '/api/submissions') {
      const user = requireAuth(req, 'submit');
      const body = await getBody(req);
      if (!body.team_id && user.team_id) body.team_id = user.team_id;
      return send(res, 201, await createSubmission(body));
    }

    // Submissions Get API with Team Authorization
    const subGet = pathname.match(/^\/api\/submissions\/([^/]+)$/);
    if (req.method === 'GET' && subGet) {
      const user = requireAuth(req, 'submissions_read');
      const submissionId = decodeURIComponent(subGet[1]);
      const db = summary();
      const s = db.submissions.find(item => item.id === submissionId);
      if (!s) return send(res, 404, { error: 'Submission not found' });

      // Object-level Team Authorization Enforcement
      if (user.role === 'AGENT' && s.team_id && user.team_id && s.team_id !== user.team_id) {
        return send(res, 403, { error: 'Forbidden: You do not have permission to view submissions from another team' });
      }

      return send(res, 200, s);
    }

    // 5. Deliveries / Retries API
    const deliver = pathname.match(/^\/api\/submissions\/([^/]+)\/deliver$/);
    if (req.method === 'POST' && deliver) {
      requireAuth(req, 'deliver');
      const targetParam = url.searchParams.get('target_id');
      const submissionId = decodeURIComponent(deliver[1]);
      return send(res, 200, await processDeliveries(submissionId, targetParam));
    }

    // 6. QA Review API
    const qa = pathname.match(/^\/api\/qa\/([^/]+)$/);
    if (req.method === 'PATCH' && qa) {
      requireAuth(req, 'qa_write');
      return send(res, 200, reviewQA(decodeURIComponent(qa[1]), await getBody(req)));
    }

    // 7. Portal Data APIs (JSON)
    const portalApi = pathname.match(/^\/api\/portals\/(portal_[a-z]+)$/);
    if (req.method === 'GET' && portalApi) {
      return send(res, 200, getPortalRecords(portalApi[1]));
    }

    // 8. Portal UI Routes (/demo/portal-alpha, /demo/portal-beta, /demo/portal-gamma, /demo/portal-delta)
    const portalPageMap = {
      '/demo/portal-alpha': 'portal_alpha',
      '/demo/portal-beta': 'portal_beta',
      '/demo/portal-gamma': 'portal_gamma',
      '/demo/portal-delta': 'portal_delta'
    };
    if (req.method === 'GET' && portalPageMap[pathname]) {
      return sendHtml(res, 200, renderPortalPage(portalPageMap[pathname]));
    }

    if (req.method !== 'GET') return send(res, 404, { error: 'Unknown endpoint' });

    // 9. Static Assets (index.html, app.js, styles.css)
    const file = pathname === '/' ? 'index.html' : pathname.replace(/^\//, '');
    if (!['index.html', 'app.js', 'styles.css', 'favicon.ico'].includes(file)) {
      return send(res, 404, { error: 'Not found' });
    }
    const filePath = path.join(__dirname, 'public', file);
    if (!fs.existsSync(filePath)) {
      return send(res, 404, { error: 'File not found' });
    }
    res.writeHead(200, {
      'Content-Type': contentTypes[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    send(res, err.status || 500, { error: err.status ? err.message : 'Internal demo server error' });
    if (!err.status) console.error(err);
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => console.log(`OneForm DEMO http://${HOST}:${PORT} (synthetic data only)`));
}

module.exports = server;

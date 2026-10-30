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
        <span class="badge">LOCAL CLONE DESTINATION</span>
      </div>
      <div>
        <span style="font-size:11px;color:#f59e0b;font-weight:700">● SYNTHETIC DATA ONLY</span>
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

    // 1. Health & State API
    if (req.method === 'GET' && pathname === '/api/state') return send(res, 200, summary());
    if (req.method === 'GET' && pathname === '/api/health') return send(res, 200, { ok: true, mode: 'DEMO', providers: 'MOCK', version: '2.0.0' });

    // 2. Compliance Screening API
    if (req.method === 'POST' && pathname === '/api/screenings') return send(res, 201, createScreening(await getBody(req)));

    // 3. Customer Lookup API (Phase 1)
    if (req.method === 'GET' && pathname === '/api/customers/lookup') {
      const phone = url.searchParams.get('phone');
      const screeningId = url.searchParams.get('screening_id');
      const result = await lookupCustomer(phone, screeningId);
      return send(res, 200, result);
    }

    // 4. Submissions API
    if (req.method === 'POST' && pathname === '/api/submissions') return send(res, 201, await createSubmission(await getBody(req)));

    // 5. Deliveries / Retries API
    const deliver = pathname.match(/^\/api\/submissions\/([^/]+)\/deliver$/);
    if (req.method === 'POST' && deliver) {
      const targetParam = url.searchParams.get('target_id');
      const submissionId = decodeURIComponent(deliver[1]);
      return send(res, 200, await processDeliveries(submissionId, targetParam));
    }

    // 6. QA Review API
    const qa = pathname.match(/^\/api\/qa\/([^/]+)$/);
    if (req.method === 'PATCH' && qa) return send(res, 200, reviewQA(decodeURIComponent(qa[1]), await getBody(req)));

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

# OneForm — Compliance-first intake & four-form fan-out (DEMO)

OneForm is an end-to-end functional prototype of a Medicare call-center lead intake, auto-prefilling, four-destination fan-out, and QA review workflow. It operates deterministically using fictional synthetic data with zero external API dependencies.

## Start locally

Requires **Node.js 20+**. Standard Node.js library only; no external package dependencies required.

```bash
npm start
# open http://127.0.0.1:3000
```

Run tests:
```bash
npm test
```

## Try the Complete End-to-End Workflow

Open `http://127.0.0.1:3000` and follow the 4-step intake flow:

1. **Step 1: Phone Verification & Compliance Screening**
   - Click sample button or enter `2025550104`.
   - Click **Run mock compliance check**.
   - Screening flags DNC/Litigator/Suppression as CLEARED.
2. **Step 2: Customer Information & Auto-Prefill**
   - Eleanor Vance's records are automatically retrieved from the mock customer fixture.
   - Populated fields are flagged with **Mock Prefilled** badges.
   - Edit any field without losing data.
   - Check **Agent Verification** and **Mock Attestation**.
3. **Step 3: Submit Once to Four Portals**
   - Click **Submit Once to Four Portals**.
   - Saves canonical lead representation and fans out to all 4 destination clone forms.
4. **Step 4: Distribution Results & Verification**
   - View real-time status across all four destinations:
     - **SmartBrains Portal (Alpha)**: Delivered
     - **Partner Intake (Beta)**: Delivered
     - **Sales Registry (Gamma)**: Simulated 1st attempt failure (retryable)
     - **Compliance Archive (Delta)**: Delivered
   - Click **Retry Sales Registry** to test recovery (never duplicates Alpha/Beta/Delta).
   - Click **Inspect Local Form Record** to open each destination portal UI and inspect the received, mapped data.
5. **Step 5: QA Review & Audit Evidence**
   - Navigate to **QA Review** to inspect the case.
   - View customer/agent summary, original screening ID & timestamps, consent attestation, destination receipts, and audit history.
   - Update status to `APPROVED`, `NEEDS_INFO`, or `REJECTED` with reviewer notes.

## Example Fictional Phone Numbers

| Phone | Screening Result | Lookup Behavior | Notes |
|---|---|---|---|
| `2025550101` | **DNC BLOCKED** | Lookup withheld | Disables intake and submission |
| `2025550102` | **LITIGATOR BLOCKED**| Lookup withheld | Disables intake and submission |
| `2025550103` | **REVIEW REQUIRED** | Submission held | Halts intake until compliance review |
| `2025550104` | **CLEARED (MOCK)** | Auto-fills Eleanor Vance | Complete customer record |
| `2025550105` | **CLEARED (MOCK)** | Auto-fills Marcus Holloway | Alternative cleared record |
| `2025550106` | **CLEARED (MOCK)** | Auto-fills Arthur Dent | Partial record requiring manual address/ZIP |
| `2025550107` | **CLEARED (MOCK)** | Simulated CRM lookup failure | Tests retry state and manual entry fallback |
| `2025550125` | **CLEARED (MOCK)** | `NOT_FOUND` | Valid number not in CRM; allows manual entry |

## Local Clone Form Destinations

The application includes 4 dedicated local clone forms with independent routes, visible UI, and persistence:

- **Portal Alpha**: [`/demo/portal-alpha`](http://127.0.0.1:3000/demo/portal-alpha) — *SmartBrains Portal* (Contact & Producer schema)
- **Portal Beta**: [`/demo/portal-beta`](http://127.0.0.1:3000/demo/portal-beta) — *Partner Intake* (Nested consumer & broker schema)
- **Portal Gamma**: [`/demo/portal-gamma`](http://127.0.0.1:3000/demo/portal-gamma) — *Sales Registry* (Pipeline opportunity schema)
- **Portal Delta**: [`/demo/portal-delta`](http://127.0.0.1:3000/demo/portal-delta) — *Compliance Archive* (Evidentiary audit archive schema)

## Architecture & Provider Interfaces

The codebase isolates mock components behind abstract provider interfaces:

- `ComplianceProvider` (`MockComplianceProvider`) in [providers.js](file:///providers.js)
- `CustomerLookupProvider` (`MockCustomerLookupProvider`) in [providers.js](file:///providers.js)
- `DestinationProvider` (`LocalPortalDestinationProvider`) in [providers.js](file:///providers.js)
- `ConsentProvider` in [providers.js](file:///providers.js)
- `QAProvider` in [providers.js](file:///providers.js)
- Shared canonical transformer and portal mapping adapters in [adapters.js](file:///adapters.js)
- Browser automation driver and Playwright specs in [automation.js](file:///automation.js) and [playwright.e2e.spec.js](file:///tests/playwright.e2e.spec.js)

## Backend API

- `GET /api/health` — Status and demo mode confirmation
- `GET /api/state` — Aggregated dashboard state, portal counts, masked phones
- `POST /api/screenings` — `{ "phone": "2025550104" }`
- `GET /api/customers/lookup?phone=2025550104&screening_id=...` — Verified customer lookup
- `POST /api/submissions` — Create canonical lead and enqueue 4 portal deliveries
- `POST /api/submissions/:id/deliver[?target_id=...]` — Deliver or retry specific targets idempotently
- `GET /api/portals/:portal_id` — Inspect JSON records for a destination portal
- `PATCH /api/qa/:id` — Update QA review status, reviewer, and notes with audit log

---

## True Visible Demo Mode (Playwright Real Form Filling)

OneForm includes a **True Visible Demo Mode** that demonstrates automated form filling in front of the user like a human operator across all 4 local destination portals:
1. **Portal Alpha** (SmartBrains)
2. **Portal Beta** (Partner Intake)
3. **Portal Gamma** (Sales Registry)
4. **Portal Delta** (Compliance Archive)

### Key Features of Visible Demo Mode
- **Controlled Chrome Window**: Launches a dedicated local Google Chrome instance (`channel: 'chrome'`, `headless: false`). It operates in its own isolated browser context and does **NOT** type into or hijack manually opened browser tabs.
- **Four Dedicated Tabs**: Simultaneously opens the 4 local destination forms into separate tabs in the controlled browser window.
- **Sequential Tab Focus & Viewport Scrolling**: Brings the active tab to the front (`page.bringToFront()`) and smoothly scrolls inputs into view before interacting.
- **Realistic Keystroke Cadence**: Emulates human typing with configurable pauses (`DEMO` profile: ~140ms/char, 550ms think pause, 1200ms between tabs).
- **Deliberate Mistakes & Backspace Corrections**: In `DEMO` mode with corrections enabled, the driver intentionally creates realistic typos on selected fields (e.g. `first_name`, `street`), pauses as if noticing the error, visibly executes `Backspace` keypresses, and retypes the correct characters.
- **Real UI Submission & Cryptographic Receipts**: Automatically clicks `#submitDestinationBtn` on each page, records confirmed receipts in PostgreSQL and QA tracking, and reloads the destination UI to display the newly committed record.
- **Persistent Inspection Window**: With `KEEP_BROWSER_OPEN=true`, the browser window and all four populated tabs remain open after completion for inspection.
- **Live Event Stream**: Real-time browser actions, keystrokes, typos, corrections, and receipts stream into the OneForm terminal UI in real time via `/api/automation/demo-logs`.

### How to Run Visible Demo Mode

#### 1. Via the Web Dashboard (One Click)
1. Start the OneForm server:
   ```bash
   npm start
   ```
2. Open `http://127.0.0.1:3000` in your web browser.
3. In **Step 1**, enter fictional phone `2025550144` and click **Run mock compliance check**.
4. In **Step 2**, pick candidate attributes and check **Agent Verification**.
5. In **Step 4 (Distribution & Browser Automation)**:
   - Configure **Typing Cadence**: `DEMO (Slow & Human-like ~140ms/char)`.
   - Check **Visual Demo (Headless: False)**.
   - Check **Human-like Typos & Corrections**.
   - Check **Keep Browser Open after Run**.
   - Click the prominent **👁️ Launch Visible Demo Submission** button.
6. A visible Chrome window will launch immediately, open all 4 tabs, switch between them, and visibly type in each form while the live log terminal below displays every keystroke and backspace action.

#### 2. Via Environment Variables
You can start OneForm with visible demo defaults preconfigured in `.env`:
```env
AUTOMATION_MODE="browser"
AUTOMATION_VISUAL_DEMO="true"
HEADLESS="false"
TYPING_PROFILE="DEMO"
BROWSER_RUN_MODE="sequential"
KEEP_BROWSER_OPEN="true"
DEMO_CORRECTIONS_ENABLED="true"
```

#### 3. Verification Test Suite
Run the full test suite including the visible demo verification suite:
```bash
node --test tests/app.test.js tests/e2e.test.js tests/phase10.reliability.test.js tests/demo.mode.verification.test.js
```
All 41 tests execute and pass deterministically.

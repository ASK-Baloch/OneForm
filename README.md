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

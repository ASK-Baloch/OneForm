# OneForm — Enterprise UI/UX Redesign & Dark/Light Theme System

## Overview
This document outlines the complete architectural redesign and dual-mode theme engineering for **OneForm MVP**. The implementation delivers a modern, crisp SaaS interface while preserving 100% of the underlying business logic, Playwright browser automation demo modes, compliance screening, candidate resolution flows, QA tracking, and automated tests.

---

## 1. Dual Theme System & Design Tokens
Both Dark (default enterprise) and Light themes are driven by semantic CSS variables defined on `:root, [data-theme="dark"]` and `[data-theme="light"]`.

### Core Token Variables
- **Surfaces & Cards**: `--bg-base`, `--bg-sidebar`, `--bg-card`, `--bg-card-elevated`, `--bg-card-subtle`
- **Borders & Dividers**: `--border-subtle`, `--border-medium`, `--border-focus`
- **Typography & States**: `--text-white`, `--text-primary`, `--text-secondary`, `--text-muted`, `--text-placeholder`
- **Form Controls**: `--bg-input`, `--bg-input-focus`, `--bg-input-disabled`, `--input-text`, `--input-text-disabled`, `--input-border`
- **Status Accents**:
  - Success: `--status-good-bg`, `--status-good-border`, `--status-good-text`
  - Warning / Attention: `--status-warn-bg`, `--status-warn-border`, `--status-warn-text`
  - Blue / Active: `--status-blue-bg`, `--status-blue-border`, `--status-blue-text`
  - Red / Critical: `--status-bad-bg`, `--status-bad-border`, `--status-bad-text`

---

## 2. Universal Form Controls & Readability Fixes
- **High Contrast Inputs**: In light mode, inputs have pure white backgrounds (`#ffffff`), dark readable text (`#0f172a`), subtle slate borders (`#cbd5e1`), and blue focus rings. In dark mode, deep obsidian backgrounds (`#0b0f17`) with crisp off-white text (`#f8fafc`).
- **Autofill Overrides**: Addressed WebKit `-webkit-autofill` defaults to prevent dark text on dark backgrounds or light text on light backgrounds.
- **Search & Dropdowns**: Top navigation search, table filtering inputs, and native `<select><option>` elements adapt automatically across routes.

---

## 3. Top Navigation & Theme Switcher
- Added dynamic `#themeToggleBtn` in the top bar.
- **Affordance Logic**: In Light Mode, the button displays a Moon icon and the label `"Dark Mode"`; in Dark Mode, it displays a Sun icon and the label `"Light Mode"`.
- **Persistence**: Preferences are stored in `localStorage` under `oneform_theme` and applied during initial page load.

---

## 4. Consent Attestation Confirmation Action Tile
- Replaced the simple checkbox / small button with a 3-zone enterprise action tile:
  1. **Left Indicator Pill**: Circular check indicator displaying a checkmark when confirmed and a plus sign when pending.
  2. **Middle Content**: Bold header with dynamic status badges (`[Action Required]` in amber vs `[✓ Confirmed]` in emerald) and descriptive attestation copy.
  3. **Right Action Tag**: Context-aware button tag (`Click to Confirm` vs `Verified`).
- Fully accessible via keyboard and aria-pressed attributes, while maintaining hidden checkbox synchronization for existing form payloads.

---

## 5. Toast Notifications & Automation Demo Controls
- **Toast Alerts**: Upgraded `#toast` to dynamically reflect theme tokens (`#ffffff` card in light mode, `#0d121c` in dark mode) with high-contrast text and a distinctive primary accent bar (`border-left: 4px solid var(--primary)`).
- **Playwright Demo Controls**: Updated `.automation-controls-stage` and `.demo-log-console` to use theme variables for consistent contrast during live browser demos.

---

## 6. Verification & Test Suite
- Automated regression test suite: `tests/theme.test.js` tests theme toggling, persistence, and input computed colors.
- Full unit & E2E suite: All 35 core tests and additional theme test suites pass with zero regressions.


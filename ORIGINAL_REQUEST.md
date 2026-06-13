# Original User Request

## Initial Request — 2026-06-12T16:39:50Z

An automated documentation checker that visits all pages under `https://developers.deriv.com/docs/` and verifies the current project's codebase against the latest API documentation to ensure correct and up-to-date integration.

Working directory: d:/Bynex/bynex-trader 2026
Integrity mode: development

## Requirements

### R1. Documentation Scraping
Browse and extract the latest API guidelines, endpoints, and integration instructions from all pages under `https://developers.deriv.com/docs/`.

### R2. Codebase Analysis
Analyze the project codebase to identify how the Deriv API is currently integrated, including WebSocket and REST usage, authentication flows, and data structures.

### R3. Verification and Comparison
Compare the extracted documentation with the project's codebase to identify discrepancies, outdated API usage, missing required parameters, or opportunities for improvement.

### R4. Reporting
Generate a comprehensive Markdown report (`deriv_api_verification_report.md`) detailing the findings. The report must include actionable steps and specific file paths that require updates.

## Acceptance Criteria

### Execution & Navigation
- [ ] The agent successfully accesses and extracts information from the Deriv documentation website.

### Analysis & Reporting
- [ ] The generated report clearly identifies the specific files in the project where Deriv API calls are made.
- [ ] The report lists concrete discrepancies or confirms correct usage by citing specific sections of the Deriv documentation compared to specific lines/files in the project.
- [ ] The final output is saved as `deriv_api_verification_report.md` in the working directory.

---

## Follow-up — 2026-06-13T12:00:00Z

Perform a deep audit, verification, and repair of the **Bynex Trader 2026** trading application — a Vite/React SPA with an Express backend that integrates with the **Deriv API** via OAuth 2.0 (PKCE) and WebSocket. The audit must cross-reference every API integration point against the live Deriv developer documentation at `https://developers.deriv.com/docs/` and fix all bugs, broken flows, and mismatches found.

Working directory: `d:\Bynex\bynex-trader 2026`
Integrity mode: development

---

## Context & Key Architecture

The project has these critical layers that must all be audited:

- **`src/services/authService.js`** — PKCE generation, OAuth flow initiation, callback handling, session recovery
- **`src/services/derivApiService.js`** — OAuth URL builder, token exchange, REST API calls (accounts, OTP, demo reset)
- **`src/services/derivWebSocketService.js`** — Standalone WS service class (used minimally, may conflict with hook)
- **`hooks/useDeriv.js`** — Main React hook: dual WebSocket management (public + authenticated), proposal subscriptions, trade execution, reconnection logic
- **`server.js`** — Express server: token exchange proxy, session management, Postgres (Vercel), withdrawal/cashier endpoints
- **`api/[...path].js`** — Vercel serverless handler: stateless token exchange (no session), same endpoints as server.js
- **`constants.jsx`** — `DERIV_WS_URL`, timeframe config, doc links
- **`components/`** — UI components (TradeForm, ChartControls, MarketSelector, TradingChart, Navigation, etc.)
- **`App.jsx`** — Root component with routing, OAuth callback route, all UI pages

**Official API Rules (from AGENTS.md — must be enforced):**
- Authorization endpoint: `https://auth.deriv.com/oauth2/auth`
- Token endpoint: `https://auth.deriv.com/oauth2/token`
- WebSocket Base URL: `wss://api.derivws.com/trading/v1/options/ws/{endpoint}`
- REST Base URL: `https://api.derivws.com`
- PKCE: code_verifier + code_challenge + code_challenge_method=S256
- Use `req_id` for WebSocket requests; implement `forget`/`forget_all` for subscription cleanup

---

## Requirements

### R1. Scrape and Cross-Reference Deriv Documentation
Browse all relevant pages under `https://developers.deriv.com/docs/` (getting-started, authentication, oauth, trade flows, WebSocket message formats, error codes, account management, REST endpoints). Extract the canonical API shapes, required parameters, correct endpoint URLs, error handling patterns, and any deprecated vs. current methods. Use this as the ground truth for all verification below.

### R2. Deep Audit and Fix: OAuth & Authentication Flow
Verify and fix the complete auth flow end-to-end:
- PKCE parameters (verifier length, charset, challenge method = S256, base64url encoding)
- `generateAuthUrl()` — all required params per docs (`response_type`, `client_id`, `redirect_uri`, `scope`, `state`, `code_challenge`, `code_challenge_method`)
- Token exchange in `server.js` (`/api/deriv/token`) and `api/[...path].js` — correct `grant_type`, headers (`Content-Type: application/x-www-form-urlencoded`), body params per Deriv docs
- Callback handling in `authService.handleOAuthCallback()` — state validation, verifier retrieval, error propagation
- Session storage vs. in-memory token split — security correctness
- The Vercel serverless handler (`api/[...path].js`) is stateless — ensure session/token recovery gracefully falls back for Vercel deployments

### R3. Deep Audit and Fix: WebSocket Connections & Subscription Management
Verify all WebSocket usage in `useDeriv.js` and `derivWebSocketService.js`:
- Correct WS URL format per AGENTS.md (`wss://api.derivws.com/trading/v1/options/ws/{endpoint}`) — check if `public` endpoint and OTP-authenticated endpoint URLs are correct
- OTP flow: `getOtpUrl()` REST call → `POST /trading/v1/options/accounts/{accountId}/otp` → use returned URL for authenticated WebSocket
- `req_id` usage: every WS request must include a unique `req_id`; responses must be matched by `req_id`
- `forget` / `forget_all` subscription lifecycle — verify all subscribe streams are properly cleaned up on unmount, symbol change, or account switch
- Ping interval (30s keep-alive) — verify correct implementation
- Reconnection logic with exponential backoff — verify no memory leaks, no stale closure issues
- Dual-socket routing logic (public vs. auth WS) — verify proposals, ticks, buy/sell go to correct sockets
- `proposal_open_contract` subscription — verify correct message handling and contract state updates

### R4. Deep Audit and Fix: REST API Calls
Verify all REST calls in `derivApiService.js` against current Deriv REST docs:
- `GET /trading/v1/options/accounts` — correct headers (`Deriv-App-ID`, `Authorization: Bearer {token}`)
- `POST /trading/v1/options/accounts` — correct body shape for account creation
- `POST /trading/v1/options/accounts/{id}/otp` — correct request and response parsing
- `POST /trading/v1/options/accounts/{id}/reset-demo-balance` — correct endpoint and response
- Response shape mapping in `getAccountsInfo()` — `account_id`, `balance`, `currency`, `email`, `account_type` → verify field names match actual API response
- Error handling — `data.errors[0].message` pattern, HTTP status propagation

### R5. Deep Audit and Fix: Components and Trading Flows
Audit all UI components for correctness of API usage:
- `TradeForm.jsx` — proposal subscription params (contract_type, duration, duration_unit, basis, amount, symbol), buy payload shape, passthrough fields
- `ChartControls.jsx` — candles/ticks_history WebSocket message formats, `ticks_history` vs `candles` request params
- `MarketSelector.jsx` — `active_symbols` message handling, correct field names
- `TradingChart.jsx` — chart data feed correctness
- `Navigation.jsx` — auth state display, account switching
- `App.jsx` — OAuth callback route handling, `AUTH_STATE_CHANGED` event dispatch after successful login, routing correctness

### R6. Fix All Identified Issues
After completing the audit (R1-R5), apply all necessary fixes directly to the project files. Each fix must:
- Be documented with a comment explaining what was wrong and what the correct behavior is per the Deriv docs
- Not break existing functionality that is already correct
- Follow the coding style of the surrounding file

---

## Acceptance Criteria

### Documentation Cross-Reference
- [ ] All pages under `https://developers.deriv.com/docs/` relevant to this project have been read and a summary of key API shapes/URLs has been produced
- [ ] Any discrepancies between the codebase and official docs are explicitly listed before fixes are applied

### OAuth & Authentication
- [ ] PKCE flow is correct: verifier is 43-128 chars, challenge is SHA-256 base64url encoded, no padding
- [ ] `generateAuthUrl()` produces a valid URL with all required parameters per docs
- [ ] Token exchange endpoint in both `server.js` and `api/[...path].js` sends correct `Content-Type: application/x-www-form-urlencoded` and correct body params
- [ ] Callback handler correctly validates state, retrieves verifier, handles errors
- [ ] No tokens stored in localStorage; in-memory + secure session only

### WebSocket & Subscriptions
- [ ] All WebSocket requests include valid `req_id` values
- [ ] All subscription streams (`proposal`, `ticks`, `balance`, `transaction`, `proposal_open_contract`) are properly forgotten on cleanup
- [ ] OTP-authenticated WebSocket URL is obtained correctly and used for all authenticated operations
- [ ] No duplicate subscriptions; pending proposal guard works correctly
- [ ] Reconnection loop does not cause memory leaks or infinite re-renders

### REST API
- [ ] All REST calls use correct endpoint paths, headers, and body formats per docs
- [ ] Response field names match actual API response shapes
- [ ] Errors are properly surfaced to the UI

### Components & UI Flows
- [ ] TradeForm sends correct `proposal` and `buy` payloads
- [ ] Chart data requests use correct WebSocket message formats
- [ ] Successful login triggers `AUTH_STATE_CHANGED` event and `initAuth()` runs
- [ ] Account switching closes old authenticated WS and opens new one with correct accountId

### Overall
- [ ] Project builds without errors (`npm run build` succeeds or errors are documented)
- [ ] A final report is produced listing: (a) every issue found, (b) the fix applied, (c) the Deriv doc page that was the authoritative source

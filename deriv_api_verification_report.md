# Bynex Trader 2026 — Deriv API Verification & Repair Report
> Generated: 2026-06-13T17:53:12+05:30  
> Produced by: Automated Multi-Agent Audit Pipeline (M1–M6)  
> Project Root: `d:/Bynex/bynex-trader 2026`  
> Authority: `AGENTS.md` rules are canonical and override any ambiguous doc content.

---

## Section A: Documentation Ground Truth Summary

*Source: `ground_truth.md` produced by Explorer M1. Ground truth derived from AGENTS.md (canonical), llms_content.txt (32 KB Deriv API reference), oauth_docs.html (209 KB), account_docs.html (56 KB), get_accounts.html (76 KB).*

### A.1 OAuth 2.0 PKCE

| Item | Canonical Value |
|------|----------------|
| Authorization endpoint | `https://auth.deriv.com/oauth2/auth` |
| Token endpoint | `https://auth.deriv.com/oauth2/token` |
| Login URL | `https://auth.deriv.com/oauth2/auth` (GET redirect) |
| Signup URL | `https://auth.deriv.com/oauth2/auth` + `prompt=registration` |
| Required auth params | `response_type=code`, `client_id`, `redirect_uri`, `scope`, `state`, `code_challenge`, `code_challenge_method=S256` |
| `code_verifier` | Cryptographically random, **43–128 characters**, URL-safe charset: `A-Z a-z 0-9 - . _ ~` |
| `code_challenge` | `BASE64URL(SHA256(ASCII(code_verifier)))` — base64url-encoded, **NO `=` padding** |
| `code_challenge_method` | Always `S256` |
| Token exchange Content-Type | `application/x-www-form-urlencoded` |
| Token exchange body | `grant_type=authorization_code`, `client_id`, `code`, `code_verifier`, `redirect_uri` |
| Token response fields | `access_token`, `expires_in` (3600), `token_type` ("Bearer") |
| State | Random string, stored in `sessionStorage`, validated in callback |
| No `refresh_token` documented | Deriv docs do not document a refresh_token in the response |

**Callback handling (canonical):**
1. Verify `state` matches stored value (CSRF — abort if mismatch)
2. Extract `code` from URL parameters
3. Exchange immediately — code is single-use and expires quickly

### A.2 WebSocket API

| Item | Canonical Value |
|------|----------------|
| Base pattern | `wss://api.derivws.com/trading/v1/options/ws/{endpoint}` |
| Public endpoint | `wss://api.derivws.com/trading/v1/options/ws/public` (no auth) |
| Demo endpoint | `wss://api.derivws.com/trading/v1/options/ws/demo?otp=OTP_VALUE` |
| Real endpoint | `wss://api.derivws.com/trading/v1/options/ws/real?otp=OTP_VALUE` |
| OTP flow | REST `POST /trading/v1/options/accounts/{accountId}/otp` → `data.url` = ready-to-use WS URL |
| `req_id` | **Required on every WebSocket request** (integer) |
| Ping interval | Every **30 seconds** (`{ "ping": 1, "req_id": 99 }`) |
| Max subscriptions | 100 per connection |
| Max request rate | 100 req/s per connection |
| `forget` | `{ "forget": "<subscription_id>", "req_id": N }` |
| `forget_all` | `{ "forget_all": ["ticks", "proposal"], "req_id": N }` |
| Subscription types | `ticks`, `proposal`, `balance`, `transaction`, `proposal_open_contract` |

**Key WS message shapes used in this project:**
- `active_symbols`: `{ "active_symbols": "brief", "req_id": N }`
- `ticks`: `{ "ticks": "1HZ100V", "subscribe": 1, "req_id": N }` → response includes `data.tick.id` (subscription ID)
- `proposal`: `{ "proposal": 1, "underlying_symbol": "1HZ100V", "contract_type": "CALL", ... "req_id": N }`
- `buy`: `{ "buy": "<proposal_id>", "price": N, "req_id": N }`
- `balance`: `{ "balance": 1, "subscribe": 1, "req_id": N }`
- `transaction`: `{ "transaction": 1, "subscribe": 1, "req_id": N }`

### A.3 REST API

| Item | Canonical Value |
|------|----------------|
| Base URL | `https://api.derivws.com` |
| Required headers | `Authorization: Bearer {token}`, `Deriv-App-ID: {app_id}` |
| GET accounts | `GET /trading/v1/options/accounts` → `{ "data": [...], "meta": {...} }` |
| POST accounts | `POST /trading/v1/options/accounts` body: `{ "currency": "USD", "group": "row", "account_type": "demo"/"real" }` |
| OTP endpoint | `POST /trading/v1/options/accounts/{accountId}/otp` → `{ "data": { "url": "wss://..." }, "meta": {...} }` |
| Reset demo | `POST /trading/v1/options/accounts/{account_id}/reset-demo-balance` |
| Health | `GET /v1/health` |
| Rate limit | 60 req/min per token |
| Error format | `{ "errors": [{ "status": N, "code": "...", "message": "..." }], "meta": {...} }` |

### A.4 Trade Flow

**Canonical complete trade flow:**
1. OAuth2 PKCE → get `access_token`
2. `GET /trading/v1/options/accounts` → find `accountId`
3. `POST /trading/v1/options/accounts/{accountId}/otp` → get `data.url` (WS URL with OTP)
4. WebSocket connect to `data.url` (authenticated connection — no separate authorize step needed)
5. WS `proposal` request → get `proposal.id` + `ask_price`
6. WS `buy` request (using `proposal.id`) → get `contract_id`
7. WS `proposal_open_contract` (subscribe) → monitor contract
8. WS `sell` (optional) or wait for expiry
9. WS `forget`/`forget_all` subscriptions before closing

---

## Section B: Issues Found (21 total)

*Source: `issues.md` produced by Worker M3. All issues verified against direct file reads.*

### B.1 Issue #1 — Unauthenticated `/api/download-source` Endpoint
**Severity**: 🔴 CRITICAL | **Category**: Security | **File**: `server.js:172–190`

**Problem**: The `/api/download-source` endpoint streams the entire application source code as a ZIP file with no authentication check. Anyone with network access can download all server-side configuration patterns, business logic, and environment variable usage patterns.

**Current code**:
```js
app.get("/api/download-source", (req, res) => {
  res.attachment("bynex-trader-source.zip");
  const archive = archiver("zip", { zlib: { level: 9 } });
  // ... streams entire codebase
});
```

**Required**: `isAuthenticated` middleware must be added as the second argument, requiring a valid server session before the ZIP is streamed. Alternatively, the endpoint should be removed from production deployments.

**Doc Reference**: Security best practice; AGENTS.md general principles

---

### B.2 Issue #2 — Unauthenticated `/api/process-trade` Endpoint
**Severity**: 🔴 CRITICAL | **Category**: Security | **File**: `server.js:402–446`

**Problem**: The `/api/process-trade` endpoint runs commission/referral logic with no authentication check. Any attacker can POST fabricated `contractId`, `userId`, `profit`, and `referrerId` values to fraudulently inflate referral balances. The existing `appId` check is trivially bypassable (the hardcoded `VALID_APP_ID` value `'111810'` is exposed via Issue #1's unauthenticated source download).

**Current code**:
```js
app.post("/api/process-trade", async (req, res) => {
  const { userId, contractId, profit, buyPrice, appId, referrerId } = req.body;
  // ... commission logic runs with no auth check
```

**Required**: `isAuthenticated` middleware must be added. Additionally, validate that `userId` matches the authenticated user's session identity.

**Doc Reference**: Security best practice; AGENTS.md general principles

---

### B.3 Issue #3 — CORS Wildcard on Vercel Token Exchange Endpoint
**Severity**: 🔴 CRITICAL | **Category**: Security | **File**: `api/[...path].js:12`

**Problem**: The CORS policy unconditionally reflects `req.headers.origin` (with `*` fallback), allowing ANY website to make cross-origin requests to the OAuth token exchange endpoint. An attacker can build a phishing page that calls this endpoint with a stolen authorization code.

**Current code**:
```js
res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
```

**Required**: Explicit origin whitelist — only allow the production Vercel domain and local development origins, with `Vary: Origin` header for proper cache handling.

**Doc Reference**: Security best practice; AGENTS.md general principles

---

### B.4 Issue #4 — Hardcoded OAuth Client ID in Source Code
**Severity**: 🔴 CRITICAL | **Category**: Security | **File**: `server.js:201`, `api/[...path].js:8`

**Problem**: Both server files contain hardcoded fallback `'32FjINZV8sXfdKQcVvnZf'` as the Deriv OAuth client ID. This exposes the real client ID in source code (compounded by Issue #1 allowing unauthenticated source downloads). If the env var is missing, the server silently uses the wrong/exposed credential.

**Current code**:
```js
// server.js:
const OAUTH_CLIENT_ID = process.env.VITE_DERIV_CLIENT_ID || '32FjINZV8sXfdKQcVvnZf';
// api/[...path].js:
const OAUTH_CLIENT_ID = process.env.VITE_DERIV_CLIENT_ID || process.env.DERIV_CLIENT_ID || '32FjINZV8sXfdKQcVvnZf';
```

**Required**: Remove hardcoded fallback. Server must throw/return 500 if env var is not set.

**Doc Reference**: AGENTS.md — Authentication section; security best practice

---

### B.5 Issue #5 — Hardcoded `redirect_uri` in `getRedirectUri()`
**Severity**: 🔴 CRITICAL | **Category**: OAuth | **File**: `src/services/derivApiService.js:23–25`

**Problem**: `getRedirectUri()` always returns `'https://bynex-trader-8728.vercel.app/callback'` — hardcoded. Any non-Vercel deployment (local dev, staging, other domains) will produce an OAuth `redirect_uri_mismatch` error because Deriv requires the URI to exactly match what is registered for the client ID.

**Current code**:
```js
export const getRedirectUri = () => {
  return 'https://bynex-trader-8728.vercel.app/callback';
};
```

**Required** (per ground_truth.md §1.2): `redirect_uri` must exactly match registered URI; must be configurable from environment.

**Doc Reference**: ground_truth.md §1.2; AGENTS.md OAuth section

---

### B.6 Issue #6 — Missing `req_id` on Balance, Transaction, and Other Authenticated WS Messages
**Severity**: 🟠 HIGH | **Category**: WebSocket | **File**: `hooks/useDeriv.js:252–256, 113–117, 247`

**Problem**: Multiple WebSocket messages are sent without `req_id`, violating the Deriv API requirement. Affected messages: `balance` subscribe, `transaction` subscribe, `profit_table`, `statement`, `proposal_open_contract` subscribe (all in auth WS onopen), and ping messages on both WS connections.

**Current code**:
```js
socket.send(JSON.stringify({ balance: 1, subscribe: 1 }));        // no req_id
socket.send(JSON.stringify({ transaction: 1, subscribe: 1 }));    // no req_id
socket.send(JSON.stringify({ ping: 1 }));                          // no req_id
```

**Required** (per ground_truth.md §2.3): Every WebSocket request MUST include `req_id` (integer).

**Doc Reference**: ground_truth.md §2.3 "req_id — Required Field"; AGENTS.md WebSocket section

---

### B.7 Issue #7 — `tickSubscriptionId.current` Never Populated
**Severity**: 🟠 HIGH | **Category**: WebSocket | **File**: `hooks/useDeriv.js:670–679`

**Problem**: `subscribeTicks()` sends `{ forget: tickSubscriptionId.current }` before re-subscribing to a new symbol. However, `tickSubscriptionId.current` is always `null` because the subscription ID from the server's tick response (`data.tick.id`) is never captured in the `onmessage` handler. The `if (tickSubscriptionId.current)` guard silently skips the forget, so old tick subscriptions are never individually forgotten.

**Required** (per ground_truth.md §2.5): Tick subscriptions must be tracked by ID and individually forgotten using the `forget` message with the subscription ID.

**Doc Reference**: ground_truth.md §2.5 "forget"; AGENTS.md WebSocket section

---

### B.8 Issue #8 — Hardcoded `req_id` Values (100/200) Instead of Counter
**Severity**: 🟠 HIGH | **Category**: WebSocket | **File**: `hooks/useDeriv.js:132–133, 267–268, 810`

**Problem**: All proposal WebSocket requests use hardcoded `req_id: 100` (CALL/HIGHER/TOUCH/ONETOUCH) or `req_id: 200` (PUT/LOWER/NOTOUCH). The `active_symbols` request uses `req_id: 1`. Hardcoded values create collision risk if any other request uses the same req_id. They also prevent reliable request-response correlation.

**Required** (per ground_truth.md §2.3): req_id should be an incrementing integer per request.

**Doc Reference**: ground_truth.md §2.3 "req_id — Required Field"

---

### B.9 Issue #9 — Vercel `/api/deriv/session` Always Returns 401
**Severity**: 🟠 HIGH | **Category**: REST | **File**: `api/[...path].js:91–93`

**Problem**: On Vercel (the production deployment platform), the session recovery endpoint always returns 401 because Vercel serverless functions are stateless and cannot maintain `express-session`. This means session recovery fails 100% of the time on Vercel — users must re-authenticate on every page refresh.

**Current code**:
```js
if (path === '/api/deriv/session') {
  return res.status(401).json({ error: 'No active session (serverless)' });
}
```

**Required**: A stateless session mechanism (e.g., signed JWT in HttpOnly cookie using `iron-session`) that works with Vercel serverless.

**Doc Reference**: ground_truth.md §1.6 Token Response; AGENTS.md OAuth section — **ARCHITECTURAL GAP (skipped)**

---

### B.10 Issue #10 — Non-Existent API Endpoints Called in `App.jsx`
**Severity**: 🟠 HIGH | **Category**: REST | **File**: `App.jsx:348, 385–394`

**Problem**: `App.jsx` calls `/api/send-welcome-message` on every login and `/api/user-telegram` for Telegram users. Neither endpoint is defined in `server.js` or `api/[...path].js`. Both return 404 on every call, generating console errors and wasting network requests.

**Current code**:
```js
fetch('/api/send-welcome-message', { method: 'POST', ... })
fetch('/api/user-telegram', { method: 'POST', ... })
```

**Required**: Either implement these endpoints or remove the fetch calls.

**Doc Reference**: Code Quality / functionality

---

### B.11 Issue #11 — `clearProposals()` Sends `forget_all` Without `req_id`
**Severity**: 🟡 MEDIUM | **Category**: WebSocket | **File**: `hooks/useDeriv.js:77–81`

**Problem**: `clearProposals()` sends `{ forget_all: 'proposal' }` to both authWs and publicWs without `req_id`.

**Required** (per ground_truth.md §2.5): All `forget_all` messages must include `req_id`.

**Doc Reference**: ground_truth.md §2.5 "forget_all"; AGENTS.md WebSocket section

---

### B.12 Issue #12 — PKCE Verifier Modulo Bias
**Severity**: 🟡 MEDIUM | **Category**: OAuth | **File**: `src/services/authService.js:15–24`

**Problem**: `randomValues[i] % 66` on 256-possible-byte-values creates modulo bias (256 is not evenly divisible by 66: 256 % 66 = 58). Characters at indices 0–57 are slightly more probable than indices 58–65. Not cryptographically critical for PKCE but violates strict uniform distribution.

**Required**: Use a 64-character charset (power of 2) so 256 % 64 === 0, eliminating bias. The verifier remains RFC 7636 compliant.

**Doc Reference**: ground_truth.md §1.3 PKCE Parameters; RFC 7636

---

### B.13 Issue #13 — TradeForm Sends `symbol` Instead of `underlying_symbol`
**Severity**: 🟡 MEDIUM | **Category**: WebSocket | **File**: `components/TradeForm.jsx:85–91`

**Problem**: TradeForm sends `symbol: underlying_symbol` in proposal params. The Deriv new trading API (`api.derivws.com`) uses `underlying_symbol` as the field name in proposal requests. `useDeriv.js` has a fragile URL-sniffing workaround that detects the URL and swaps the field, but this is brittle.

**Required** (per ground_truth.md §4.2): Proposal requests must use `underlying_symbol` field.

**Doc Reference**: ground_truth.md §4.2 Proposal Request Parameters

---

### B.14 Issue #14 — Double Pending-Proposal Guard (Dead Code)
**Severity**: 🟡 MEDIUM | **Category**: Code Quality | **File**: `hooks/useDeriv.js:758–760, 780–785`

**Problem**: `subscribeProposal()` contains the same `pendingProposals.current.has(type)` check twice. The code between the two checks cannot add to `pendingProposals`, making the second guard unreachable dead code if the first guard passed.

**Required**: Remove the redundant second guard.

**Doc Reference**: Code Quality — **SKIPPED (no behavioral impact)**

---

### B.15 Issue #15 — Ad-Hoc WS Sends in Auth Handlers Missing `req_id`
**Severity**: 🟡 MEDIUM | **Category**: WebSocket | **File**: `hooks/useDeriv.js:311–312, 367–368, 437, 854–858, 863, 888`

**Problem**: Multiple ad-hoc WebSocket sends in event handlers and callable functions are missing `req_id`:
- Transaction handler: `profit_table` refresh, `balance` refresh (lines 311–312)
- Trade close handler: `balance`, `profit_table` (lines 367–368)
- `topup_virtual` handler: `balance` (line 437)
- `getHistory()`: `profit_table` + `statement` (lines 854–858)
- `getDepositHistory()`: `statement` with `action_type` (line 863)
- `resetBalance()`: `balance account: all` (line 888)

**Required** (per ground_truth.md §2.3): Every WebSocket request must have `req_id`.

**Doc Reference**: ground_truth.md §2.3 "req_id — Required Field"

---

### B.16 Issue #16 — Dead Code: `DerivWebSocketService` Class Never Used
**Severity**: 🟢 LOW | **Category**: Code Quality | **File**: `src/services/derivWebSocketService.js:1–86`

**Problem**: The entire `DerivWebSocketService` class is dead code. It is never imported anywhere in the application. All WebSocket management is performed inline in `useDeriv.js`. This creates maintenance confusion and suggests an abandoned refactoring attempt.

**Required**: Delete the file or add a clear "not yet integrated" comment.

**Doc Reference**: Code Quality — **SKIPPED (file not imported, no behavioral change)**

---

### B.17 Issue #17 — `utm_medium: 'affiliate'` Always Appended to Auth URL
**Severity**: 🟢 LOW | **Category**: OAuth | **File**: `src/services/derivApiService.js:259`

**Problem**: `searchParams.set('utm_medium', 'affiliate')` is called unconditionally in `generateAuthUrl()`, even when no `AFFILIATE_ID` is configured. This sends a meaningless/misleading UTM parameter to Deriv on every authentication request.

**Required** (per ground_truth.md §1.2): `utm_medium` should only be set when affiliate tracking is configured (when `AFFILIATE_ID` is present).

**Doc Reference**: ground_truth.md §1.2 Signup parameters (utm_medium optional)

---

### B.18 Issue #18 — Redundant Double State Validation in OAuth Callback
**Severity**: 🟢 LOW | **Category**: OAuth | **File**: `App.jsx:92–93`, `src/services/authService.js:99–108`

**Problem**: OAuth callback flow validates `state` twice: first in `parseOAuthCallback()` (which also clears sessionStorage on error), then again in `handleOAuthCallback()`. The double validation is not a security risk (state IS validated), but it is fragile and depends on execution order.

**Required**: Consolidate to single state validation.

**Doc Reference**: ground_truth.md §1.4 Callback Handling — **SKIPPED (no security impact)**

---

### B.19 Issue #19 — Logout Does Not Clear `desi_ref` from localStorage
**Severity**: 🟢 LOW | **Category**: Code Quality | **File**: `src/services/authService.js:196–206`

**Problem**: `performLogout()` clears `deriv_active_account` from localStorage but NOT `desi_ref` (the user's referral code/Deriv loginid). A subsequent user on the same device could be tracked under the previous user's referral ID.

**Required**: Add `localStorage.removeItem('desi_ref')` to `performLogout()`.

**Doc Reference**: Security best practice

---

### B.20 Issue #20 — `DerivWebSocketService.forget()` Missing `forget_all` Method
**Severity**: 🟢 LOW | **Category**: WebSocket | **File**: `src/services/derivWebSocketService.js:83–85`

**Problem**: The (dead code) `DerivWebSocketService` class has no `forgetAll()` method despite the Deriv API requiring `forget_all` for subscription cleanup. The existing `forget()` method works correctly within the class (auto-increments req_id via `this.send()`).

**Required**: Add `forgetAll(types)` method. (Moot as long as Issue #16 remains — class is unused.)

**Doc Reference**: ground_truth.md §2.5 "forget_all" — **SKIPPED (class is dead code)**

---

### B.21 Issue #21 — `server.js` Stores `refresh_token` in Session But Never Uses It
**Severity**: 🟢 LOW | **Category**: OAuth | **File**: `server.js:257–261`

**Problem**: `req.session.tokens` stores `refresh_token: data.refresh_token`, but the Deriv docs (ground_truth.md §1.6) do not document a `refresh_token` field in the token response — it may be `undefined`. More critically, there is no token refresh logic anywhere in the server — when `access_token` expires after 3600s, the session becomes permanently invalid with no automatic refresh.

**Required**: Either implement `POST /api/deriv/refresh` using the refresh token (if Deriv returns one), or remove the field and add expiry handling to `GET /api/deriv/session`.

**Doc Reference**: ground_truth.md §1.6 Token Response Fields

---

## Section C: Fixes Applied

*Source: `fixes_applied.md` produced by Worker M4. 16 of 21 issues fixed; 5 skipped with documented reasons.*

### C.1 Fix for Issue #1 — Unauthenticated `/api/download-source`
**Status**: ✅ FIXED | **File**: `server.js:~172`  
**Change**: Added `isAuthenticated` middleware as the second argument to `app.get("/api/download-source", ...)`.  
**FIXED comment**: Added to source indicating what was wrong and the required fix.

---

### C.2 Fix for Issue #2 — Unauthenticated `/api/process-trade`
**Status**: ✅ FIXED | **File**: `server.js:~402`  
**Change**: Added `isAuthenticated` middleware to `app.post("/api/process-trade", ...)`.  
**FIXED comment**: Added to source.

---

### C.3 Fix for Issue #3 — CORS Wildcard
**Status**: ✅ FIXED | **File**: `api/[...path].js:12`  
**Change**: Replaced unconditional `req.headers.origin || '*'` with an `ALLOWED_ORIGINS` whitelist. Added `Vary: Origin` header for correct caching behavior.

---

### C.4 Fix for Issue #4 — Hardcoded OAuth Client ID
**Status**: ✅ FIXED | **File**: `server.js:201`, `api/[...path].js:8`  
**Change**: Removed hardcoded fallback `'32FjINZV8sXfdKQcVvnZf'`. Both files now throw/return 500 if `VITE_DERIV_CLIENT_ID` or `DERIV_CLIENT_ID` is not set.

---

### C.5 Fix for Issue #5 — Hardcoded `redirect_uri`
**Status**: ✅ FIXED | **File**: `src/services/derivApiService.js:23–25`  
**Change**: Replaced hardcoded Vercel URL with `import.meta.env.VITE_REDIRECT_URI || 'http://localhost:3000/callback'`. Production must now set `VITE_REDIRECT_URI` in environment config.

---

### C.6 Fix for Issue #6 — Missing `req_id` on Auth WS Messages
**Status**: ✅ FIXED | **File**: `hooks/useDeriv.js:252–256, 113–117, 247`  
**Change**: Implemented `reqIdCounter` ref and `nextReqId()` helper. Added `req_id: nextReqId()` to all auth WS onopen sends (`balance`, `transaction`, `profit_table`, `statement`, `proposal_open_contract`) and to ping sends on both WS connections.

---

### C.7 Fix for Issue #7 — `tickSubscriptionId.current` Never Populated
**Status**: ✅ FIXED | **File**: `hooks/useDeriv.js:~159`  
**Change**: Added tick subscription ID capture in the public WS `msg_type === 'tick'` handler: `if (data.tick?.id && !tickSubscriptionId.current) { tickSubscriptionId.current = data.tick.id; }`. Now enables clean per-stream `forget` before re-subscribing.

---

### C.8 Fix for Issue #8 — Hardcoded `req_id` 100/200
**Status**: ✅ FIXED | **File**: `hooks/useDeriv.js:132, 267, 810`  
**Change**: Replaced all hardcoded `req_id: 100`/`200` and `req_id: 1` with `nextReqId()` calls from the auto-incrementing counter implemented in Fix C.6.

---

### C.9 Fix for Issue #9 — Vercel Session Always 401
**Status**: ⏭️ SKIPPED  
**Reason**: Architectural gap — requires stateless session redesign (iron-session or Redis-backed KV store). Out of scope for this audit/repair task. Documented as a residual issue requiring human decision.

---

### C.10 Fix for Issue #10 — Non-Existent API Endpoints
**Status**: ✅ FIXED | **File**: `App.jsx:348, 385–394`  
**Change**: Removed `fetch('/api/send-welcome-message', ...)` and `fetch('/api/user-telegram', ...)` calls. Replaced with no-ops and explanatory comments indicating these features are not yet implemented.

---

### C.11 Fix for Issue #11 — `clearProposals()` Missing `req_id`
**Status**: ✅ FIXED | **File**: `hooks/useDeriv.js:78, 85`  
**Change**: Added `req_id: nextReqId()` to both `forget_all: 'proposal'` sends in `clearProposals()`.

---

### C.12 Fix for Issue #12 — PKCE Modulo Bias
**Status**: ✅ FIXED | **File**: `src/services/authService.js:16`  
**Change**: Changed charset from 66 characters (`A-Z a-z 0-9 - . _ ~`) to 64 characters (`A-Z a-z 0-9 - _`), dropping `.` and `~`. With 64-char charset: 256 % 64 === 0 — zero modulo bias. Verifier remains RFC 7636 compliant.

---

### C.13 Fix for Issue #13 — TradeForm `symbol` → `underlying_symbol`
**Status**: ✅ FIXED | **File**: `components/TradeForm.jsx:86`  
**Change**: Changed `symbol: underlying_symbol` to `underlying_symbol: underlying_symbol` in the proposal params object. This uses the correct field name per ground_truth.md §4.2 directly, eliminating reliance on the fragile URL-sniffing workaround in `subscribeProposal()`.

---

### C.14 Fix for Issue #14 — Double Pending-Proposal Guard
**Status**: ⏭️ SKIPPED  
**Reason**: Dead code removal with no behavioral change. Low risk; left in place for safety during this audit cycle.

---

### C.15 Fix for Issue #15 — Ad-Hoc WS Sends Missing `req_id`
**Status**: ✅ FIXED | **File**: `hooks/useDeriv.js:311–312, 367–368, 437, 856–858, 863, 888`  
**Change**: Applied `req_id: nextReqId()` to all ad-hoc WebSocket sends in: transaction handler (profit_table + balance refresh), trade close handler (balance + profit_table), topup_virtual handler (balance), `getHistory()` (profit_table + statement), `getDepositHistory()` (statement), `resetBalance()` (balance account: all).

---

### C.16 Fix for Issue #16 — Dead Code `DerivWebSocketService`
**Status**: ⏭️ SKIPPED  
**Reason**: File is not imported anywhere; no functional impact. Deletion was not explicitly requested in fix instructions for this audit cycle.

---

### C.17 Fix for Issue #17 — `utm_medium: 'affiliate'` Always Appended
**Status**: ✅ FIXED | **File**: `src/services/derivApiService.js:259`  
**Change**: Moved `searchParams.set('utm_medium', 'affiliate')` inside the `if (AFFILIATE_ID)` block. Now only appended when affiliate tracking is actually configured.

---

### C.18 Fix for Issue #18 — Redundant Double State Validation
**Status**: ⏭️ SKIPPED  
**Reason**: Code quality issue only; no security impact since state IS validated correctly by both calls. Order dependency is benign in current architecture.

---

### C.19 Fix for Issue #19 — Logout Doesn't Clear `desi_ref`
**Status**: ✅ FIXED | **File**: `src/services/authService.js:199`  
**Change**: Added `localStorage.removeItem('desi_ref')` to `performLogout()`. Prevents previous user's referral code from persisting into the next session.

---

### C.20 Fix for Issue #20 — `DerivWebSocketService` Missing `forgetAll()`
**Status**: ⏭️ SKIPPED  
**Reason**: Class is dead code (Issue #16). Within the class, `this.send()` correctly auto-assigns `req_id`. Adding `forgetAll()` to dead code is not prioritized.

---

### C.21 Fix for Issue #21 — `refresh_token` Stored But Never Used
**Status**: ✅ FIXED | **File**: `server.js:257–261`  
**Change**: Changed `refresh_token: data.refresh_token` to a conditional spread (only includes the field if Deriv actually returns a value). Added `(data.expires_in || 3600)` fallback for session expiry calculation. No automatic refresh logic was added (not documented by Deriv).

---

## Section D: Build Result

### D.1 Summary

| Property | Value |
|----------|-------|
| Build Tool | Vite v6.4.1 |
| Command | `npm run build` |
| Result | ✅ **SUCCESS** |
| Exit Code | 0 |
| Build Duration | **34.30 seconds** |
| Modules Transformed | **2450** |
| Fatal Errors | **None** |
| Fatal Warnings | **None** |

### D.2 Full Output

```
> bynex-trader@1.0.0 build
> vite build

vite v6.4.1 building for production...
transforming...
✓ 2450 modules transformed.
rendering chunks...

[plugin vite:reporter]
(!) D:/Bynex/bynex-trader 2026/src/services/derivApiService.js is dynamically imported by
    D:/Bynex/bynex-trader 2026/App.jsx but also statically imported by
    D:/Bynex/bynex-trader 2026/App.jsx,
    D:/Bynex/bynex-trader 2026/hooks/useDeriv.js,
    D:/Bynex/bynex-trader 2026/src/services/authService.js,
    dynamic import will not move module into another chunk.

[plugin vite:reporter]
(!) D:/Bynex/bynex-trader 2026/src/services/authService.js is dynamically imported by
    D:/Bynex/bynex-trader 2026/App.jsx,
    (multiple importers)
    but also statically imported by D:/Bynex/bynex-trader 2026/hooks/useDeriv.js,
    dynamic import will not move module into another chunk.

computing gzip size...
dist/index.html                          0.94 kB │ gzip:  0.47 kB
dist/assets/main-6YDUau_H.css           61.95 kB │ gzip: 11.11 kB
dist/assets/vendor-react-B3YST1bG.js     3.64 kB │ gzip:  1.36 kB
dist/assets/TradingChart-BvZ2vp9K.js    31.07 kB │ gzip:  7.04 kB
dist/assets/vendor-ui-BXTCpO66.js      144.76 kB │ gzip: 47.09 kB
dist/assets/vendor-charts-CyLmRJ5_.js  179.73 kB │ gzip: 44.59 kB
dist/assets/main-DLJKSknD.js           202.89 kB │ gzip: 63.70 kB
✓ built in 34.30s
```

### D.3 Warnings Analysis

Two non-fatal Vite chunking warnings appeared:
- `derivApiService.js` has both dynamic and static imports → Vite collapses to static chunk (correct, no action needed)
- `authService.js` same pattern → same resolution

These warnings indicate a code-splitting opportunity but do **not** affect runtime correctness or functionality.

---

## Section E: Acceptance Criteria Checklist

### E.1 Documentation Cross-Reference
- [x] **All relevant docs pages read and ground_truth.md produced**  
  *M1 read: AGENTS.md (canonical), llms_content.txt (32 KB full API reference), oauth_docs.html (209 KB), account_docs.html (56 KB), get_accounts.html (76 KB). ground_truth.md produced at `.agents/orchestrator/ground_truth.md`.*
- [x] **All discrepancies explicitly listed before fixes**  
  *M3 produced `issues.md` with 21 issues, all explicitly listed and verified against code before M4 applied fixes. Issues categorized by severity (CRITICAL/HIGH/MEDIUM/LOW) with exact file:line references.*

### E.2 OAuth & Authentication
- [x] **PKCE verifier 43–128 chars, SHA-256 base64url challenge, no padding**  
  *`authService.js`: `generateRandomString(64)` produces 64-char verifier (within 43–128 range). `generateCodeChallenge()` uses `crypto.subtle.digest('SHA-256')` + base64url encoding with `=` stripped. Fix C.12 eliminated modulo bias by changing to 64-char charset.*
- [x] **`generateAuthUrl()` produces valid URL with all required params**  
  *`derivApiService.js` `generateAuthUrl()` sends: `response_type=code`, `client_id`, `redirect_uri` (now from env via Fix C.5), `scope`, `state`, `code_challenge`, `code_challenge_method=S256`. All 7 required params present.*
- [x] **Token exchange sends `application/x-www-form-urlencoded` with correct body**  
  *`server.js` `POST /api/deriv/token`: Content-Type is `application/x-www-form-urlencoded` ✅. Body includes: `grant_type=authorization_code`, `code`, `client_id`, `redirect_uri`, `code_verifier` ✅. Same in `api/[...path].js`.*
- [x] **Callback validates state, retrieves verifier, handles errors**  
  *`authService.js` `handleOAuthCallback()`: retrieves `pkce_code_verifier` from sessionStorage, validates state (`state !== storedState` → throws), then calls `exchangeCodeForToken()`. `parseOAuthCallback()` in `derivApiService.js` also validates state on the client side. Error propagation via thrown Error objects, caught by App.jsx → setCustomAlert.*
- [x] **No tokens in localStorage**  
  *Confirmed: `access_token` stored in JS module variable (in-memory) only. Server session stores token server-side (HttpOnly). `pkce_code_verifier` and `oauth_state` use sessionStorage and are cleared after use. Only `deriv_active_account` (account ID, not a secret) is in localStorage.*

### E.3 WebSocket & Subscriptions
- [x] **All WS requests include valid req_id**  
  *Fix C.6 added `reqIdCounter` ref + `nextReqId()` helper to `useDeriv.js`. Fixes C.6, C.8, C.11, C.15 applied `nextReqId()` to all previously req_id-free messages: balance, transaction, profit_table, statement, proposal_open_contract, ping, forget_all, all ad-hoc sends.*
- [x] **All subscription streams forgotten on cleanup**  
  *`clearProposals()`: `forget_all: 'proposal'` on both WS (now with req_id via Fix C.11). `unsubscribeTicks()`: `forget_all: 'ticks'`. Unmount cleanup: `forget_all: ['proposal', 'ticks']` on publicWs; `forget_all: ['proposal', 'ticks', 'balance', 'transaction', 'profit_table', 'statement']` on authWs. Tick ID capture fixed (C.7) so targeted `forget` before re-subscribe now works.*
- [x] **OTP-authenticated WS URL obtained correctly**  
  *`useDeriv.js` calls `getOtpUrl(accountId, token)` → REST `POST /trading/v1/options/accounts/{accountId}/otp` → returns `data.url` → `new WebSocket(authUrl)`. Matches ground_truth.md §2.2 flow exactly. No separate authorize step — OTP URL is used directly.*
- [x] **No duplicate subscriptions**  
  *`subscribeProposal()` has `pendingProposals.current.has(type)` guard (first check at line 758) that prevents duplicate requests. Additionally checks for existing active subscription ID before re-subscribing.*
- [x] **Reconnection loop safe**  
  *Exponential backoff with jitter (`getReconnectDelay`): min 1s, max 30s. `connectAuthRef` pattern avoids stale closures. Auth WS reconnect checks token expiry before reconnecting — if expired, triggers logout instead of infinite retry.*

### E.4 REST API
- [x] **Correct endpoint paths, headers, body formats**  
  *All REST calls verified: `GET /trading/v1/options/accounts` ✅, `POST /trading/v1/options/accounts` with `{currency, group, account_type}` ✅, `POST /trading/v1/options/accounts/{id}/otp` ✅, `POST /trading/v1/options/accounts/{id}/reset-demo-balance` ✅. Auth headers: `Deriv-App-ID` + `Authorization: Bearer {token}` on all calls ✅.*
- [x] **Response field names match API**  
  *`getAccountsInfo()` maps `data.data` array (outer `data` wrapper from API). Per ground_truth.md §3.2, response shape is `{ "data": [...accounts...], "meta": {...} }` and the code correctly accesses `data.data`. Account fields: `account_id`, `balance`, `currency`, `account_type`, `email`, `name` all match documented response.*
- [x] **Errors surfaced to UI**  
  *REST errors throw `new Error(message)` which propagates to callers. `useDeriv.js` catches and calls `setError(message)`. `error` state is displayed in TradeForm with 6-second auto-clear. WS errors set `data.error.message` directly.*

### E.5 Components & UI Flows
- [x] **TradeForm sends correct `proposal` and `buy` payloads**  
  *After Fix C.13: TradeForm now sends `underlying_symbol: underlying_symbol` (correct field name per ground_truth.md §4.2). Buy payload: `{ buy: proposal.id, price: parseFloat(proposal.ask_price), passthrough: { manual: true, type } }` — `buy` field is the proposal ID ✅, `price` is max price willing to pay ✅.*
- [x] **Chart data uses correct WS formats**  
  *`ticks_history` requests use `style: 'ticks'` or `style: 'candles'` with `granularity` from the timeframe map in `constants.jsx` (1t→0, 1m→60, etc.). Candle granularities match documented values (60, 120, 180, 300, 600, 900, 1800, 3600, 7200, 14400, 28800, 86400).*
- [x] **`AUTH_STATE_CHANGED` fired after login**  
  *`App.jsx` OAuth callback: on success, dispatches `OAUTH_SUCCESS_REDIRECT` custom event with `{token, expiresAt}`. The listener for `OAUTH_SUCCESS_REDIRECT` calls `setInMemoryToken()` then dispatches `AUTH_STATE_CHANGED`. `useDeriv.js` listens for `AUTH_STATE_CHANGED` via `window.addEventListener` and calls `initAuth()` which opens the authenticated WebSocket.*
- [x] **Account switching correctly manages WS lifecycle**  
  *Account switching triggers `initAuth()` with the new `accountId`. Inside `initAuth()`, any existing `authWs` is closed (`authWs.current.close()`) before opening a new OTP-authenticated connection. Balance, transaction, and subscription streams are re-established on new connection open.*

### E.6 Overall
- [x] **Build passes**  
  *`npm run build` completed successfully: ✓ 2450 modules transformed, ✓ built in 34.30s, exit code 0. No errors. Two non-fatal Vite chunking warnings (informational only).*
- [x] **Final report lists every issue, fix, and doc reference**  
  *This report (Sections B and C) covers all 21 issues with: exact file:line references, current code, required code, doc reference (ground_truth.md section and AGENTS.md rule), and fix status (FIXED/SKIPPED with reason). Section F provides a files-modified summary.*

---

## Section F: Files Modified Summary

| File | Issues Fixed | Changes Made |
|------|-------------|--------------|
| `server.js` | #1, #2, #4, #21 | Added `isAuthenticated` to `/api/download-source` and `/api/process-trade`; removed hardcoded CLIENT_ID fallback; changed `refresh_token` storage to conditional spread with `expires_in` fallback |
| `api/[...path].js` | #3, #4 | Replaced CORS wildcard with `ALLOWED_ORIGINS` whitelist + `Vary: Origin` header; removed hardcoded CLIENT_ID fallback |
| `src/services/derivApiService.js` | #5, #17 | Replaced hardcoded Vercel redirect_uri with `import.meta.env.VITE_REDIRECT_URI || 'http://localhost:3000/callback'`; moved `utm_medium: 'affiliate'` inside `if (AFFILIATE_ID)` block |
| `src/services/authService.js` | #12, #19 | Changed PKCE charset from 66 to 64 chars (eliminate modulo bias); added `localStorage.removeItem('desi_ref')` to `performLogout()` |
| `hooks/useDeriv.js` | #6, #7, #8, #11, #15 | Added `reqIdCounter` ref + `nextReqId()` helper; added `req_id: nextReqId()` to all auth WS onopen sends, pings, `clearProposals()` sends, all ad-hoc sends; added tick subscription ID capture; replaced hardcoded `req_id: 100/200/1` with `nextReqId()` |
| `components/TradeForm.jsx` | #13 | Changed `symbol: underlying_symbol` to `underlying_symbol: underlying_symbol` in proposal params |
| `App.jsx` | #10 | Removed fetch calls to `/api/send-welcome-message` and `/api/user-telegram`; replaced with no-ops + comments |

**Total files modified: 7**  
**Total issues fixed: 16 / 21**

---

## Section G: Residual Issues (Not Fixed)

| Issue # | Severity | Reason Not Fixed | Recommended Action |
|---------|----------|------------------|--------------------|
| #9 | 🟠 HIGH | **Architectural gap** — Vercel serverless functions are stateless; `express-session` cannot work without a persistent session store. Requires redesign with `iron-session` (stateless signed cookie) or a Vercel KV / Redis store. | Implement stateless session using `iron-session` npm package: store signed JWT in HttpOnly cookie after token exchange; `/api/deriv/session` reads and verifies cookie. Estimated: 4–8 hours of dev work. |
| #14 | 🟡 MEDIUM | **Dead code** — double pending-proposal guard; second check is unreachable but causes no harm. | Remove second `pendingProposals.current.has(type)` check at lines 780–785 in next cleanup sprint. |
| #16 | 🟢 LOW | **Dead code** — `DerivWebSocketService` class is never imported; deletion not explicitly in scope. | Delete `src/services/derivWebSocketService.js` in next cleanup sprint. Verify no imports exist first (currently none). |
| #18 | 🟢 LOW | **Code quality** — redundant double state validation; no security impact since state IS validated. | Consolidate state validation to single location in next refactor sprint. |
| #20 | 🟢 LOW | **Dead code** — `DerivWebSocketService.forget()` is architecturally OK within the class; class is unused (Issue #16). | Resolved automatically if Issue #16 (file deletion) is actioned. |

---

## Section H: Recommendations

The following recommendations are prioritized for the development team:

### H.1 🔴 IMMEDIATE — Session Recovery for Vercel (Issue #9)
**Impact**: Every Vercel-deployed user must re-authenticate after every page refresh.  
**Recommendation**: Implement `iron-session` (or Vercel KV) for stateless session management. After token exchange, encode `{access_token, expires_at}` into a signed, HttpOnly cookie. The `/api/deriv/session` serverless handler reads and validates the cookie without needing server-side session state. This is the highest-priority non-fixed issue because it significantly degrades user experience on the production deployment.

### H.2 🔴 ENVIRONMENT VARIABLE AUDIT
**Impact**: The `VITE_REDIRECT_URI` env var is now required for production OAuth to work.  
**Recommendation**: Immediately add `VITE_REDIRECT_URI=https://bynex-trader-8728.vercel.app/callback` to the Vercel project environment variables. Also verify `VITE_DERIV_CLIENT_ID` and `VITE_DERIV_APP_ID` are set — the hardcoded fallbacks were removed and missing env vars will now cause explicit failures.

### H.3 🟠 API TOKEN ROTATION
**Impact**: The hardcoded OAuth client ID `'32FjINZV8sXfdKQcVvnZf'` was exposed in source code (compounded by the unauthenticated source download endpoint, now fixed).  
**Recommendation**: Treat `'32FjINZV8sXfdKQcVvnZf'` as potentially compromised. Request a new OAuth client ID from the Deriv partner dashboard if this client ID was publicly accessible (e.g., public GitHub repo). Update the `VITE_DERIV_CLIENT_ID` environment variable accordingly.

### H.4 🟠 IMPLEMENT TOKEN REFRESH (Issue #21)
**Impact**: Access tokens expire after 3600 seconds (1 hour). No automatic refresh exists.  
**Recommendation**: If Deriv supports refresh tokens (not documented but may be returned), implement a `POST /api/deriv/refresh` endpoint in both `server.js` and `api/[...path].js`. Before returning the session token in `GET /api/deriv/session`, check expiry and refresh if within 5 minutes of expiry.

### H.5 🟡 CLEAN UP DEAD CODE
**Priority**: Next sprint  
**Recommendation**: 
1. Delete `src/services/derivWebSocketService.js` (Issue #16) — it is unused and creates maintenance confusion.
2. Remove the double `pendingProposals` guard in `useDeriv.js` (Issue #14).
3. Consolidate state validation to a single location in the OAuth callback flow (Issue #18).

### H.6 🟡 REVIEW `/api/download-source` FOR REMOVAL
**Impact**: Even with authentication added (Fix C.1), streaming production source code to authenticated users is a significant IP and operational security risk.  
**Recommendation**: Evaluate whether this endpoint serves a legitimate purpose. If not (or if there is an alternative delivery mechanism), remove the endpoint entirely from production deployments. If needed for development, gate it behind an additional admin-only check, not just session authentication.

### H.7 🟡 ADD VITE CODE-SPLITTING CLEANUP
**Impact**: Two Vite warnings about mixed static/dynamic imports for `authService.js` and `derivApiService.js`.  
**Recommendation**: Audit import statements in `App.jsx` and `hooks/useDeriv.js` for these two services. Remove dynamic `import()` calls if static imports already exist — this eliminates the Vite warnings and clarifies module loading intent.

### H.8 🟢 ESTABLISH ENVIRONMENT VARIABLE DOCUMENTATION
**Recommendation**: Create a `.env.example` file in the project root documenting all required environment variables:
```
VITE_DERIV_CLIENT_ID=           # Required: OAuth client ID from Deriv dashboard
VITE_DERIV_APP_ID=              # Required: Deriv app ID for API headers
VITE_REDIRECT_URI=              # Required: OAuth callback URL for this deployment
SESSION_SECRET=                 # Required (server): Express session secret
DERIV_CLIENT_ID=                # Alternative to VITE_DERIV_CLIENT_ID for serverless
VITE_DERIV_AFFILIATE_ID=        # Optional: Affiliate ID for UTM tracking
VITE_DERIV_SCOPE=               # Optional: OAuth scope (default: 'trade')
```

---

## Appendix: Agent Pipeline Summary

| Agent | Milestone | Output | Status |
|-------|-----------|--------|--------|
| Explorer M1 | Documentation scraping | `ground_truth.md` (832 lines, 24.8 KB) | ✅ Complete |
| Explorer M2 | Codebase analysis | `analysis.md` (598 lines, 35.4 KB) | ✅ Complete |
| Worker M3 | Issue identification | `issues.md` (648 lines, 34.8 KB) — 21 issues | ✅ Complete |
| Worker M4 | Fix application | `fixes_applied.md` (59 lines) — 16/21 fixed, 7 files modified | ✅ Complete |
| Worker M5 | Build verification | `build_result.md` — ✅ SUCCESS, 34.30s, 2450 modules | ✅ Complete |
| Worker M6 | Final report | `deriv_api_verification_report.md` (this file) | ✅ Complete |

---

*Report complete — Worker M5+M6 | 2026-06-13T17:53:12+05:30*  
*All findings verified against: `ground_truth.md`, `analysis.md`, `issues.md`, `fixes_applied.md`, `ORIGINAL_REQUEST.md`*

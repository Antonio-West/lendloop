# LendLoop

> Borrow what you need. Lend what you don't.

A neighborhood tool-lending board built with **Next.js (App Router)**, **TypeScript**, **Clerk**, **Convex**, and **n8n** workflow automation.

---

## Architecture

```mermaid
flowchart LR
  User["Browser (Next.js App Router)"] -->|"Clerk JWT"| Convex["Convex Backend (RBAC Queries & Mutations)"]
  User -->|"Read-only public query"| Public["Public Board (Name + Category only)"]
  Convex -->|"Signed POST + X-LendLoop-Signature (3x retry)"| WF1["n8n Workflow 1: Request Notification"]
  WF2["n8n Workflow 2: Daily 09:00 Schedule"] -->|"Signed GET /api/n8n/overdue-loans"| HTTP["Convex HTTP Router (http.ts)"]
  HTTP -->|"Minimal overdue payload"| WF2
  WF2 -->|"Signed POST /api/n8n/reminder-ack (idempotent)"| HTTP
  WF1 -.->|"On failure"| WF3["n8n Workflow 3: Error Trigger"]
  WF2 -.->|"On failure"| WF3
  WF3 -->|"Signed POST /api/n8n/workflow-error"| HTTP
```

### Core Capabilities
- **Public View (Signed Out):** Displays available tools (`name` and `category` only — zero owner names, emails, or descriptions) alongside a Clerk-wired `"Sign in to lend or borrow"` action.
- **Authenticated Workspace:**
  - **Browse Tools:** Category filtering (`power-tools`, `garden`, `kitchen`, `camping`, `automotive`, `other`), live availability status, Trusted Lender badge, and borrow request dialog with date-overlap validation.
  - **My Listings:** Create, edit, and delete tools owned by the signed-in user.
  - **My Requests & Incoming Requests:** Track pending/approved/declined/returned loans, approve or decline incoming requests, mark active loans returned, and view recent automation events directly on each loan card.
- **Role-Based Access Control (`user` vs `admin`):**
  - Enforced server-side inside every Convex query and mutation (never only in UI components).
  - `admin` role is resolved strictly from server-side `ADMIN_CLERK_IDS` or a Clerk JWT template claim (`role: "admin"`). Admins can remove any listing, inspect all platform loans, and toggle `"Trusted Lender"` status on lenders.

---

## Security & Data-Minimisation Decisions

1. **Public Query Projection (`convex/tools.ts` -> `listPublic`):**
   Unauthenticated callers receive strictly `{ _id, name, category }`. Owner identity, descriptions, and loan history never cross the network to signed-out clients.
2. **Backend-Enforced RBAC (`convex/lib/auth.ts`, `convex/lib/rules.ts`):**
   Every authenticated Convex query/mutation validates `ctx.auth.getUserIdentity()`. Ownership checks (`canEditTool`, `canActOnLoanAsOwner`) and admin guards (`requireAdmin`) reject forged client requests regardless of UI state.
3. **Bidirectional HMAC-SHA256 Signing & Replay Protection (`convex/lib/hmac.ts`):**
   - Outbound Convex webhooks (`convex/notifications.ts`) and inbound n8n requests to Convex HTTP Actions (`convex/http.ts`) sign `${timestampSec}.${rawBody}` (or `${timestampSec}.GET:/api/n8n/overdue-loans` for GETs) with `LENDLOOP_WEBHOOK_SECRET`.
   - Receiving endpoints read the raw request text *before* JSON parsing, reject timestamps outside a `±300s` replay window, and compare signatures in constant time (`crypto.subtle.verify` in Convex, `crypto.timingSafeEqual` in n8n).
4. **Idempotent Write-Backs (`automationEvents`):**
   - Daily overdue reminders use deterministic keys (`overdue:<loanId>:<YYYY-MM-DD>`). Calling `/api/n8n/reminder-ack` multiple times for the same key returns `{ ok: true, duplicate: true }` without incrementing `reminderCount` or writing duplicate logs.
5. **Secret Isolation:**
   - All exported workflows under `n8n/workflows/` reference `$env.LENDLOOP_WEBHOOK_SECRET` and `$env.CONVEX_SITE_URL` at runtime. Zero secrets or credentials appear in code or exported workflow JSON.
6. **Visible Failure Handling:**
   - Convex outbound notifications retry 3 times with backoff and log `"failed"` or `"skipped"` status in `automationEvents`.
   - All n8n HTTP Request nodes configure `retryOnFail: true` (`maxTries: 3`), and Workflows 1 & 2 link to `03-error-handler.json` (`Error Trigger`), which posts signed failure metadata to `/api/n8n/workflow-error`.

---

## Local Setup

### 1. Install Dependencies
```bash
npm install
cp .env.example .env.local
```

### 2. Configure Clerk
1. Create a Clerk application and copy `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` into `.env.local`.
2. In the Clerk Dashboard under **JWT Templates**, create a template named **`convex`** and copy its Issuer URL (e.g. `https://your-instance.clerk.accounts.dev`).
3. *(Optional for Admin via JWT)* Add `"role": "{{user.public_metadata.role}}"` to the template claims, or configure `ADMIN_CLERK_IDS` in Convex env vars.

### 3. Configure Convex
```bash
npx convex dev
```
Set your Convex deployment environment variables:
```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN "https://your-instance.clerk.accounts.dev"
npx convex env set ADMIN_CLERK_IDS "user_your_clerk_id"
npx convex env set LENDLOOP_WEBHOOK_SECRET "$(openssl rand -hex 32)"
npx convex env set N8N_REQUEST_WEBHOOK_URL "https://your-n8n-host/webhook/lendloop-request-event"
```
> Note: On a fresh clone without running `npx convex dev`, typed stubs in `convex/_generated/` allow `npm run typecheck`, `npm test`, and `npm run build` to succeed immediately. Running `npx convex dev` regenerates `convex/_generated/` against your live deployment.

### 4. Start n8n Locally (Docker) & Import Workflows
Fill in the n8n variables in `.env` (using your `.convex.site` URL for `CONVEX_SITE_URL` and the same `LENDLOOP_WEBHOOK_SECRET`), then start n8n:
```bash
docker compose up -d
```
*(Alternatively, use n8n Cloud and set the same two environment variables in your workspace settings.)*

Open `http://localhost:5678` and import the three files from `n8n/workflows/`:
1. `03-error-handler.json` — import and activate first.
2. `01-request-notification.json` — confirm **Settings -> Error Workflow** points to `LendLoop - Error Handler`, then activate.
3. `02-overdue-reminders.json` — confirm **Settings -> Error Workflow** points to `LendLoop - Error Handler`, then activate.

> Note: When running n8n inside local Docker against a Convex Cloud deployment, expose port `5678` via `ngrok` or a Cloudflare Tunnel so `N8N_REQUEST_WEBHOOK_URL` is reachable from Convex's cloud runtime.

### 5. Run the App & Tests
```bash
npm run dev
npm test
npm run typecheck
npm run lint
npm run build
```

---

## Environment Variables Reference

| Variable | Where Used | Purpose |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` | Clerk frontend SDK key |
| `CLERK_SECRET_KEY` | `.env.local` | Clerk server/middleware secret |
| `NEXT_PUBLIC_CONVEX_URL` | `.env.local` | Convex WebSocket/API URL |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex Env | Clerk JWT issuer for `convex/auth.config.ts` |
| `ADMIN_CLERK_IDS` | Convex Env | Comma-separated Clerk user IDs promoted to `admin` |
| `LENDLOOP_WEBHOOK_SECRET` | Convex Env & Docker `.env` | Shared HMAC-SHA256 signing key |
| `N8N_REQUEST_WEBHOOK_URL` | Convex Env | Target URL for Workflow 1 webhook |
| `CONVEX_SITE_URL` | Docker `.env` | Convex HTTP Actions base URL (`*.convex.site`) |
| `GENERIC_TIMEZONE` | Docker `.env` | Schedule timezone for daily overdue checks |

---

## What I Would Change for Production

1. **Managed Secrets & Key Rotation:** Store `LENDLOOP_WEBHOOK_SECRET` in AWS Secrets Manager / KMS and support dual-key signature verification (primary + previous key) for zero-downtime secret rotation.
2. **External Dead-Letter Queue & Alerting:** Pair `automationEvents` with an alerting sink (Sentry / Datadog / PagerDuty or Slack channel) inside Workflow 3 so failed deliveries page an operator immediately instead of only persisting to the DB.
3. **Clerk Webhook Sync:** Add a Svix-verified Clerk webhook handler for `user.deleted` and `user.updated` so removed accounts automatically clean up sessions/listings and deactivate stale `contactEmail` records.
4. **Rate Limiting & Pagination:** Add per-IP / per-user token-bucket rate limiting on `http.ts` endpoints and cursor-based pagination (`paginationOptsValidator`) on tool/loan queries once the catalog grows beyond neighborhood scale.
5. **Real Transactional Delivery:** Replace the Workflow 1 & 2 console notification nodes with a verified Postmark/SES credential and suppression-list handling, keeping tool descriptions and personal notes out of outbound emails.
6. **Automated CI & E2E Tests:** Add GitHub Actions running Vitest, `tsc --noEmit`, ESLint, `next build`, and Playwright end-to-end checks against a disposable Convex preview deployment on every PR.

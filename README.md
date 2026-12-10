# ElderCare Platform

A clean, runnable monorepo built from the three source documents in the parent folder:

| Source | Used for |
| --- | --- |
| `Elderly Care & Concierge Platform - Master Unified System Blueprint.pdf` | Architecture, RBAC, REST/Socket.io contracts, workflows and state machines |
| `CamScanner 11-27-2026 13.14.pdf` | The 7-screen CareHub caregiver UI (Home, Medications, Calendar, Health Trends, Family Feed, Documents Vault, Shared Tasks) |
| `woltrio.pdf` | Admin web login and the 6-step caregiver registration flow (mobile app) |
| `come.pdf` | Sensor timeline, daily health reminders, timed tasks, 200-icon feelings board, panic notifications and private family map |

Everything runs locally on **PGlite**, an embedded single-process PostgreSQL. No PostgreSQL server, Redis, Stripe or Twilio credentials are required; those integrations run in simulated mode until their keys are set.

---

## Repository layout

```
elder-care-platform/
├── packages/shared/        Domain types, empty starting state, RBAC matrix, state machines
├── apps/server/            Node 20+ / Express 5 / TypeScript / Socket.io mock API
├── apps/web/               React 19 + Vite + TypeScript — admin-only console
│   ├── /login              Admin sign-in
│   ├── /admin/monitor      Sensor timeline, family map, icon messages, reminders
│   └── /admin/*            Overview, dispatch, SOS war room, fleet, finance, RBAC
└── apps/mobile/            Expo / React Native apps — all non-admin users
    ├── Sign in / register  Role picker plus the 6-step caregiver onboarding
    ├── Senior mode         Big tiles, voice/photo request, direct SOS-to-rider with illness reason
    ├── CareHub             The 7 CareHub screens with mobile navigation
    ├── Wellbeing           Sensors, reminders, timed tasks, 200-icon board, family map, alerts
    └── Rider app           Direct SOS alerts, jobs, receipt OCR, Safe-Entry PIN, map, earnings
```

---

## Run it

Requirements: Node.js 20+ and npm. Expo Go on a phone, or an Android/iOS simulator, for the native app.

```powershell
# from elder-care-platform/
npm install
npm install-scripts approve esbuild   # only needed once on npm 11 with restricted scripts

# API + web together
npm run dev

# Native mobile app (separate terminal)
npm run dev:mobile
```

| Command | URL / result |
| --- | --- |
| `npm run dev:server` | Mock API at `http://localhost:4000` (`/health`, `/api/v1/*`, Socket.io namespaces) |
| `npm run dev:web` | Admin console at `http://localhost:5173` (no user/rider portals) |
| `npm run dev:mobile` | Expo dev server; press `a` / `i` or scan the QR with Expo Go |
| `npm run typecheck` | Type-checks all four workspaces |
| `npm run build` | Builds shared, server and web |

Sign-in requires the API, so start `npm run dev:server` before opening the web console or the mobile app. Once signed in, the apps load the records that account may see from `GET /api/v1/bootstrap`.

### Starting fresh: accounts and onboarding

The database starts **empty**. No people, records, riders or demo accounts are created for you.

1. **First administrator.** On a new install, the web console asks you to create the first administrator. This works only once, while no administrator exists.
2. **Everyone else signs up themselves in the mobile app.** They choose **Create an account**, pick caregiver or family, parent or senior, or rider, and fill in their own details. The server emails a one-time code to the address they typed. No administrator is involved. Email must be set up first (see below).
3. **The person enters the emailed code** to finish. A correct code works once and only until it expires (15 minutes). Five wrong guesses lock that sign-up, and it must start again. Too many wrong guesses from one device pause checks for 15 minutes. Sign-up never creates administrator accounts; only the first administrator, created on the web console, has that role.
4. **The person fills in their own details**: name, email, phone, password and role-specific information. Administrators do not pre-fill any of it.
   - **Caregivers** can then add senior profiles and invite family with a one-time family code (**More → Care circle**).
   - **Parents** can enter a family invite code to join a profile, or leave it empty to get their own profile.
   - **Riders** start pending clearance. They can sign in, but receive jobs only after an administrator clears them under **Fleet clearance**.

Every account has its own email and password, and the account type decides which workspace opens. Administrators sign in on the web console.

Where data is kept: `apps/server/data/pgdata` (PGlite, created on first start, ignored by git). It is single process: only one API server may open it at a time. To start completely empty again, stop the server and delete that folder. It holds accounts and password hashes, so keep it private. One-time codes are stored as hashes, so they cannot be read back.

The database starts with no people or records. Seed data is loaded only when you ask for it:

```powershell
npm run db:seed -w @eldercare/server
```

The seed file is `apps/server/seed/seed.json`. It currently sets sample service prices (errand, grocery, ride). Replace them with your real prices, or change them later with `PUT /api/v1/admin/service-prices`. Requests for a fixed-price service cannot be created until its price is set.

Security notes:
- Passwords are stored as scrypt hashes. Sign-in tokens are signed with a secret kept in the database file, or in `AUTH_SECRET` if you set it.
- Each account sees only the senior profiles it is linked to. Administrators see everything.
- Riders see only their own record and the jobs and SOS alerts assigned to them, or open ones nobody has taken yet.

## Payments and emergency calls

The server switches each integration on only when its keys are present. Without keys, everything is simulated and labelled as such in the apps.

| Feature | Switched on by | What happens |
| --- | --- | --- |
| Card holds and captures | `STRIPE_SECRET_KEY` (test `sk_test_...` or live `sk_live_...`) | Real Stripe PaymentIntents with manual capture. Requests need a card payment method id (`pm_...`). |
| Caregiver call cascade | `EMERGENCY_CALLS_ENABLED=true` plus `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | Calls the senior's emergency contacts one by one, 20 seconds apart, until the incident is resolved. |
| Call 911 | Always available, always confirmed | The rider's or senior's own phone dials 911 after a confirmation prompt. The server never dials 911. |

Copy `apps/server/.env.example` to `apps/server/.env` and fill in the values. Keep the file out of source control.

`GET /api/v1/system/status` (public) reports which integrations are live. The web console and mobile sign-in screen display it.

**Card approval flow (mobile CareHub):**

1. A request waits in "Waiting for your approval" on the caregiver home screen.
2. The caregiver taps **Approve and add card**. The app calls `POST /payments/intent`, which creates a manual-capture PaymentIntent for the estimate.
3. The card form is Stripe's own (Stripe.js inside a WebView, served from js.stripe.com). Card numbers never reach the ElderCare app or server.
4. On success the app calls `POST /concierge/requests/:id/approve` with the PaymentIntent id. The server reads the intent back from Stripe and approves only if it is held (`requires_capture`) for that request.
5. Later, `POST /payments/capture` charges the exact receipt total and releases the rest.

Test mode: use card `4242 4242 4242 4242`, any future date, any CVC.

Server keys for this flow: `STRIPE_SECRET_KEY` (server only) and `STRIPE_PUBLISHABLE_KEY` (sent to the apps through `GET /payments/config`).

Limits:
- With Stripe enabled, approval needs a card hold, so the web console's Approve button returns an error for requests that have no hold yet. Approval has to happen from the payer's mobile app.
- Card entry needs the app to load a WebView (`react-native-webview`), which Expo Go includes. It has not been tested on a device with real Stripe test keys.

## Live GPS

- **Seniors and riders share their GPS** while the app is open. A banner at the top says whether location is on. Denied or off GPS shows what to change, with a "Try again" button.
- Positions go to `POST /api/v1/location/rider` (rider accounts) or `POST /api/v1/location/senior` (senior accounts), at most every 15 seconds. The server takes the identity from the signed token.
- **Rider map** shows your position, the senior's live position for the current SOS or job, the distance, a rough drive time, and **Open directions** (opens the phone's maps app).
- **Web console map** plots every rider and senior with a live fix, placed within the area that contains all of them. Rider and senior positions update live over Socket.io.
- **SOS and dispatch** use the senior's live position: the SOS incident shows the GPS fix and accuracy, and nearby-rider search starts from the senior's fix.

Limits:
- Tracking runs only while the app is open. Background tracking needs a development build with background location permission.
- The web map projects positions into the view and is not a street map.
- Device GPS needs a real phone or an emulator with a location set. Expo Go asks for permission on first use.

## Workflows implemented

1. **Onboarding & circle setup** — self-service sign-up for caregivers, parents and riders, senior profiles, invite codes, rider clearance, admin-managed family circle RBAC matrix, encrypted offline ER-card payload (`GET /api/v1/vault/er-card`), rider clearance with cash-float limits.
2. **Errands & groceries** — senior voice/photo/task intake → payer approval → manual-capture hold → nearest-rider dispatch → receipt OCR → 4-digit Safe-Entry PIN → exact capture and archive. Driven by `CONCIERGE_TRANSITIONS`.
3. **Utility bills** — photo/PDF intake, OCR extraction, payer hold, digital settlement or cash-cleared counter payment, finance audit and capture.
4. **Health & SOS** — medication status logging, vitals and trend reporting, passive routine drift, and one-tap SOS with an illness/problem reason that alerts the nearest cleared rider immediately (no dispatcher needed). The Rider App shows the alert with ER-card details and can accept → en route → on site → confirm safe or call 911; caregivers and the admin War Room watch the same timeline. Twilio-style escalation remains available. Driven by `SOS_TRANSITIONS`.
5. **Ambient wellbeing (come.pdf)** — automatic sensor timeline with wake-up detection, daily reminder confirmation, timed task list with family sharing, a 200-icon feelings/care-needs board, panic and hospital notifications, and a private opt-in family map. Available in the mobile Wellbeing tab and read-only in the admin Family Monitor.

Medicines and doctors (from the medicine-app screenshots):

- **Add medicine** (CareHub → Meds → Add medicine): name, purpose, form, strength, reminder times, and optional dose steps that change over time (for example 1 tablet for 3 days, then half a tablet for 3 days).
- **Active / Paused / Completed** tabs, pause, resume, complete and reopen. Each medicine shows its next dose and a dose history. Every taken, skipped or missed entry is kept.
- **My doctors** (More → My doctors): add a doctor with specialty, clinic, phone and note; call with one tap; remove.
- **Readings**: blood pressure, blood sugar, temperature, mood and weight.
- **Share report**: sends a plain-text report (medicines, doctors, readings) through the phone's share sheet.

Not built: push reminders at dose times (needs notification setup), and a PDF file. The report is plain text.

Real-time namespaces: `/tracking` (`rider:location_update`, `senior:telemetry`, `sos:rider_alert`), `/sos-war-room` (`sos:alert_raised`), `/care-feed` (`feed:new_entry`).

### Main REST endpoints

All routes are under `/api/v1`:

Every route except `/auth/*` and `/health` requires `Authorization: Bearer <token>` from `POST /auth/login`.

- `GET /bootstrap` — state snapshot for any signed-in client
- `POST /auth/register`, `POST /auth/login`, `GET /auth/me`
- `GET /family-circles/circles`, `POST /family-circles/invite`
- `GET /care-hub/dashboard`, `PATCH /care-hub/meds/:id`, `POST /care-hub/vitals`, `GET /care-hub/vitals/export-pdf`, `POST /care-hub/tasks`, `PATCH /care-hub/tasks/:id`
- `GET/POST /monitoring/sensors`, `GET /monitoring/family-map`, `PATCH /monitoring/family-map/:id`, `GET/POST /monitoring/messages`, `GET /monitoring/reminders`, `POST /monitoring/reminders/:id/confirm`
- `GET /vault/documents`, `POST /vault/upload`, `DELETE /vault/documents/:id`, `GET /vault/er-card`
- `GET /concierge/requests`, `POST /concierge/requests`, `POST /concierge/requests/:id/approve`, `POST /concierge/requests/:id/ocr`, `POST /concierge/requests/:id/complete`
- `GET /dispatch/riders`, `POST /dispatch/find-rider`, `POST /dispatch/requests/:id/assign`, `POST /dispatch/verify-pin`
- `POST /payments/hold`, `POST /payments/capture`, `GET /payments/ledger`
- `GET /sos/incidents`, `GET /sos/alerts?riderId=rider-1`, `POST /sos/trigger` (`reason`, `autoRider`), `POST /sos/:id/dispatch-rider`, `POST /sos/:id/rider/accept`, `POST /sos/:id/rider/on-site`, `POST /sos/:id/rider/safe`, `POST /sos/:id/escalate`, `POST /sos/:id/dispatch-welfare`, `POST /sos/:id/resolve`, `POST /sos/:id/close`, `POST /sos/:id/911`
- `GET /admin/metrics`, `PATCH /admin/riders/:id/clearance` (admin only)

### Access rules

| Area | Who may call it |
| --- | --- |
| `/admin/*` | admin |
| `/dispatch/*` | admin, rider |
| `/payments/*` | admin, payer, approver |
| `PATCH /concierge/requests/:id` | admin, rider |
| `POST /concierge/requests/:id/approve` | admin, payer, approver |
| `/sos/alerts`, `/sos/:id/rider/*`, `/sos/:id/911` | rider (own assignment), admin |
| `/sos/:id/escalate`, `/sos/:id/dispatch-welfare`, `/sos/:id/close` | admin |
| Socket.io `/tracking`, `/sos-war-room`, `/care-feed` | any signed-in user; `/sos-war-room` alerts go to admin sockets only |

---

## Notes on clean-code boundaries

- **One source of truth**: `packages/shared` owns types, the empty starting state, permission rules and state transitions. Web, mobile and server all import it.
- **Optimistic UI**: each mutation updates local state first and then calls the API. Failed calls leave the UI consistent because local state is already valid.
- **Server-side roles**: roles come from the signed token issued at sign-in; request bodies and headers cannot change them.
- **No hidden credentials**: payment holds/captures, OCR, Twilio calls and spatial queries are deterministic mocks behind the same endpoints the real services would use.
- **Type safety**: strict TypeScript in every workspace; the root `npm run typecheck` must pass before shipping.

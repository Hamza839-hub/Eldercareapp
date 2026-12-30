# Free hosting with no credit card

Stack: **Render** (API, Docker, free web service) + **Neon** (free Postgres, keeps data) + **Brevo** (free email API for sign-up codes) + **UptimeRobot** (free pinger so the server rarely sleeps).
Fly.io was dropped: it asks for a card. Check each provider's current free terms before relying on them; they change.

Why each piece:
- Free hosts wipe local disk on every restart, so `DATABASE_URL` (Neon) stores accounts. Without it, accounts vanish.
- Free hosts block outgoing SMTP (Gmail on port 587 will time out), so email goes over HTTPS through Brevo.
- Free web services sleep after ~15 min idle and take ~30-60 s to wake. The app now shows "Waking up the server…" and retries; UptimeRobot pinging `/health` every 5 min keeps it awake.

## 1. Put the code on GitHub
`elder-care-platform/` is its own git repo. Create an empty GitHub repo and push it (`.env` files are git-ignored; keep them out).

## 2. Neon database (2 min)
neon.tech > sign up (GitHub/Google) > New project > copy the **connection string** (`postgresql://...neon.tech/neondb?sslmode=require`).

## 3. Brevo email (5 min)
brevo.com > sign up > Senders & IP > **Add a sender** (your own address, e.g. a Gmail) > click the verification email.
SMTP & API > **API Keys** > create one (starts `xkeysib-`). Use the **API** key, not an SMTP key.
Brevo may ask for a short account check before the first send; if sends are refused, the server log says why.

## 4. Render API
render.com > New > **Web Service** > connect the repo > Runtime **Docker** > Instance type **Free**. Environment:

| Variable | Value |
|---|---|
| `DATABASE_URL` | Neon string |
| `AUTH_SECRET` | any long random string |
| `BREVO_API_KEY` | Brevo API key |
| `EMAIL_FROM` | `ElderCare <your-verified-sender@gmail.com>` |
| `OTP_DEV_FALLBACK` | `true` while testing (code shown in the app if email fails), `false` for real users |
| `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `STRIPE_*` | copy from `apps/server/.env` (optional) |

Health Check Path: `/health`. (`render.yaml` in this folder lists the same settings if you prefer a Blueprint.)
Your URL will look like `https://eldercare-api-xxxx.onrender.com`.

## 5. Point the app at it
Put the exact Render URL (no trailing slash) in **both**:
- `apps/mobile/eas.json` (`preview` and `production` > `EXPO_PUBLIC_API_BASE`)
- `apps/mobile/.env`, and the `HOSTED_API` fallback in `apps/mobile/src/api/client.ts`

Currently they say `https://eldercare-api.onrender.com`, which is only right if Render gave you exactly that name.

## 6. Keep it awake
uptimerobot.com (free, no card) > New monitor > HTTP(s) > `https://YOUR-URL/health` > every 5 min.

## Live checklist before `eas build`
1. **Health**: open `https://YOUR-URL/health` in a phone browser (mobile data, not Wi-Fi). First hit may take ~60 s. Expect `"ok":true`, `"database":"hosted-postgres"`, and `email.provider` = `brevo`. If `database` says `local-pglite`, `DATABASE_URL` is missing: stop.
2. **Automated run**: `TEST_EMAIL=you@gmail.com node apps/server/scripts/live-check.mjs https://YOUR-URL` - creates caregiver, senior and rider accounts, asks for each emailed code, then checks login and permissions. Every line must be PASS.
3. **OTP by hand**: in the app (or any client) sign up with a real inbox. The code should arrive within a minute (check spam). If not: Render > Logs, look for `[email] brevo send ... failed:`; the reason is there (unverified sender, bad key, quota).
4. **Persistence**: Render > Manual Deploy > Restart. Sign in with an account from step 2. It must still work (proves Neon is storing data).
5. **Cold start**: stop the UptimeRobot monitor for 20 min, then open the app. You should see "Waking up the server, please wait…", then sign-in succeeding, not an error.
6. **Per role on the live server** (use the APK-equivalent: Expo Go / `npx expo start` with `EXPO_PUBLIC_API_BASE=https://YOUR-URL`):
   - Caregiver: sign in, add a senior or use an invite, add a medicine, open Chat.
   - Senior: sign in with the account made by invite code or its own profile, open Home, send an SOS test only if you want to see the alert reach the caregiver.
   - Rider: sign in, open Jobs/Alerts, toggle availability.
7. **Wrong-input messages**: wrong password shows "Email or password is not right"; airplane mode shows "Cannot reach ElderCare. Check that Wi-Fi or mobile data is on".
8. Then `eas build -p android --profile preview`.
Before real users: set `OTP_DEV_FALLBACK=false`, since test mode shows codes in the app, which defeats email verification.

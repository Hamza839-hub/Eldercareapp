# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Users

Seniors and caretakers are separate roles with separate experiences. Each role is a different account type, and the account type decides which workspace opens. Design for them separately; never give one role the other's screens.

- **Senior** (account type `senior`): someone who does not use technology well. They use the mobile app in senior mode: big tiles, voice or photo requests, one-tap SOS with a reason, and ambient sensor-based wellbeing monitoring. A senior never approves or pays for anything.
- **Caregiver** (account type `caregiver`): an adult child, family member or paid caregiver linked to a senior by an administrator. They sign in on mobile, edit the linked senior's profile, invite family or caregivers with a code, track health and medications, and handle the CareHub screens. A caregiver cannot create a senior profile or a senior's own login. Only administrators do that. Within a family circle, a caregiver holds one or more of these permissions: **payer** (pays for requests), **approver** (approves requests and card holds), or **viewer** (sees the senior's information only).
- **Rider** (account type `rider`): a field worker who carries out errands, bill payments and SOS welfare checks. They use the rider screens in the same mobile app and receive jobs only after administrator clearance.
- **Admin** (account type `admin`): operations staff (admin, dispatcher, SOS supervisor, fleet, finance) who use the admin web console only.

Each account sees only the senior profiles it is linked to. Administrators see everything.

## Product Purpose

A three-sided elder-care and concierge platform. Errands and groceries, utility bills, health tracking and one-tap SOS are handled by a rider for the family, with ambient sensor monitoring for seniors. Success means a senior is safe and cared for without needing to operate technology, and the family knows what is happening and approves what is paid.

## Positioning

Errands, bill payments and welfare checks are one service: a family approves and pays, a rider carries it out, and the senior can ask for help by voice, photo or a single SOS tap. Sensor-based wellbeing runs in the background, so the senior never has to report anything.

## Operating Context

- Four roles, each with its own account: Senior, Caregiver / Family, Rider, and Admin. A Senior profile is linked to its caregivers and riders so all connected roles see the same status and can follow activity and updates in real time.
- Every role verifies its own email address with a one-time code (OTP), emailed to the address the person typed during sign-up. Each role then logs in separately with its own credentials.
- No administrator is needed to create an account. Each person enters their own name, contact details and role-specific information. Nothing is pre-filled for them.
- Sign-up in mobile is two steps: the person's details, then the one-time code emailed to them.
- A request goes from senior to approval by the payer, then a card hold, rider dispatch, receipt OCR, a 4-digit Safe-Entry PIN, and a capture of the exact total.
- SOS goes from senior to rider with the illness reason and ER card, then accept, en route, on site, and safe or 911.
- Card entry is Stripe's own form inside a WebView. Card numbers never reach the app or server.
- Admins work the dispatch, SOS war room, fleet, finance and RBAC screens on the web console, often under time pressure.

## Capabilities and Constraints

- Mobile: Expo / React Native 0.88 with React 19. Senior mode, CareHub (7 screens), Wellbeing, and rider screens.
- Web: React 19 and Vite admin console only. No user or rider portals.
- Server: Express 5 and Socket.io mock API. Data is in-memory with seed data. There is no database yet.
- Live GPS for seniors and riders, with a rider map and a web-console map.
- Payments and emergency calls are simulated until keys are set (`STRIPE_*`, `TWILIO_*`, `EMERGENCY_CALLS_ENABLED`).
- Terminology is the product's own: "concierge request", "CareHub", "Safe-Entry PIN", "ER card", "Senior mode", "Wellbeing".
- Undecided: the production database, push notifications, and the final rider-clearance and payment rules.

## Brand Commitments

Working name: "ElderCare Platform" (from the repo). No final brand is confirmed. Do not treat this name as final.

## Evidence on Hand

- Screens in the source PDFs in the parent folder: `CamScanner 11-27-2026 13.14.pdf` (CareHub UI), `woltrio.pdf` (admin login and caregiver registration), `come.pdf` (wellbeing features), and `Elderly Care & Concierge Platform - Master Unified System Blueprint.pdf` (architecture and workflows).
- No real user data, testimonials, customers, case studies or press exist. Do not invent any.
- Stripe runs in test mode only. No live payment has been tested.

## Product Principles

- Seniors must be able to ask for help with one action (voice, photo or a single SOS tap), with no setup. Senior screens never show money, approvals or admin controls.
- Caregivers approve and pay before anything is spent. Their screens show what is pending and what it costs, and the senior's data stays visible only to the people linked to them.
- Every request has a clear status for the senior, the family and the rider.
- Each role's account, onboarding code and profile details belong to that person alone. An administrator never fills in a person's details.
- Wellbeing monitoring runs quietly in the background and does not add tasks to the senior's day.

## Accessibility & Inclusion

Seniors are the primary users and often have limited vision, limited dexterity, and little experience with smartphones. Large touch targets, high contrast, plain language and voice or photo alternatives to typing are required.

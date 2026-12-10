# End-to-end tests

Playwright (system Chrome) drives the real apps: the web console and care-circle portal for every role, and the
mobile app (Expo web, phone-sized) for senior, caregiver and rider. Actions are checked against the API, and any
console error, page error or unexpected 4xx/5xx response fails the run.

Start the API, web and Expo web first, then:

    cd e2e && npm install && npm test

Environment overrides: `WEB_URL`, `MOBILE_URL`, `API_URL`. Screenshots land in `e2e/shots`.
Tests create requests, tasks and one "E2E Test Senior" profile; `cleanup.mjs` cancels leftover E2E requests and closes E2E SOS incidents.

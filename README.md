# Solstice Events Co. — Check-In Kiosk

Two services, two eras:

- **Day 3 (original spec, synchronous):** the kiosk calls the vendor's
  print API directly and blocks until it responds.
- **Day 4 (post-pivot, async):** the vendor killed that API. The kiosk
  now publishes a print job to the vendor's message queue and waits
  for a webhook callback.

See `SCOPE_DELTA_ANALYSIS.md` for exactly what changed and why.

## Structure

```
solstice-kiosk/
├── SCOPE_DELTA_ANALYSIS.md
├── day3-snapshot/
│   └── server.js.day3          ← historical "before" snapshot for diffing
├── mock-badge-printer-vendor/
│   ├── sync-server.js           ← Day 3: blocking REST print endpoint (deprecated, unused after pivot)
│   ├── async-worker.js          ← Day 4: consumes queue, calls back via signed webhook
│   └── package.json
└── checkin-kiosk-service/
    ├── deprecated/
    │   └── printerClient.js.deprecated   ← Day 3 sync client, removed from live code
    ├── src/
    │   ├── config.js
    │   ├── checkinStore.js       ← Redis state machine: (none) -> pending -> checked_in
    │   ├── printerQueueClient.js ← Day 4: publishes to BullMQ queue
    │   ├── webhookVerify.js      ← Day 4: HMAC-SHA256 verification of vendor callbacks
    │   ├── server.js             ← CURRENT (Day 4 / async) kiosk API
    │   └── index.js
    ├── test-day3.js              ← sync flow test: 3 attendees + duplicate
    ├── test-day4.js              ← async flow test: pending-dup, checked-in-dup, stale webhook
    └── package.json
```

## Running the Day 4 (current) system

Requires Redis running locally (`redis-server`).

**Terminal 1 — kiosk API:**
```bash
cd checkin-kiosk-service
npm install
node src/index.js
```

**Terminal 2 — vendor async worker:**
```bash
cd mock-badge-printer-vendor
npm install
node async-worker.js
```

**Terminal 3 — run the test suite:**
```bash
cd checkin-kiosk-service
node test-day4.js
```

Expected: all 3 attendees reach `checked_in` via webhook confirmation,
duplicate scans are rejected whether the attendee is `pending` or
already `checked_in`, and a simulated stale webhook confirmation is
acknowledged but ignored.

## Running the Day 3 (historical/reference) system

The Day 3 sync flow is preserved for comparison but is **not** the live
code path — `checkin-kiosk-service/src/server.js` has been overwritten
with the Day 4 async version. To see the Day 3 behavior, reference
`day3-snapshot/server.js.day3` (paired with
`mock-badge-printer-vendor/sync-server.js` and
`deprecated/printerClient.js.deprecated`).

## Endpoints (Day 4 / current)

| Method | Path | Purpose |
|---|---|---|
| POST | `/checkin/:attendeeId` | Scan an attendee. Returns `202 pending` immediately. |
| GET | `/checkin/:attendeeId` | Poll current status: not found / `pending` / `checked_in`. |
| POST | `/webhooks/print-complete` | Vendor's signed callback once a print job finishes. |
| GET | `/health` | Service status. |

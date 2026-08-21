# Scope Delta Analysis — Solstice Events Co. Check-In Kiosk

**Pivot:** Badge-printer vendor deprecated its synchronous print REST API
with no extension. Kiosk rebuilt around an async model: publish a print
request onto the vendor's message queue, receive completion via a
webhook the kiosk exposes itself.

**New technology introduced:** [BullMQ](https://docs.bullmq.io/) (a
Redis-backed job queue library) for the publish/consume mechanics, and
HMAC-SHA256 webhook verification (adapted from the Assignment 1
webhook-verification recon) to authenticate the vendor's callback.

---

## 1. What changed

### Dropped
| Item | Reason |
|---|---|
| `mock-badge-printer-vendor/sync-server.js` (still present, unused) | Vendor killed this endpoint. Not called anywhere in the live flow. |
| `checkin-kiosk-service/src/printerClient.js` | Moved to `deprecated/printerClient.js.deprecated` with a deprecation banner. No longer required by `server.js`. |
| Blocking `await printBadgeSync(...)` call in the check-in route | Replaced by a non-blocking publish-and-return. |
| `checkinStore.markCheckedIn()` as an active code path | Kept in `checkinStore.js` for reference only (labeled deprecated); superseded by `confirmCheckedIn()`. |

### Modified
| Item | Before (Day 3) | After (Day 4) |
|---|---|---|
| `POST /checkin/:id` response | `200`, `"Checked In"`, after 1-2.5s (blocked on print) | `202`, `"pending"`, in <100ms (returns immediately) |
| Check-in state machine | 2 states: `(none)` → `checked_in` | 3 states: `(none)` → `pending` → `checked_in` |
| Duplicate-scan guard | Single check against `checked_in` | Atomic claim (`SET...NX`) blocks duplicates during **both** the pending window and after completion |
| `server.js` | Calls `printerClient.printBadgeSync()` synchronously | Calls `printerQueueClient.publishPrintJob()` (fire-and-forget) and adds a new `POST /webhooks/print-complete` route |

### Added
| Item | Purpose |
|---|---|
| `checkin-kiosk-service/src/printerQueueClient.js` | Publishes print jobs to BullMQ queue `vendor-print-queue` |
| `checkin-kiosk-service/src/webhookVerify.js` | HMAC-SHA256 signature verification for the vendor's callback |
| `POST /webhooks/print-complete` route | Receives and verifies the vendor's async completion callback |
| `checkinStore.tryClaimPending()` | Atomic "claim if absent" — the core of async-safe duplicate protection |
| `checkinStore.confirmCheckedIn()` | Idempotent state transition; explicitly ignores stale/duplicate/out-of-order confirmations instead of erroring |
| `mock-badge-printer-vendor/async-worker.js` | Simulates the vendor: consumes queue, "prints" (variable delay), calls back via signed webhook. Runs jobs with concurrency 5, so completions are **not** guaranteed to arrive in scan order — deliberately, to match the real risk described in the pivot brief. |

---

## 2. Regression check

Re-ran the original required test coverage (3 attendees + 1 duplicate)
against the new async flow via `test-day4.js`, plus two additional cases
the pivot specifically introduced risk for:

| Test | Result |
|---|---|
| 3 unique attendees check in | PASS — all 3 reach `checked_in` via webhook confirmation |
| Duplicate scan **while pending** (new case — didn't exist under sync spec) | PASS — rejected `409 already_pending`, no second print job published |
| Duplicate scan **after checked in** (original required case) | PASS — rejected `409 already_checked_in`, no reprint |
| Out-of-order webhook confirmation (stale/duplicate callback) | PASS — acknowledged `200`, but `applied: false`; state untouched |

Observed in the actual run: Kwame Mensah's (2nd scanned) print job
completed **before** Sofia Reyes's (1st scanned) — real out-of-order
completion, not simulated after the fact — and the duplicate-scan
protection and state machine handled it with no corruption.

No regression in the core requirement ("an already-checked-in attendee
never gets a second badge printed") — if anything, the new pending
state closes a gap the sync version never had to handle: a double-tap
of the scan button mid-print.

---

## 3. Trade-offs / what got cut for the deadline

- **`tryClaimPending` → `confirmCheckedIn` is not a single atomic
  transaction.** The claim step is atomic (`SET...NX`), but the later
  pending→checked_in transition is a read-then-write. This is
  acceptable here because only the *verified* webhook handler can call
  `confirmCheckedIn`, and it always checks the stored `printJobId`
  before applying an update — so a stale or duplicate webhook can't
  corrupt state, it's just ignored. A production system with heavy
  concurrent webhook traffic per attendee would upgrade this to a Lua
  script or `WATCH`/`MULTI` transaction. Cut for time; documented
  instead of silently accepted.
- **No retry/backoff on a failed webhook delivery.** If the kiosk is
  briefly down when the vendor calls back, that confirmation is lost
  — the attendee stays `pending` forever with no automatic recovery.
  A real integration would need the vendor to retry failed webhook
  deliveries (most vendors do this natively) or the kiosk to expose a
  reconciliation job that re-queries job status. Out of scope for the
  48-hour window.
- **UI polling, not push.** `GET /checkin/:id` is designed to be
  polled by the kiosk screen until it flips to `checked_in`. A
  WebSocket/SSE push would remove the polling delay but adds
  complexity not required by the spec ("must reflect a pending state
  until confirmation arrives" doesn't mandate zero-latency push).

---

## 4. Backlog (reprioritized post-pivot)

1. ~~Poll warehouse-style sync integration~~ — dropped, not applicable to this service.
2. Webhook retry/reconciliation for missed confirmations — **new, high priority**.
3. Atomic pending→checked_in transition (Lua/WATCH) — **new, medium priority**, currently mitigated by idempotency checks.
4. Push-based UI status updates (replace polling) — **new, low priority**, nice-to-have.
5. Dead-letter handling for permanently failed print jobs — **new, medium priority**, not yet built.

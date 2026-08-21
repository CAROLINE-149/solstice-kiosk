'use strict';

/**
 * CHECK-IN STORE (Day 4 / post-pivot)
 * ---------------------------------------------------------------------
 * MODIFIED FOR THE PIVOT. Under the sync spec an attendee was either
 * checked in or not. Async introduces a third state — "pending" —
 * covering the window between "print job published" and "webhook
 * confirmation received". Duplicate-scan protection now has to guard
 * that pending window too, and stay correct even if a stale/duplicate
 * webhook confirmation shows up after the fact.
 *
 * States: (none) -> pending -> checked_in
 *
 * Concurrency note (documented trade-off): tryClaimPending uses
 * Redis SET...NX for an atomic "claim if absent" on first scan, which
 * is sufficient to stop two *simultaneous first scans* from both
 * publishing a print job. Transitioning pending -> checked_in on
 * webhook receipt is a read-then-write, not a single atomic op. For
 * this service that's an acceptable trade-off: the only writer to
 * "checked_in" is the verified webhook handler, and it always checks
 * the stored printJobId matches before applying the update, so a
 * stale/duplicate callback can't corrupt state — it just gets ignored.
 * A production system with high webhook concurrency per attendee
 * would upgrade this to a Lua script or WATCH/MULTI transaction.
 * ---------------------------------------------------------------------
 */

const { createClient } = require('redis');
const config = require('./config');

const client = createClient({ url: config.REDIS_URL });
client.on('error', (err) => console.error('[store] Redis error:', err.message));

async function connect() {
  if (!client.isOpen) {
    await client.connect();
    console.log('[store] Connected to Redis at', config.REDIS_URL);
  }
}

async function disconnect() {
  if (client.isOpen) await client.quit();
}

function key(attendeeId) {
  return config.CHECKIN_KEY_PREFIX + attendeeId;
}

/**
 * Returns the attendee's record, or null if they've never been scanned.
 */
async function getStatus(attendeeId) {
  const raw = await client.get(key(attendeeId));
  return raw ? JSON.parse(raw) : null;
}

/**
 * DEPRECATED — Day 3 sync-only helper. Kept only so the historical
 * Day 3 code path (printerClient.js, now removed from the live flow)
 * remains readable for reference. Not called anywhere in the Day 4
 * flow; use confirmCheckedIn() instead.
 */
async function markCheckedIn(attendeeId, printJobId) {
  const record = {
    status: 'checked_in',
    printJobId,
    checkedInAt: new Date().toISOString(),
  };
  await client.set(key(attendeeId), JSON.stringify(record));
  return record;
}

/**
 * ADDED FOR THE PIVOT.
 * Atomically claims "pending" state for a brand-new attendee. Returns
 * the new pending record if this scan is the one that gets to publish
 * a print job, or null if the attendee already has a record (pending
 * OR checked_in) — i.e. this is a duplicate scan and must be rejected
 * by the caller.
 */
async function tryClaimPending(attendeeId, name, printJobId) {
  const record = {
    status: 'pending',
    name,
    printJobId,
    scannedAt: new Date().toISOString(),
  };

  const result = await client.set(key(attendeeId), JSON.stringify(record), { NX: true });
  return result ? record : null;
}

/**
 * ADDED FOR THE PIVOT.
 * Applies a webhook print-completion confirmation. Idempotent and
 * safe against out-of-order/duplicate/stale deliveries:
 *   - Unknown attendee            -> ignored (defensive; shouldn't happen)
 *   - Already checked_in          -> ignored (duplicate confirmation)
 *   - Pending, but jobId mismatch -> ignored (stale confirmation for a
 *                                    superseded job)
 *   - Pending, jobId matches      -> transitions to checked_in
 * Returns { applied: boolean, reason, record }.
 */
async function confirmCheckedIn(attendeeId, printJobId) {
  const existing = await getStatus(attendeeId);

  if (!existing) {
    return { applied: false, reason: 'unknown_attendee', record: null };
  }
  if (existing.status === 'checked_in') {
    return { applied: false, reason: 'already_checked_in', record: existing };
  }
  if (existing.printJobId !== printJobId) {
    return { applied: false, reason: 'stale_job_id', record: existing };
  }

  const record = {
    status: 'checked_in',
    name: existing.name,
    printJobId,
    checkedInAt: new Date().toISOString(),
  };
  await client.set(key(attendeeId), JSON.stringify(record));
  return { applied: true, reason: 'confirmed', record };
}

module.exports = {
  connect,
  disconnect,
  getStatus,
  markCheckedIn, // deprecated, kept for reference only
  tryClaimPending,
  confirmCheckedIn,
};

'use strict';

/**
 * KIOSK API — ASYNC FLOW (Day 4 / post-pivot)
 * ---------------------------------------------------------------------
 * MODIFIED FOR THE PIVOT (replaces the Day 3 synchronous flow — see
 * day3-snapshot/server.js.day3 in the project root for the "before").
 *
 * POST /checkin/:attendeeId
 *   1. Atomically claim "pending" for this attendee. If they already
 *      have a record (pending OR checked_in) -> reject, no new print
 *      job published. This is the duplicate-scan guard, now covering
 *      the in-flight window as well as the completed state.
 *   2. Publish a print job onto the vendor's queue. Return
 *      immediately with 202 + "pending" — do NOT wait for the print.
 *
 * POST /webhooks/print-complete
 *   Vendor's async callback once a print job actually finishes.
 *   Verified via HMAC (see webhookVerify.js) before being trusted.
 *   Only this endpoint is allowed to move an attendee to "checked_in".
 *
 * GET /checkin/:attendeeId
 *   Lets the kiosk UI poll for the pending -> checked_in transition.
 * ---------------------------------------------------------------------
 */

const express = require('express');
const config = require('./config');
const store = require('./checkinStore');
const { publishPrintJob } = require('./printerQueueClient');
const { verifySignature } = require('./webhookVerify');

const app = express();

app.get('/health', (req, res) => res.json({ status: 'ok', mode: 'async' }));

// Only the webhook route needs the RAW body (for signature verification).
// Everything else uses parsed JSON — see app.use(express.json()) below,
// which is registered AFTER this route so it doesn't intercept it.
app.post(
  '/webhooks/print-complete',
  express.raw({ type: 'application/json' }),
  async (req, res) => {
    const signature = req.header('x-signature');
    const rawBody = req.body; // Buffer

    if (!verifySignature(rawBody, signature)) {
      console.log('[kiosk] Webhook rejected: invalid signature');
      return res.status(401).json({ status: 'rejected', reason: 'invalid signature' });
    }

    const payload = JSON.parse(rawBody.toString('utf8'));
    const { attendeeId, printJobId, status } = payload;

    if (status !== 'success') {
      console.log(`[kiosk] Webhook reports non-success for ${attendeeId} (${printJobId}) — leaving as pending`);
      return res.status(200).json({ status: 'acknowledged' });
    }

    const result = await store.confirmCheckedIn(attendeeId, printJobId);

    if (result.applied) {
      console.log(`[kiosk] ${result.record.name} (${attendeeId}) — Checked In (confirmed via webhook, job ${printJobId})`);
    } else {
      // Out-of-order / duplicate / stale confirmation — logged, not applied, not an error.
      console.log(`[kiosk] Webhook confirmation ignored for ${attendeeId}: ${result.reason}`);
    }

    return res.status(200).json({ status: 'acknowledged', applied: result.applied });
  }
);

// All other routes parse JSON normally.
app.use(express.json());

app.post('/checkin/:attendeeId', async (req, res) => {
  const { attendeeId } = req.params;
  const { name } = req.body;

  if (!name) {
    return res.status(400).json({ error: 'name is required' });
  }

  const printJobId = `job_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const claimed = await store.tryClaimPending(attendeeId, name, printJobId);

  if (!claimed) {
    const existing = await store.getStatus(attendeeId);
    console.log(`[kiosk] Duplicate scan blocked for ${attendeeId} (status: ${existing?.status})`);

    if (existing.status === 'checked_in') {
      return res.status(409).json({
        status: 'already_checked_in',
        message: `${existing.name} is already checked in — no badge reprinted.`,
        checkedInAt: existing.checkedInAt,
      });
    }
    return res.status(409).json({
      status: 'already_pending',
      message: `${existing.name}'s badge is already printing — please wait.`,
      scannedAt: existing.scannedAt,
    });
  }

  await publishPrintJob(attendeeId, name, printJobId);

  console.log(`[kiosk] Scanned ${attendeeId} (${name}) — print job ${printJobId} published, awaiting webhook`);

  return res.status(202).json({
    status: 'pending',
    message: `${name} — check-in pending, printing badge...`,
    printJobId,
  });
});

app.get('/checkin/:attendeeId', async (req, res) => {
  const record = await store.getStatus(req.params.attendeeId);
  if (!record) return res.status(404).json({ status: 'not_checked_in' });
  res.json(record);
});

function start() {
  app.listen(config.PORT, () => {
    console.log(`[kiosk] Kiosk API (ASYNC mode) listening on http://localhost:${config.PORT}`);
    console.log(`  POST /checkin/:attendeeId          { name }`);
    console.log(`  GET  /checkin/:attendeeId`);
    console.log(`  POST /webhooks/print-complete      (vendor callback)`);
  });
}

module.exports = { app, start };

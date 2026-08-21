'use strict';

/**
 * MOCK BADGE-PRINTER VENDOR — ASYNC MODE (Day 4 / post-pivot)
 * ---------------------------------------------------------------------
 * Replaces sync-server.js. The vendor no longer exposes a synchronous
 * REST endpoint. Instead:
 *
 *   1. The kiosk publishes a print job onto this queue (BullMQ, backed
 *      by Redis) — "vendor-print-queue".
 *   2. This worker consumes jobs off that queue and simulates the
 *      physical print process (same latency as before).
 *   3. Once printing finishes, the vendor calls back to the kiosk's
 *      OWN webhook endpoint (POST /webhooks/print-complete) with the
 *      result — signed with HMAC-SHA256 so the kiosk can verify the
 *      callback actually came from the vendor.
 *
 * Note: print jobs can complete out of order relative to how they
 * were queued (e.g. worker concurrency, retries, variable print
 * times) — this worker doesn't guarantee ordering, which is exactly
 * the condition the kiosk's duplicate-scan protection has to survive.
 * ---------------------------------------------------------------------
 */

const { Worker } = require('bullmq');
const IORedis = require('ioredis');
const crypto = require('crypto');

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const QUEUE_NAME = 'vendor-print-queue';
const KIOSK_WEBHOOK_URL = process.env.KIOSK_WEBHOOK_URL || 'http://localhost:3000/webhooks/print-complete';
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || 'solstice_webhook_secret_v1';

function simulatePrintDelay() {
  // Wider spread than sync mode, to make out-of-order completion
  // realistic when multiple jobs are in flight.
  return 800 + Math.random() * 3000;
}

function signPayload(payloadString, secret) {
  return crypto.createHmac('sha256', secret).update(payloadString).digest('hex');
}

async function sendWebhookCallback(payload) {
  const payloadString = JSON.stringify(payload);
  const signature = signPayload(payloadString, WEBHOOK_SECRET);

  const res = await fetch(KIOSK_WEBHOOK_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Signature': signature,
    },
    body: payloadString,
  });

  if (!res.ok) {
    console.error(`[vendor:async] Webhook callback rejected by kiosk: HTTP ${res.status}`);
  } else {
    console.log(`[vendor:async] Webhook callback delivered for job ${payload.printJobId}`);
  }
}

const worker = new Worker(
  QUEUE_NAME,
  async (job) => {
    const { attendeeId, name, printJobId } = job.data;
    console.log(`[vendor:async] Processing print job ${printJobId} for ${name} (${attendeeId})`);

    await new Promise((resolve) => setTimeout(resolve, simulatePrintDelay()));

    console.log(`[vendor:async] Print complete: ${printJobId}`);

    await sendWebhookCallback({
      attendeeId,
      printJobId,
      status: 'success',
      completedAt: new Date().toISOString(),
    });
  },
  {
    connection: new IORedis(REDIS_URL, { maxRetriesPerRequest: null }),
    concurrency: 5, // multiple print jobs can be in flight -> completion order isn't guaranteed
  }
);

worker.on('failed', (job, err) => {
  console.error(`[vendor:async] Job ${job?.id} failed:`, err.message);
});

console.log(`[vendor:async] Worker listening on queue "${QUEUE_NAME}" (Redis: ${REDIS_URL})`);
console.log(`[vendor:async] Will call back to: ${KIOSK_WEBHOOK_URL}`);

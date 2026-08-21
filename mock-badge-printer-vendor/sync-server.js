'use strict';

/**
 * MOCK BADGE-PRINTER VENDOR — SYNCHRONOUS MODE (Day 3 / original spec)
 * ---------------------------------------------------------------------
 * Simulates Solstice's real badge-printer vendor's synchronous REST
 * API. The kiosk calls POST /print and BLOCKS until this responds
 * with success/failure — mirroring the real vendor's (soon to be
 * deprecated) behavior.
 *
 * ⚠️ THIS FILE REPRESENTS THE API BEING KILLED ON DAY 4.
 * It's kept in the repo after the pivot only as a historical
 * reference — the kiosk stops calling it once the async rebuild
 * ships. See mock-badge-printer-vendor/async-worker.js for its
 * replacement.
 * ---------------------------------------------------------------------
 */

const express = require('express');
const app = express();
app.use(express.json());

const PORT = process.env.VENDOR_PORT || 5000;

// Simulate real print hardware latency (1-2.5s).
function simulatePrintDelay() {
  return 1000 + Math.random() * 1500;
}

app.post('/print', (req, res) => {
  const { attendeeId, name } = req.body;
  if (!attendeeId || !name) {
    return res.status(400).json({ error: 'attendeeId and name are required' });
  }

  console.log(`[vendor:sync] Printing badge for ${name} (${attendeeId})...`);

  setTimeout(() => {
    const printJobId = `job_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    console.log(`[vendor:sync] Print complete: ${printJobId}`);
    res.json({ status: 'success', printJobId, attendeeId });
  }, simulatePrintDelay());
});

app.listen(PORT, () => {
  console.log(`[vendor:sync] Mock badge-printer vendor (SYNC) listening on http://localhost:${PORT}`);
  console.log(`  POST /print  { attendeeId, name }  — blocks until print "completes"`);
});

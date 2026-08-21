'use strict';

const BASE_URL = 'http://localhost:3000';

const attendees = [
  { attendeeId: 'ATT-101', name: 'Sofia Reyes' },
  { attendeeId: 'ATT-102', name: 'Kwame Mensah' },
  { attendeeId: 'ATT-103', name: 'Yuki Tanaka' },
];

async function checkin(attendeeId, name) {
  const res = await fetch(`${BASE_URL}/checkin/${attendeeId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  return { httpStatus: res.status, body: await res.json() };
}

async function getStatus(attendeeId) {
  const res = await fetch(`${BASE_URL}/checkin/${attendeeId}`);
  return { httpStatus: res.status, body: await res.json() };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function pollUntilCheckedIn(attendeeId, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const { body } = await getStatus(attendeeId);
    if (body.status === 'checked_in') return body;
    await sleep(300);
  }
  throw new Error(`Timed out waiting for ${attendeeId} to check in`);
}

async function main() {
  console.log('=== TEST: 3 unique attendee scans (async — should return "pending" immediately) ===\n');

  for (const a of attendees) {
    const start = Date.now();
    const result = await checkin(a.attendeeId, a.name);
    const elapsed = Date.now() - start;
    console.log(`${a.name} (${a.attendeeId}) — HTTP ${result.httpStatus} — ${elapsed}ms (should be fast, not blocking)`);
    console.log('  ', result.body);
  }

  console.log('\n=== TEST: duplicate scan WHILE PENDING (must be rejected, no 2nd job) ===\n');
  const dupWhilePending = await checkin(attendees[0].attendeeId, attendees[0].name);
  console.log(`Duplicate (pending) scan — HTTP ${dupWhilePending.httpStatus}`);
  console.log('  ', dupWhilePending.body);
  const pendingDupPassed =
    dupWhilePending.httpStatus === 409 && dupWhilePending.body.status === 'already_pending';
  console.log(`Pending-duplicate protection: ${pendingDupPassed ? 'PASS' : 'FAIL'}`);

  console.log('\n=== Waiting for webhook confirmations to arrive... ===\n');
  const confirmed = await Promise.all(attendees.map((a) => pollUntilCheckedIn(a.attendeeId)));
  confirmed.forEach((record, i) => {
    console.log(`${attendees[i].name} confirmed checked_in at ${record.checkedInAt} (job ${record.printJobId})`);
  });

  console.log('\n=== TEST: duplicate scan AFTER CHECKED IN (must be rejected, no reprint) ===\n');
  const dupAfterCheckedIn = await checkin(attendees[0].attendeeId, attendees[0].name);
  console.log(`Duplicate (checked-in) scan — HTTP ${dupAfterCheckedIn.httpStatus}`);
  console.log('  ', dupAfterCheckedIn.body);
  const checkedInDupPassed =
    dupAfterCheckedIn.httpStatus === 409 && dupAfterCheckedIn.body.status === 'already_checked_in';
  console.log(`Checked-in-duplicate protection: ${checkedInDupPassed ? 'PASS' : 'FAIL'}`);

  console.log('\n=== TEST: stale/out-of-order webhook confirmation (must be ignored, not error) ===\n');
  // Simulate a late/duplicate confirmation for a job that's already superseded
  // by manually re-sending a webhook with a stale printJobId for ATT-101.
  const crypto = require('crypto');
  const staleSecret = 'solstice_webhook_secret_v1';
  const stalePayload = JSON.stringify({
    attendeeId: attendees[0].attendeeId,
    printJobId: 'job_stale_0000_000',
    status: 'success',
    completedAt: new Date().toISOString(),
  });
  const staleSig = crypto.createHmac('sha256', staleSecret).update(stalePayload).digest('hex');

  const staleRes = await fetch(`${BASE_URL}/webhooks/print-complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Signature': staleSig },
    body: stalePayload,
  });
  const staleBody = await staleRes.json();
  console.log(`Stale webhook confirmation — HTTP ${staleRes.status}`);
  console.log('  ', staleBody);
  const stalePassed = staleRes.status === 200 && staleBody.applied === false;
  console.log(`Stale-confirmation handling: ${stalePassed ? 'PASS' : 'FAIL'}`);

  console.log('\n=== SUMMARY ===');
  console.log(`Pending-duplicate protection:   ${pendingDupPassed ? 'PASS' : 'FAIL'}`);
  console.log(`Checked-in-duplicate protection: ${checkedInDupPassed ? 'PASS' : 'FAIL'}`);
  console.log(`Stale-confirmation handling:     ${stalePassed ? 'PASS' : 'FAIL'}`);
}

main().catch((err) => {
  console.error('Test error:', err.message);
  process.exit(1);
});

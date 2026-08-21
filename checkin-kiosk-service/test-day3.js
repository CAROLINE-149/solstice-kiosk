'use strict';

const BASE_URL = 'http://localhost:3000';

const attendees = [
  { attendeeId: 'ATT-001', name: 'Amara Okafor' },
  { attendeeId: 'ATT-002', name: 'Liam Chen' },
  { attendeeId: 'ATT-003', name: 'Priya Nair' },
];

async function checkin(attendeeId, name) {
  const res = await fetch(`${BASE_URL}/checkin/${attendeeId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  const body = await res.json();
  return { httpStatus: res.status, body };
}

async function main() {
  console.log('=== TEST: 3 unique attendee check-ins (synchronous) ===\n');

  for (const a of attendees) {
    const start = Date.now();
    const result = await checkin(a.attendeeId, a.name);
    const elapsed = Date.now() - start;
    console.log(`${a.name} (${a.attendeeId}) — HTTP ${result.httpStatus} — ${elapsed}ms`);
    console.log('  ', result.body);
  }

  console.log('\n=== TEST: duplicate scan of ATT-001 (must NOT reprint) ===\n');
  const dup = await checkin(attendees[0].attendeeId, attendees[0].name);
  console.log(`Duplicate scan — HTTP ${dup.httpStatus}`);
  console.log('  ', dup.body);

  const passed = dup.httpStatus === 409 && dup.body.status === 'already_checked_in';
  console.log(`\nDuplicate protection: ${passed ? 'PASS' : 'FAIL'}`);
}

main().catch((err) => {
  console.error('Test error:', err.message);
  process.exit(1);
});

'use strict';

const store = require('./checkinStore');
const server = require('./server');

async function main() {
  await store.connect();
  server.start();
}

process.on('SIGINT', async () => {
  console.log('\nShutting down...');
  await store.disconnect();
  process.exit(0);
});

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});

'use strict';

module.exports = {
  PORT: process.env.PORT || 3000,
  REDIS_URL: process.env.REDIS_URL || 'redis://localhost:6379',

  // Day 3 (sync) — direct REST call to the vendor.
  VENDOR_SYNC_URL: process.env.VENDOR_SYNC_URL || 'http://localhost:5000',

  // Day 4 (async) — vendor's message queue + our webhook.
  PRINT_QUEUE_NAME: 'vendor-print-queue',
  WEBHOOK_SECRET: process.env.WEBHOOK_SECRET || 'solstice_webhook_secret_v1',

  CHECKIN_KEY_PREFIX: 'checkin:',
};

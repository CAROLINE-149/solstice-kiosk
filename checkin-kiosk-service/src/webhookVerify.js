'use strict';

/**
 * WEBHOOK VERIFICATION (Day 4 / post-pivot)
 * ---------------------------------------------------------------------
 * Verifies that print-completion callbacks actually came from the
 * vendor, not an attacker who discovered the endpoint. Same pattern
 * as the Assignment 1 webhook-verification recon: HMAC-SHA256 over the
 * RAW request body, compared with a timing-safe check.
 * ---------------------------------------------------------------------
 */

const crypto = require('crypto');
const config = require('./config');

function verifySignature(rawBody, receivedSignatureHex) {
  const expectedHex = crypto
    .createHmac('sha256', config.WEBHOOK_SECRET)
    .update(rawBody)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const receivedBuf = Buffer.from(receivedSignatureHex || '', 'hex');

  if (expectedBuf.length !== receivedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

module.exports = { verifySignature };

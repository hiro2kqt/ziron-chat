import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectMongoWithRetry } from '../src/db/mongo.js';

// Regression: 2026-11-26 the bot started 6 s before mongod after a reboot;
// the single failed connect disabled email monitoring until the next restart.
test('connectMongoWithRetry keeps retrying until the connection succeeds', async () => {
  let calls = 0;
  const connect = async () => {
    calls++;
    if (calls < 3) throw new Error('connect ECONNREFUSED 127.0.0.1:27017');
  };
  await connectMongoWithRetry('mongodb://x', { connect, initialDelayMs: 1, maxDelayMs: 2 });
  assert.equal(calls, 3);
});

test('connectMongoWithRetry resolves immediately on first success', async () => {
  let calls = 0;
  await connectMongoWithRetry('mongodb://x', { connect: async () => { calls++; }, initialDelayMs: 1 });
  assert.equal(calls, 1);
});

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const source = fs.readFileSync(path.join(__dirname, '../official.js'), 'utf8');

function section(start, end) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first + start.length);
  assert.ok(first >= 0 && last > first, start);
  return source.slice(first, last);
}

test('expired review history request cannot overwrite a successful retry', async () => {
  const calls = [];
  const timers = new Map();
  let nextTimer = 0;
  const state = { user: { id: 'fixture' }, side: 'customer', venueReviewsMine: [] };
  const ctx = vm.createContext({
    state, accountLoadGeneration: 1, venueScopeGeneration: 1,
    sb: { rpc: () => new Promise(resolve => calls.push(resolve)) },
    setTimeout(callback, ms) {
      timers.set(++nextTimer, { callback, ms });
      return nextTimer;
    },
    clearTimeout(id) { timers.delete(id); }
  });
  vm.runInContext(section('function readWithDeadline(', '  async function marketingRPC') +
    section('async function venueReviewRPC(', '  function reviewScore('), ctx);
  const first = ctx.loadVenueMine();
  assert.equal(calls.length, 1);
  const [[id, deadline]] = timers;
  assert.equal(deadline.ms, 12000);
  timers.delete(id);
  deadline.callback();
  await first;
  assert.equal(state.venueReviewsMine, null);

  const retry = ctx.loadVenueMine();
  assert.equal(calls.length, 2);
  const recent = [{ visit_id: 'fixture-retry' }];
  calls[1]({ data: recent });
  await retry;
  assert.equal(state.venueReviewsMine, recent);
  calls[0]({ data: [{ visit_id: 'fixture-expired' }] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.venueReviewsMine, recent);
  assert.equal(timers.size, 0);
});

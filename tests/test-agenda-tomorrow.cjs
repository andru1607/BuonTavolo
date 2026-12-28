'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

async function tomorrowInPreview(timestamp, expected) {
  const app = { innerHTML: '', classList: { toggle() {} } };
  const handlers = {};
  const instant = Date.parse(timestamp);
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [instant])); }
    static now() { return instant; }
  }
  const context = vm.createContext({
    Date: Clock, URL, URLSearchParams, setTimeout() {}, clearTimeout() {},
    document: {
      getElementById(id) { return id === 'app' ? app : null; },
      addEventListener(name, handler) { handlers[name] = handler; }
    },
    location: { search: '?gd_preview=merchant', origin: 'https://gooddiner.it' },
    scrollTo() {}, GOODDINER_PUBLIC_CONFIG: {}
  });
  context.window = context;
  for (const file of ['qr-core.js', 'official.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
  }
  assert.equal(context.GD.client(), null);
  const click = action => handlers.click({
    preventDefault() {}, target: { closest: () => ({ dataset: { action } }) }
  });
  await click('bookings');
  await click('booking-agenda-tomorrow');
  const selectedDay = context.GD.state.bookingAgendaDay;
  // Render the correct day independently to catch a display-only regression.
  context.GD.state.bookingAgendaDay = expected;
  context.GD.render();
  const button = app.innerHTML.match(/<button\b[^>]*data-action="booking-agenda-tomorrow"[^>]*>/)?.[0];
  assert.ok(button, 'Tomorrow button is present');
  return {
    selectedDay,
    pressed: button.includes('aria-pressed="true"'),
    highlighted: /\bbtn-dark\b/.test(button)
  };
}

for (const [label, instant, expected] of [
  ['spring transition', '2026-03-28T22:30:00Z', '2026-03-29'],
  ['autumn transition', '2026-10-24T22:30:00Z', '2026-10-26'],
  ['year boundary', '2026-12-31T12:00:00Z', '2027-01-01']
]) {
  test(label, async () => assert.deepEqual(await tomorrowInPreview(instant, expected), {
    selectedDay: expected, pressed: true, highlighted: true
  }));
}

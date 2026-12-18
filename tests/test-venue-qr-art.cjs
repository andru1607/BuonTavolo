'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Resvg } = require('@resvg/resvg-js');
const jsQR = require('jsqr');
require('../qr-core.js');

const source = fs.readFileSync(path.join(__dirname, '../official.js'), 'utf8');
function section(start, end) {
  const offset = source.indexOf(start);
  const limit = source.indexOf(end, offset + start.length);
  assert.ok(offset >= 0 && limit > offset, 'Missing source section: ' + start);
  return source.slice(offset, limit);
}

const fixture = { id: '00000000-0000-4000-8000-000000000001', name: 'Locale di prova' };
const window = { GoodDinerQR: globalThis.GoodDinerQR, location: { origin: 'https://gooddiner.it' } };
const app = vm.runInNewContext([
  section('const marketingFormats=', ';') + ';',
  section('function marketingLink(', '  const marketingCaption'),
  section('const marketingWatermarkPaths=', '  const marketingTabs'),
  section('function restaurantQRId(', '\n  '),
  '({marketingArt, restaurantQRId})',
].join('\n'), { window, state: {}, URL });

function decodeArtwork(venue, format, width, crop = false) {
  const svg = app.marketingArt(venue, format);
  const image = new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render();
  let pixels = new Uint8ClampedArray(image.pixels);
  let frameWidth = image.width;
  let frameHeight = image.height;
  if (crop) {
    // At native resolution the nested QR's SVG bounds are pixel coordinates.
    const bounds = svg.match(/<svg x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" xmlns=/);
    assert.ok(bounds, 'Missing QR frame');
    const [x, y, w, h] = bounds.slice(1).map(Number);
    const frame = new Uint8ClampedArray(w * h * 4);
    for (let row = 0; row < h; row++) {
      const start = ((y + row) * image.width + x) * 4;
      frame.set(pixels.subarray(start, start + w * 4), row * w * 4);
    }
    pixels = frame;
    frameWidth = w;
    frameHeight = h;
  }
  const result = jsQR(pixels, frameWidth, frameHeight);
  assert.ok(result, 'Unreadable ' + format + ' at width ' + width);
  return result.data;
}

for (const origin of ['https://gooddiner.it', 'https://www.gooddiner.it']) {
  for (const width of [600, 1080]) {
    test('Flyer ' + origin + ' at ' + width + ' px', () => {
      window.location.origin = origin;
      const link = decodeArtwork(fixture, 'flyer', width);
      assert.equal(app.restaurantQRId(link), fixture.id);
      assert.equal(new URL(link).origin, origin);
    });
  }
  for (const crop of [false, true]) test('Instagram ' + origin + (crop ? ' QR frame' : ' full image'), () => {
    window.location.origin = origin;
    const link = decodeArtwork(fixture, 'instagram', 1080, crop);
    assert.equal(new URL(link).searchParams.get('gd_source'), 'social');
    assert.equal(app.restaurantQRId(link), null);
  });
}
test('Preview flyer excluded from check-in', () => {
  const demo = decodeArtwork({ ...fixture, id: 'preview-only-venue' }, 'flyer', 600);
  assert.equal(demo, 'GOODDINER-DEMO-NON-VALIDO');
  assert.equal(app.restaurantQRId(demo), null);
});

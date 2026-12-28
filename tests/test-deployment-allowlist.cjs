'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {stage, publicFiles, allowedApi} = require('../build-public.cjs');
const root = path.join(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-public-stage-'));
function tree(dir, prefix='') {
  return fs.readdirSync(dir, {withFileTypes:true}).flatMap(e => {
    const p = prefix + e.name;
    return e.isDirectory() ? tree(path.join(dir,e.name),p+'/') : [p];
  });
}
try {
  const config = JSON.parse(fs.readFileSync(path.join(root,'vercel.json'),'utf8'));
  assert.equal(config.buildCommand,'node build-public.cjs');
  assert.equal(config.outputDirectory,'dist');
  const output = path.join(temp,'public');
  stage(root, output);
  assert.deepEqual(tree(output).sort(), [...publicFiles].sort());
  assert.equal(new Set(publicFiles).size, publicFiles.length);
  for(const p of publicFiles) assert.deepEqual(fs.readFileSync(path.join(output,p)), fs.readFileSync(path.join(root,p)),p);
  for(const p of ['index.html','official.js','official.css','sw.js','manifest.webmanifest','icons/icon-192.png','icons/welcome-restaurant.webp','icons/editions/italia-icons-golden-brew-minimal.jpg','studio/index.html','studio/studio.js']) assert.ok(fs.existsSync(path.join(output,p)),p);
  for(const p of ['database/README.md','database/schema.sql','tests/test-http-headers.cjs','docs/launch-privacy-security-review.md','scripts/live-smoke.mjs','README.md','package.json','vercel.json','studio/vercel.json','.env','credentials.json','build-public.cjs','api/moderation-guide.js','unexpected.js','icons/internal.txt','studio/notes.txt']) assert.ok(!fs.existsSync(path.join(output,p)),p);
  assert.deepEqual(allowedApi,['moderation-guide.js']);
  // Prove fail-closed behavior on a synthetic unexpected API file, before copying.
  const fixture = path.join(temp,'fixture'); fs.mkdirSync(fixture); fs.mkdirSync(path.join(fixture,'api'));
  fs.writeFileSync(path.join(fixture,'api','moderation-guide.js'),'fixture');
  fs.writeFileSync(path.join(fixture,'api','unexpected.js'),'fixture');
  const denied = path.join(temp,'denied');
  assert.throws(()=>stage(fixture,denied),/Unapproved API input/);
  assert.ok(!fs.existsSync(denied));
  console.log('PASS deployment staging: '+publicFiles.length+' byte-identical public assets and fail-closed API guard');
} finally { fs.rmSync(temp,{recursive:true,force:true}); }

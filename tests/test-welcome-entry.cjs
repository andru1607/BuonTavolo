'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),vm=require('node:vm');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const code=read('official.js'),start=code.indexOf('  function landing(){'),end=code.indexOf('  function authView(){',start);
assert.ok(start>=0&&end>start);
for(const registrationEnabled of [true,false]){
 const render=vm.runInNewContext(code.slice(start,end)+';landing()', {registrationEnabled,button:(label,action,cls)=>'<button data-action="'+action+'" class="'+cls+'">'+label+'</button>',svg:()=>'<svg></svg>',notice:(s)=>'<p>'+s+'</p>'});
 assert.match(render,/Benvenuto/);assert.match(render,/La tua prossima esperienza inizia qui/);assert.equal((render.match(/data-action="signin"/g)||[]).length,1);assert.equal((render.match(/data-action="signup"/g)||[]).length,registrationEnabled?1:0);
 assert.match(render,/href="\/scopri.html"/);assert.match(render,/href="\/business.html"/);assert.match(render,/Il rispetto è reciproco/);assert.doesNotMatch(render,/gd-install-button|hero-actions|landing-pass/);
 if(!registrationEnabled)assert.match(render,/Registrazioni temporaneamente chiuse/);
}
assert.match(code,/!logged&&main\.startsWith\('<section class="gd-entry"'\)/);
assert.match(read('index.html'),/href="\/welcome-entry.css"/);const css=read('welcome-entry.css');assert.match(css,/prefers-reduced-motion/);assert.match(css,/\.gd-entry-site>\.topbar/);assert.match(css,/welcome-restaurant\.webp/);const image=fs.readFileSync(path.join(__dirname,'..','icons','welcome-restaurant.webp'));assert.equal(image.subarray(0,4).toString(),'RIFF');assert.equal(image.subarray(8,12).toString(),'WEBP');assert.equal(image.readUInt32LE(4)+8,image.length);
console.log('PASS guest entry: registration gate, exact CTA counts, links, scoped CSS, local WebP');

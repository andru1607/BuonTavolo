'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const h=fs.readFileSync('scopri.html','utf8');
assert.match(h,/index,follow/);assert.match(h,/rel="canonical" href="https:\/\/www\.gooddiner\.it\/scopri\.html"/);assert.match(h,/Il rispetto è reciproco\./);assert.match(h,/class="btn dark signature-register" href="\/"/);assert.match(h,/prenota un tavolo dove disponibile/);assert.match(h,/data-gd-install/);assert.doesNotMatch(h,/gd-web-analytics\.js/);assert.match(h,/programma premi è in revisione/);assert.doesNotMatch(h,/collezion|edizion[ei]|Concept privato|scopri-signature\.html/i);assert.doesNotMatch(h,/<iframe|<script(?![^>]*\bsrc=)[^>]*>|\son(?:click|load)=/i);
for(const p of ['cinema.css','signature.css','signature-refined.css','cinema.js','icons/motion-food.jpg','icons/cinema-table.jpg'])assert.ok(fs.existsSync(p),p);
console.log('PASS Signature public landing');
/* Privacy regression: the public pages must not bootstrap optional analytics. */
for(const p of ['index.html','scopri.html','business.html','guida-ristoranti.html','account.html']){
 const html=fs.readFileSync(p,'utf8');
 assert.doesNotMatch(html,/<script\b[^>]*(?:gd-web-analytics\.js|_vercel\/insights|googletagmanager|google-analytics|connect\.facebook\.net|analytics\.tiktok)/i,p);
}
const vm=require('node:vm');
const legacy=fs.readFileSync('gd-web-analytics.js','utf8');
const sandbox={};
for(const key of ['window','document','navigator','fetch','localStorage','sessionStorage','XMLHttpRequest','Image'])Object.defineProperty(sandbox,key,{get(){throw new Error('Legacy analytics attempted access: '+key);}});
vm.runInNewContext(legacy,sandbox,{timeout:1000});
for(const p of ['business.html','official.js']){
 const content=fs.readFileSync(p,'utf8');
 assert.match(content,/mailto:privacy@gooddiner\.it/,p);
 assert.doesNotMatch(content,/mailto:alexandrut04@gmail\.com/,p);
}
console.log('PASS optional analytics absent, legacy bootstrap inert, confirmed privacy mailbox');

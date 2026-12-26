'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const h=fs.readFileSync('scopri.html','utf8');
assert.match(h,/index,follow/);assert.match(h,/rel="canonical" href="https:\/\/www\.gooddiner\.it\/scopri\.html"/);assert.match(h,/Il rispetto è reciproco\./);assert.match(h,/class="btn dark signature-register" href="\/"/);assert.match(h,/prenota il tuo tavolo dove disponibile/);assert.match(h,/data-gd-install/);assert.match(h,/gd-web-analytics\.js/);assert.match(h,/programma premi è in revisione/);assert.doesNotMatch(h,/collezion|edizion[ei]|Concept privato|scopri-signature\.html/i);assert.doesNotMatch(h,/<iframe|<script(?![^>]*\bsrc=)[^>]*>|\son(?:click|load)=/i);
for(const p of ['cinema.css','signature.css','signature-refined.css','cinema.js','icons/motion-food.jpg','icons/cinema-table.jpg'])assert.ok(fs.existsSync(p),p);
console.log('PASS Signature public landing');
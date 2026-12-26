'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=x=>fs.readFileSync(path.join(__dirname,'..',x),'utf8');
const home=read('index.html');
const business=read('business.html');
const demo=read('demo.html');
const css=read('design-v2.css');
const demoCss=read('demo-design-v2.css');
const app=read('official.js');
const sw=read('sw.js');

for(const [page,markup] of [['official',home],['business',business]]){
 assert.match(markup,/<link rel="stylesheet" href="\/design-v2\.css">/,page+' must load shared design layer');
}
assert.match(home,/<body class="gooddiner-app">/);
assert.match(business,/class="business-body"/);
assert.match(demo,/<link rel="stylesheet" href="\/demo-design-v2\.css">/);
for(const selector of [
 '.gooddiner-app .mobile-nav','.gooddiner-app .pass-card',
 '.gooddiner-app .qr-space','.gooddiner-app .merchant-hero',
 '.gooddiner-app .stats','.gooddiner-app .client-banner',
 '.business-body .business-hero','.business-body .business-price-card'
])assert.ok(css.includes(selector),'missing design target: '+selector);
assert.match(css,/grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
assert.match(css,/:has\(>button:nth-child\(3\):last-child\)/);
assert.match(css,/env\(safe-area-inset-bottom\)/);
assert.match(css,/@media\(max-width:360px\)/);
assert.match(css,/@media\(prefers-reduced-motion:reduce\)/);
assert.match(demoCss,/\.v73-app \.mobile-bottom/);
assert.match(demoCss,/\.v73-app \.sidebar/);
assert.match(app,/const navIcons=\{merchant:'store',pass:'scan',bookings:merchant\?'calendar':'search',visits:'clock',reviews:'star',profile:'user'\}/);
assert.match(app,/\$\{navIcon\(s\)\}<span>\$\{label\}<\/span>/);
// Guest welcome is intentionally distinct from the indexable product guide.
assert.match(app,/<h1 id="gd-entry-title">Benvenuto<span>\.<\/span><\/h1>/);
assert.match(app,/<p class="gd-entry-slogan">Il rispetto è reciproco\.<\/p>/);
assert.match(home,/prenota dove disponibile e registra le visite con il DinerPass personale/);
assert.match(read("scopri.html"),/prenota un tavolo dove disponibile/);
assert.match(app,/Le valutazioni personali non sono attive durante il pilota/);
const cacheVersion=sw.match(/const CACHE='gooddiner-real-v(\d+)(?:-[a-z0-9-]+)?'/);assert.ok(cacheVersion&&Number(cacheVersion[1])>=106,'production cache version must not regress');
assert.match(sw,/'\/design-v2\.css'/);
assert.match(sw,/'\/demo-design-v2\.css'/);
const lines=css.split('\n').filter(x=>!x.trim().startsWith('/*'));
const hexVar=name=>{
 const m=css.match(new RegExp('--'+name+':(#[0-9a-fA-F]{6})'));
 assert.ok(m,'missing hex theme color: '+name);return m[1];
};
function luminance(hex){
 const channels=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255)
  .map(v=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4));
 return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722;
}
const contrast=(a,b)=>{
 const x=luminance(hexVar(a)),y=luminance(hexVar(b));
 return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
};
for(const [a,b] of [['ink','paper'],['teal','paper'],['muted','paper'],['paper','teal']]){
 assert.ok(contrast(a,b)>=4.5,a+' on '+b+' has insufficient WCAG AA contrast: '+contrast(a,b));
}
assert.equal(css.split('{').length-1,css.split('}').length-1,'main design CSS braces unbalanced');
assert.equal(demoCss.split('{').length-1,demoCss.split('}').length-1,'demo design CSS braces unbalanced');
console.log('PASS: design 2.0 pages, iPhone tabs, QR/dashboard styles, cache and readable palette');

const approved=css.split('/* GoodDiner 2.0')[1];assert.ok(approved,'approved unified design missing');const [flat,premium]=approved.split('/* GoodDiner premium depth');assert.doesNotMatch(flat,/gradient\(/,'base identity remains unchanged');assert.ok(premium,'approved premium depth missing');assert.match(premium,/linear-gradient/);assert.match(premium,/object-fit:contain;filter:none/);assert.match(approved,/--plum:#421C39/);assert.match(approved,/min-height:48px/);assert.match(approved,/min-height:60px/);assert.match(approved,/prefers-reduced-motion/);assert.match(approved,/background-image:none/);
for(const bg of ['#E5D6EF','#F8DECF','#F0D6E2','#FAF7F5','#FFFFFF']){const a=luminance('#421C39'),b=luminance(bg);assert.ok((b+.05)/(a+.05)>=4.5,'plum contrast on '+bg);}
console.log('PASS: approved Plum & Pastel identity, flat surfaces, contrast and control sizing rules');

/* Visual direction must preserve real artwork and readable control colors. */
const visual=css.split('/* GoodDiner Visual Direction · 19 Dec 2026')[1];
assert.ok(visual,'missing new visual direction');
for(const selector of ['.gd-customer-home .client-banner','.gd-home-priority','.gd-explore-photo','.gd-home-discovery','.gd-profile-identity','.gd-collection-overview','.gd-discovery-map','.gd-merchant-metrics','.gd-review-score','.gd-booking-confirmation','.form-card','.mobile-nav','.business-body .business-hero'])assert.ok(visual.includes(selector),selector);
assert.doesNotMatch(visual,/url\s*\(/i,'no external or fabricated image sources added');
assert.doesNotMatch(visual,/\.gd-edition-art\s*\{/,'original DinerPass artwork styling preserved');
for(const [fg,bg] of [['#fff','#421C39'],['#fff','#65356F'],['#625361','#ede1f4'],['#421C39','#e8d7f0'],['#625361','#fcf9fe']]){
 const norm=x=>x==='#fff'?'#ffffff':x,a=luminance(norm(fg)),b=luminance(norm(bg));assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,fg+' on '+bg);
}
const studioStyle=read('studio/style.css'),publicStyle=read('install.css');
assert.ok(studioStyle.includes('GoodDiner visual direction · 19 Dec 2026')&&publicStyle.includes('GoodDiner visual direction · public introduction'));
for(const [name,style] of [['Studio',studioStyle],['Public',publicStyle]])assert.equal(style.split('{').length,style.split('}').length,name+' CSS braces');
console.log('PASS: consumer and professional visual hierarchy, contrast, original artwork, no new image sources');

const hospitality=css.split('/* GoodDiner hospitality flow')[1];assert.ok(hospitality,'hospitality layout');for(const selector of ['.gd-venue-editorial-header','.gd-venue-reservation-panel','.gd-booking-stage','.gd-booking-ticket','.gd-ticket-facts'])assert.ok(hospitality.includes(selector),selector);assert.doesNotMatch(hospitality,/url\s*\(/i);console.log('PASS: venue editorial layout and booking stages');

const journal=css.split('/* GoodDiner activity & service design')[1];assert.ok(journal,'activity and service layout');for(const selector of ['.gd-activity-editorial','.gd-activity-four','.gd-visit-record-identity','.gd-personal-review-metrics','.gd-manager-editorial','.gd-service-date-heading','.gd-room-metrics','.gd-room-table-symbol'])assert.ok(journal.includes(selector),selector);assert.doesNotMatch(journal,/url\s*\(/i);console.log('PASS: activity journal, service and digital room design');

const coherence=css.split('/* GoodDiner final coherence pass')[1];assert.ok(coherence,'final shared layout');for(const selector of ['.gd-notice-editorial','.gd-notice-inbox','.gd-notice-group','.gd-collection-editorial','.gd-collection-library','.gd-edition-caption','.gd-settings-tabs','.gd-settings-account','.gd-settings-privacy'])assert.ok(coherence.includes(selector),selector);assert.doesNotMatch(coherence,/url\s*\(/i);assert.doesNotMatch(coherence,/\.gd-edition-art\s*\{/);console.log('PASS: inbox, original DinerPass collection and settings coherence');

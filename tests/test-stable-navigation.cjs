'use strict';
async function run(source,baseCSS,css){
const passed=[],check=(v,m)=>{if(!v)throw Error(m);passed.push(m)};
const anchor="return {init,render,state,client:()=>sb,setView,resetScanner,version:'1.0'};";
if(!source.includes(anchor))throw Error('controller anchor');
const h=source.replace(anchor,"return {init,render,state,client:()=>sb,setView,resetScanner,version:'1.0',openBookings,busy,events,setMock:x=>{sb=x}};").replace(/GD\.init\(\);\s*$/,'');
const classes=new Set(),attrs={},timers=new Map(),handlers={};let counter=0;
const app={innerHTML:'',classList:{toggle:(k,on)=>on?classes.add(k):classes.delete(k)},setAttribute:(k,v)=>attrs[k]=v},toast={textContent:''},doc={getElementById:id=>id==='app'?app:id==='toast'?toast:null,addEventListener:(n,fn)=>handlers[n]=fn};
const win={location:{search:'',origin:'https://www.gooddiner.it'},GOODDINER_PUBLIC_CONFIG:{personalReviewsEnabled:true},GoodDinerAuthUX:{emailConfirmed:()=>true},scrollTo(){}};
new Function('window','document','setTimeout','clearTimeout',h)(win,doc,(fn,ms)=>{const id=++counter;timers.set(id,{fn,ms});return id},id=>timers.delete(id));
const gd=win.GD,st=gd.state;
check(/\.loading\{pointer-events:none\}/.test(baseCSS)&&!baseCSS.includes('.loading{opacity:'),'base global fade removed');
check(css.includes('#app.loading{opacity:1;pointer-events:none;filter:none}')&&css.includes('#app .site-view{animation:none}'),'stable opaque shell and no page entrance animation');
gd.busy(true);check(st.busy&&classes.has('loading')&&attrs['aria-busy']==='true'&&!classes.has('gd-loading-slow'),'immediate lock without visual indicator');
gd.busy(false);check(!st.busy&&!classes.has('loading')&&attrs['aria-busy']==='false'&&timers.size===0,'quick operation clears timer without flash');
gd.busy(true);const slow=[...timers.values()].find(x=>x.ms===350);check(!!slow,'slow indicator delayed');slow.fn();check(classes.has('gd-loading-slow'),'slow request visible locally');gd.busy(false);check(!classes.has('gd-loading-slow')&&!classes.has('loading'),'slow indicator removed');
check(css.includes('.topbar::after{content:"";position:absolute;bottom:0;left:0;right:0;height:3px'),'indicator confined to header');
for(const merchant of [false,true]){const v={id:'v1',name:'Locale A',city:'Verona',owner_id:'m1',verified_at:'2026-01-01'},uid=merchant?'m1':'c1';Object.assign(st,{user:{id:uid,email:'demo@example.invalid',email_confirmed_at:'2026-01-01'},profile:{id:uid,nickname:'Demo',customer_code:'GD-A'},side:merchant?'merchant':'customer',section:'visits',view:'app',restaurants:[v],merchantLicense:{is_usable:true},visits:[{id:'vst',restaurant_id:'v1',customer_id:'c1',guest_nickname:'Demo',guest_code:'GD-A',visited_on:'2026-12-03',status:'confirmed'}]});gd.render();check(app.innerHTML.includes('gd-visit-filter-card')&&app.innerHTML.includes('gd-visit-filter-grid'),'scoped filters '+st.side);let release;gd.setMock({rpc:()=>new Promise(r=>release=r)});const before=app.innerHTML;const pending=gd.openBookings(merchant);check(st.busy&&classes.has('loading')&&app.innerHTML===before,'pending request keeps prior screen '+st.side);release({error:{message:'OFFLINE'}});try{await pending;throw Error('expected rejection')}catch(error){if(error.message==='expected rejection')throw error}check(!st.busy&&!classes.has('loading')&&!classes.has('gd-loading-slow'),'failed request clears lock '+st.side);}
check(css.includes('gd-visit-filter-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))')&&css.includes('gd-visit-filter-grid{grid-template-columns:minmax(0,1fr)}')&&css.includes('-webkit-min-logical-width:0'),'date input bounded and stacked on narrow screens');
check(source.includes("rows.length===1?'visita caricata':'visite caricate'"),'correct singular count');
return passed;}
module.exports=run;
if(require.main===module){const fs=require('node:fs'),path=require('node:path'),read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');run(read('official.js'),read('official.css'),read('design-v2.css')).then(rows=>rows.forEach(row=>console.log('PASS '+row))).catch(error=>{console.error(error);process.exitCode=1;});}

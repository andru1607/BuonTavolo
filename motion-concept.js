(()=>{'use strict';
const q=s=>document.querySelector(s),root=document.documentElement,clamp=x=>Math.min(1,Math.max(0,x)),mix=(a,b,t)=>a+(b-a)*t,ease=t=>{t=clamp(t);return t*t*(3-2*t)},range=(t,a,b)=>clamp((t-a)/(b-a));
const hero=q('.hero'),photo=q('.photo-scene'),story=q('.story'),stage=q('.story-stage'),chapters=[...document.querySelectorAll('.chapter')],pass=q('.pass-scene'),business=q('.business'),final=q('.final'),control=q('.motion-control');
const reduced=matchMedia('(prefers-reduced-motion: reduce)'),mobile=matchMedia('(max-width:850px)');
const labels=['Esplora i locali','Scegli il tuo tavolo','Prenotazione demo confermata'];
const steps=[...document.querySelectorAll('.scene-steps a')],navLinks=[...document.querySelectorAll('.chapter-nav a')],rows=[...document.querySelectorAll('.agenda-line')];
let pending=false,active=-1,paused=false,sceneFrame=0;
function set(el,key,value){el.style.setProperty(key,String(value))}
function vars(el,map){for(const [k,v] of Object.entries(map))set(el,'--'+k,v)}
function scene(index,motion){if(index===active)return;active=index;stage.dataset.scene=String(index);q('.stage-number').textContent='0'+(index+1)+' / 03';q('.stage-status').textContent=labels[index];q('.scene-index').textContent='0'+(index+1);steps.forEach((a,i)=>i===index?a.setAttribute('aria-current','step'):a.removeAttribute('aria-current'));stage.classList.remove('scene-enter');cancelAnimationFrame(sceneFrame);if(motion)sceneFrame=requestAnimationFrame(()=>stage.classList.add('scene-enter'))}
function update(){pending=false;const h=innerHeight,nav=q('.nav').getBoundingClientRect().height,hr=hero.getBoundingClientRect(),pr=photo.getBoundingClientRect(),sr=story.getBoundingClientRect(),fr=pass.getBoundingClientRect(),br=business.getBoundingClientRect(),er=final.getBoundingClientRect(),stageRect=stage.getBoundingClientRect(),rects=chapters.map(c=>c.getBoundingClientRect());const motion=!reduced.matches&&!paused,m=mobile.matches;
const line=m?Math.min(h-32,Math.max(stageRect.bottom+30,h*.76)):(nav+(h-nav)*.5);
let index=rects.findIndex(r=>r.bottom>line);if(index<0)index=rects.length-1;index=Math.max(0,index);scene(index,motion);
const r=rects[index],local=clamp((line-r.top)/Math.max(1,r.height));const total=clamp((index+local)/chapters.length);
vars(root,{'page-progress':clamp(scrollY/Math.max(1,root.scrollHeight-h))});
vars(stage,{'story-progress':total,'local':local});
const current=br.top<h*.45?'#business':fr.top<h*.45?'#dinerpass':sr.top<h*.45?'#come':'';navLinks.forEach(a=>a.getAttribute('href')===current?a.setAttribute('aria-current','location'):a.removeAttribute('aria-current'));
if(!motion)return;
const hp=clamp(-hr.top/Math.max(1,hr.height-nav)),pp=clamp((h-pr.top)/Math.max(1,h+pr.height)),enter=ease(range(pp,0,.4)),exit=ease(range(pp,.72,1)),ph=ease(range(pp,.12,.58));
vars(hero,{'hero-p':hp,'hero-copy-y':(-hp*32)+'px','hero-copy-opacity':1-hp*.22,'hero-art-y':(-hp*(m?35:100))+'px','hero-turn':(-hp*(m?8:18))+'deg','hero-roll':(-hp*6)+'deg','hero-scale':1+hp*.09,'hero-phone-scale':1.02+hp*.12,'hero-chip-x':hp*18+'px','hero-chip-y':(-hp*32)+'px','hero-chip-angle':(-6+hp*12)+'deg','hero-float-y':hp*28+'px','aura-x':hp*70+'px','aura-y':(-hp*80)+'px','aura-scale':1+hp*.22,'ribbon-angle':(-27+hp*27)+'deg','ribbon-y':hp*80+'px'});
vars(photo,{'photo-shift':mix(35,-70,pp)+'px','photo-scale':mix(1.03,1.2,pp),'curtain':1-enter,'photo-text-y':mix(44,-25,ph)+'px','photo-text-scale':mix(.92,1.035,ph),'photo-text-opacity':Math.max(.25,enter*(1-exit*.55)),'photo-title-y':mix(25,0,ph)+'px'});
const entry=ease(range(clamp((h-sr.top)/h),.05,.86)),angle=[-15,12,-4][index],offset=[-8,9,0][index],swing=Math.sin(local*Math.PI);
vars(stage,{'phone-x':(m?offset*.7:offset)+'px','phone-y':(mix(35,0,entry)-swing*(m?7:22))+'px','phone-turn':((angle+(local-.5)*18)*(m?.85:1))+'deg','phone-pitch':((1-local)*8-3)+'deg','phone-roll':((index===1?4:-5)+local*6)+'deg','phone-scale':mix(.84,1,entry)+swing*.045,'wave-turn':total*290+'deg','orbit-turn':total*130+'deg','orbit-scale':1+swing*.15,'index-shift':(-local*18)+'px','badge-x':(1-entry)*20+'px','badge-y':(-swing*22)+'px','badge-scale':mix(.85,1,entry),'badge-opacity':mix(.45,1,entry)});
chapters.forEach((chapter,i)=>{const a=rects[i],p=clamp((h-a.top)/(h*.65)),t=ease(p);vars(chapter,{'chapter-y':mix(26,0,t)+'px','chapter-label-y':mix(18,0,t)+'px','chapter-title-y':mix(48,0,t)+'px','chapter-opacity':mix(.55,1,t)})});
const fp=clamp((nav-fr.top)/Math.max(1,fr.height-(h-nav))),flip=ease(range(fp,0,.65)),scan=range(fp,.28,.7),confirm=ease(range(fp,.65,.94));
vars(pass,{'fan':fp,'pass-copy-y':(-fp*12)+'px','pass-y':mix(45,-8,flip)+'px','pass-pitch':mix(32,-2,flip)+'deg','pass-turn':mix(-38,8,flip)+'deg','pass-roll':mix(-12,3,flip)+'deg','pass-scale':mix(.78,1.045,flip),'ring-scale':.75+fp*.55,'ring-scale-2':.92+fp*.6,'ring-angle':fp*95+'deg','ring-angle-2':(-fp*85)+'deg','ring-opacity':.25+flip*.65,'sheen-x':mix(-55,65,scan)+'%','sheen-opacity':Math.sin(scan*Math.PI)*.9,'scan-y':mix(5,95,scan)+'%','scan-opacity':Math.sin(scan*Math.PI),'visit-y':mix(46,0,confirm)+'px','visit-opacity':confirm,'visit-scale':mix(.8,1,confirm),'visit-check':mix(.45,1,confirm)});
const bp=ease(range(clamp((h-br.top)/h),.05,.9));vars(business,{'business-p':bp,'agenda-x':mix(m?16:70,0,bp)+'px','agenda-y':mix(50,0,bp)+'px','agenda-turn':mix(-24,0,bp)+'deg','agenda-scale':mix(.87,1,bp),'agenda-sheen':mix(-100,110,bp)+'%'});
rows.forEach((row,i)=>{const p=ease(range(bp,.12+i*.13,.68+i*.1));vars(row,{'row-x':mix(30,0,p)+'px','row-opacity':mix(.35,1,p)})});
const ep=ease(range(clamp((h-er.top)/h),0,.87));vars(final,{'final-p':ep,'final-logo-turn':mix(-100,0,ep)+'deg','final-logo-scale':mix(.45,1,ep),'final-ring-scale':mix(.45,1.65,ep),'final-ring-opacity':mix(.85,.08,ep),'final-title-y':mix(48,0,ep)+'px','final-title-scale':mix(.88,1,ep),'final-aura-scale':mix(.65,1.3,ep)});
}
function schedule(){if(!pending){pending=true;requestAnimationFrame(update)}}
function applyMotion(){root.classList.toggle('motion-paused',paused||reduced.matches);control.hidden=reduced.matches;control.setAttribute('aria-pressed',String(paused));q('.motion-control-label').textContent=paused?'Riattiva animazioni':'Riduci animazioni';if(paused||reduced.matches){stage.classList.remove('scene-enter');cancelAnimationFrame(sceneFrame)}schedule()}
control.addEventListener('click',()=>{paused=!paused;applyMotion()});
root.classList.add('motion-ready');addEventListener('scroll',schedule,{passive:true});addEventListener('resize',schedule,{passive:true});reduced.addEventListener?.('change',applyMotion);mobile.addEventListener?.('change',schedule);applyMotion();
})();
(()=>{'use strict';
const stage=document.querySelector('.film-stage'),button=document.querySelector('.film-play'),label=document.querySelector('.film-label'),count=document.querySelector('.film-count'),marks=[...document.querySelectorAll('.film-timeline i')],control=document.querySelector('.motion-control');
if(!stage||!button)return;
const reduced=matchMedia('(prefers-reduced-motion: reduce)'),names=['Scopri.','Prenota.','Vivi.','DinerPass.'];
let active=0,timer=null,playing=false,visible=false,autoStarted=false;
const manual=()=>reduced.matches||document.documentElement.classList.contains('motion-paused');
const show=n=>{active=n;stage.dataset.film=String(n);label.textContent=names[n];count.textContent='0'+(n+1)+' / 04';marks.forEach((m,i)=>m.classList.toggle('active',i===n))};
function stop(){if(timer!==null)clearTimeout(timer);timer=null;playing=false;button.textContent=manual()?'Cambia schermata →':'Riproduci demo ▶'}
function play(){stop();if(!visible||document.hidden||manual())return;autoStarted=true;show(0);playing=true;button.textContent='Ferma demo Ⅱ';const tick=()=>{if(!playing)return;if(active===3){stop();return}show(active+1);timer=setTimeout(tick,2200)};timer=setTimeout(tick,2200)}
function maybeStart(){if(!autoStarted&&visible&&!document.hidden&&!manual())play()}
button.hidden=false;button.addEventListener('click',()=>{if(playing)stop();else if(manual())show((active+1)%4);else play()});
control?.addEventListener('click',()=>{if(manual())stop();else{stop();maybeStart()}});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();else maybeStart()});
reduced.addEventListener?.('change',()=>{stop();maybeStart()});
show(0);stop();
if('IntersectionObserver' in window)new IntersectionObserver(es=>{visible=es[0].isIntersecting;if(!visible)stop();else maybeStart()},{threshold:.1}).observe(stage);else{visible=true;maybeStart()}
})();
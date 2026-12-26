(()=>{'use strict';
const q=s=>document.querySelector(s),root=document.documentElement,clamp=x=>Math.min(1,Math.max(0,x));
const hero=q('.hero'),photo=q('.photo-scene'),story=q('.story'),stage=q('.story-stage'),chapters=[...document.querySelectorAll('.chapter')],pass=q('.pass-scene'),business=q('.business'),final=q('.final');
const reduced=matchMedia('(prefers-reduced-motion: reduce)'),mobile=matchMedia('(max-width:850px)');
const labels=['Esplora i locali','Scegli il tuo tavolo','Prenotazione demo confermata'];
const steps=[...document.querySelectorAll('.scene-steps a')],navLinks=[...document.querySelectorAll('.chapter-nav a')];
let pending=false,active=-1;
function set(el,key,value){el.style.setProperty(key,String(value))}
function scene(index){if(index===active)return;active=index;stage.dataset.scene=String(index);q('.stage-number').textContent='0'+(index+1)+' / 03';q('.stage-status').textContent=labels[index];q('.scene-index').textContent='0'+(index+1);steps.forEach((a,i)=>i===index?a.setAttribute('aria-current','step'):a.removeAttribute('aria-current'))}
function update(){pending=false;const h=innerHeight,nav=q('.nav').getBoundingClientRect().height,hr=hero.getBoundingClientRect(),pr=photo.getBoundingClientRect(),sr=story.getBoundingClientRect(),fr=pass.getBoundingClientRect(),br=business.getBoundingClientRect(),er=final.getBoundingClientRect();const motion=!reduced.matches;
set(root,'--page-progress',clamp(scrollY/Math.max(1,root.scrollHeight-h)));
set(hero,'--hero-p',motion?clamp(-hr.top/hr.height):0);
set(photo,'--photo-p',motion?clamp((h-pr.top)/(h+pr.height)):0);
const stageRect=stage.getBoundingClientRect(),line=mobile.matches?Math.min(h-40,Math.max(stageRect.bottom+40,h*.77)):(nav+(h-nav)*.5);
const rects=chapters.map(c=>c.getBoundingClientRect());let index=rects.findIndex(r=>r.bottom>line);if(index<0)index=rects.length-1;index=Math.max(0,index);scene(index);
const r=rects[index],local=clamp((line-r.top)/r.height);set(stage,'--local',motion?local:.5);set(stage,'--story-progress',clamp((index+local)/chapters.length));
set(pass,'--fan',motion?clamp((nav-fr.top)/Math.max(1,fr.height-(h-nav))):1);
set(business,'--business-p',motion?clamp((h-br.top)/(h*.75)):1);set(final,'--final-p',motion?clamp((h-er.top)/h):1);
const current=br.top<h*.45?'#business':fr.top<h*.45?'#dinerpass':sr.top<h*.45?'#come':'';navLinks.forEach(a=>a.getAttribute('href')===current?a.setAttribute('aria-current','location'):a.removeAttribute('aria-current'));
}
function schedule(){if(!pending){pending=true;requestAnimationFrame(update)}}
root.classList.add('motion-ready');addEventListener('scroll',schedule,{passive:true});addEventListener('resize',schedule,{passive:true});reduced.addEventListener?.('change',schedule);mobile.addEventListener?.('change',schedule);schedule();
})();
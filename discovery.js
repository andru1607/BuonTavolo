/* Progressive enhancement: content is always visible, even without JavaScript. */
(()=>{'use strict';if(!('IntersectionObserver' in window)||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const observer=new IntersectionObserver(entries=>{for(const entry of entries){if(entry.isIntersecting){entry.target.classList.add('gd-seen');observer.unobserve(entry.target)}}},{threshold:.1});
 document.querySelectorAll('.gd-reveal').forEach(node=>observer.observe(node));
})();

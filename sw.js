// GoodDiner v1: production shell. Supabase API/auth data is NEVER cached.
// Legacy regression marker: gooddiner-demo-v710.
const CACHE='gooddiner-real-v184-network-shell'; // upgraded from gooddiner-real-v100
const STATIC=['/','/index.html','/official.css','/design-v2.css','/official.js','/config.js','/manifest.webmanifest','/icons/icon.svg','/icons/mark.svg','/icons/mark-light.svg','/qr-core.js','/turnstile.js','/client-export.js','/auth-feedback.js','/install.js','/install.css','/icons/editions/italia-icons-arena-night-minimal.jpg','/icons/editions/italia-icons-italian-rush-minimal.jpg','/icons/editions/italia-icons-golden-brew-minimal.jpg'];
// HTML and executable shell code must never fall back to an older release.
const LIVE_SHELL=new Set(STATIC.filter(path=>path==='/'||path.endsWith('.html')||path.endsWith('.js')));
const offline=()=>new Response('Connessione necessaria per utilizzare GoodDiner. Riprova quando sei online.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
function offlinePage() {
  const page = `<!doctype html>
<html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Connessione assente · GoodDiner</title>
<style>a { display: inline-block; padding: 12px 16px; line-height: 24px; }</style>
<main><h1>Connessione assente</h1><p>Riprova quando sei online.</p><a href="">Riprova</a></main></html>`;
  return new Response(page, {status: 503, headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'
  }});
}
// Old UI assets remain available on /demo.html only, for regression testing.
const LEGACY=['/demo.html','/demo-design-v2.css','/v76-onboarding.css','/theme-v77.css','/ux-v78.css','/v79-boot.js','/personalize-v79.css','/v79-customize.js','/visit-core-v710.js','/v710-visits.js','/visits-v710.css','/v76-onboarding.js'];
function publicCacheResponse(response){
 if(!response?.ok||response.redirected||response.type==='opaque'||response.type==='opaqueredirect')return false;
 const policy=response.headers?.get('Cache-Control')||'',vary=response.headers?.get('Vary')||'';
 return !/(?:^|,)\s*(?:private|no-store)\s*(?:=|,|$)/i.test(policy)&&!vary.split(',').some(key=>['*','authorization','cookie'].includes(key.trim().toLowerCase()))&&!response.headers?.has('Set-Cookie');
}
self.addEventListener('install',event=>{event.waitUntil((async()=>{const cache=await caches.open(CACHE);await Promise.allSettled(STATIC.filter(path=>!LIVE_SHELL.has(path)).map(async path=>{const url=new URL(path,self.location.origin).href,response=await fetch(url,{cache:'no-store',credentials:'omit'});if(publicCacheResponse(response))await cache.put(url,response);}));await self.skipWaiting();})());});
self.addEventListener('activate',event=>{event.waitUntil((async()=>{const keys=await caches.keys();await Promise.all(keys.filter(key=>key.startsWith('gooddiner-')&&key!==CACHE).map(key=>caches.delete(key)));await self.clients.claim();})());});
self.addEventListener('fetch',event=>{
 const req=event.request;if(req.method!=='GET')return;const url=new URL(req.url);if(url.origin!==self.location.origin)return;
 // No store of user data, auth responses or requests bearing Authorization.
 // Only public, query-free shell assets can enter the cache. Auth links, preview, APIs and dynamic routes stay network-only.
 if(req.headers.has('Authorization')||!STATIC.includes(url.pathname))return;
 // A notification tap navigates to this exact public entry point.
 const notificationEntry=req.mode==='navigate' && url.pathname==='/' && url.search==='?gd_notifications=1';
 if(url.search && !notificationEntry)return;
 // A fresh request for app HTML/JS avoids mixing cached policy/configuration with a new backend.
 if(LIVE_SHELL.has(url.pathname)){
   const isPage=req.mode==='navigate' && (url.pathname==='/' || url.pathname==='/index.html');
   event.respondWith(fetch(req,{cache:'no-store'}).catch(isPage ? offlinePage : offline));
   return;
 }
 event.respondWith(fetch(req,{credentials:'omit'}).then(response=>{if(publicCacheResponse(response)){const copy=response.clone(),write=caches.open(CACHE).then(c=>c.put(req,copy)).catch(()=>{});event.waitUntil?.(write);}return response;}).catch(()=>caches.open(CACHE).then(c=>c.match(req)).then(cached=>cached||offline()).catch(offline)));
});
// Never display personal scores, names, or booking details in OS notifications.
self.addEventListener('push',event=>{let test=false;try{test=event.data?.json()?.type==='test';}catch{}event.waitUntil(self.registration.showNotification('GoodDiner',{body:test?'Le notifiche push funzionano su questo dispositivo.':'Hai un nuovo aggiornamento. Apri GoodDiner per consultarlo.',icon:'/icons/icon-192.png',badge:'/icons/icon-192.png',tag:'gooddiner-update',data:{url:'/\?gd_notifications=1'}}));});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const url = new URL('/?gd_notifications=1', self.location.origin).href;
    const windows = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    for (const client of windows) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      try {
        const destination = await client.navigate(url);
        if (!destination) continue;
        await destination.focus();
        return;
      } catch {
        // The tab may have closed during navigation or before focus.
        continue;
      }
    }
    await self.clients.openWindow(url);
  })());
});

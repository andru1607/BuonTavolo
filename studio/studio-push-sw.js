'use strict';
// Dedicated Studio origin. No caching of Studio pages, credentials or API data.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>{
 let payload;try{payload=event.data?.json()}catch{return}
 if(!payload||!['studio-activity','studio-test'].includes(payload.type))return;
 event.waitUntil(self.registration.showNotification('GoodDiner Studio',{
  body:payload.type==='studio-test'?'Notifica di prova di Studio.':'Nuovo aggiornamento. Apri Studio per consultarlo.',
  icon:'/icon.svg',tag:payload.type==='studio-test'?'gd-studio-test':'gd-studio-activity',
  data:{route:'/\?gd_studio_notices=1'}
 }));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const url=new URL('/?gd_studio_notices=1',self.location.origin);
  const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  for(const client of clients){if(new URL(client.url).origin===url.origin){await client.navigate(url.href);return client.focus()}}
  return self.clients.openWindow(url.href);
 })());
});

// FVE MatchCenter: offline shell only. Never cache submissions, sessions or admin data.
const CACHE = 'fve-matchcenter-static-v1';
const urls = ['offline.html','assets/fve-crest.svg','assets/app-icon-180.png','assets/app-icon-192.png','assets/app-icon-512.png','assets/app-icon-512-maskable.png'].map(p=>new URL(p,self.registration.scope).href);
const offline = urls[0];
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(urls)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('fve-matchcenter-static-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET'||new URL(request.url).origin!==self.location.origin)return;
  if(request.mode==='navigate'&&request.url.startsWith(self.registration.scope)){
    event.respondWith(fetch(request,{cache:'no-store'}).catch(()=>caches.match(offline).then(response=>response||new Response('Keine Internetverbindung.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}}))));
    return;
  }
  if(urls.includes(request.url))event.respondWith(fetch(request).catch(()=>caches.match(request)));
});

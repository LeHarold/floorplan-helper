"use strict";
const prefix="scale-floorplan/";
const cacheName=prefix+"f6539cc23fa913d7";
const shell=["./","./index.html","./manifest.webmanifest","./icon-192.png","./icon-512.png","./pwa.js","./dist/style.css","./dist/geometry.js","./dist/tools.js","./dist/upgrade.js","./dist/overview.js","./dist/app.js"];
self.addEventListener("install",event=>{
  event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(shell.map(url=>new Request(url,{cache:"reload"})))));
});
self.addEventListener("activate",event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith(prefix)&&key!==cacheName).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener("fetch",event=>{
  const request=event.request;
  if(request.method!=="GET"||!request.url.startsWith(self.registration.scope))return;
  const url=new URL(request.url);
  const root=new URL(self.registration.scope);
  const relative="./"+url.pathname.slice(root.pathname.length);
  if(!shell.includes(relative))return;
  event.respondWith(caches.open(cacheName).then(async cache=>{
    const cached=await cache.match(relative);
    return cached||fetch(request);
  }));
});

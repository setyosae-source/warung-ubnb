const CACHE='ubaid-terminal-local-v20';
const root='/ubaid-terminal-local/';
const FACE='https://cdn.jsdelivr.net/npm/face-api.js@0.22.2/dist/face-api.min.js';
const MODEL='https://cdn.jsdelivr.net/gh/justadudewhohacks/face-api.js@0.22.2/weights/';
const weights=['tiny_face_detector_model-weights_manifest.json','tiny_face_detector_model-shard1','face_landmark_68_tiny_model-weights_manifest.json','face_landmark_68_tiny_model-shard1','face_recognition_model-weights_manifest.json','face_recognition_model-shard1','face_recognition_model-shard2'];
self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll([root,root+'index.html',root+'manifest.webmanifest',root+'app.js?v=19','/icon-192.png','/icon-512.png','/icon-192-maskable.png','/icon-512-maskable.png',FACE,...weights.map(x=>MODEL+x)]);await self.skipWaiting()})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('ubaid-terminal-local-')&&k!==CACHE)await caches.delete(k);await self.clients.claim()})()));
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET')return;const u=new URL(r.url);if(u.origin===location.origin&&u.pathname.startsWith(root)&&r.mode==='navigate'){e.respondWith((async()=>{try{const f=await fetch(r);if(f.ok)return f}catch{}return await caches.match(root+'index.html')})());return}if((u.origin===location.origin&&u.pathname.startsWith(root))||r.url===FACE||r.url.startsWith(MODEL)||u.origin===location.origin&&/^\/icon-(192|512)(-maskable)?\.png$/.test(u.pathname)){e.respondWith((async()=>{const c=await caches.open(CACHE),old=await c.match(r);if(old)return old;const f=await fetch(r);if(f.ok)await c.put(r,f.clone());return f})())}});


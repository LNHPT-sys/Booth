/* BOOTH offline support. The app page is fetched fresh whenever there's a
   connection, so updates show up straight away; the saved copy is only used
   when the network is down or too slow. */
const CACHE="booth-v1";
const SHELL=["./","manifest.webmanifest","icon-192.png","icon-512.png","apple-touch-icon.png"];

self.addEventListener("install",e=>{
  e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).catch(()=>{}));
  self.skipWaiting();
});
self.addEventListener("activate",e=>{
  e.waitUntil(caches.keys()
    .then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k))))
    .then(()=>self.clients.claim()));
});

function keep(req,res){
  if(res&&(res.ok||res.type==="opaque")){ const copy=res.clone(); caches.open(CACHE).then(c=>c.put(req,copy)).catch(()=>{}); }
  return res;
}
self.addEventListener("fetch",e=>{
  const req=e.request;
  if(req.method!=="GET") return;
  const url=new URL(req.url);
  if(url.origin===location.origin){
    const net=fetch(req).then(res=>keep(req,res));
    const saved=()=>caches.match(req,{ignoreSearch:true}).then(m=>m||(req.mode==="navigate"?caches.match("./"):undefined));
    /* network first; fall back to the saved copy if offline or after 4 s */
    e.respondWith(new Promise(resolve=>{
      let done=false;
      const use=r=>{ if(!done&&r){ done=true; resolve(r); } };
      const t=setTimeout(()=>saved().then(use),4000);
      net.then(r=>{ clearTimeout(t); use(r); })
         .catch(()=>{ clearTimeout(t); saved().then(m=>{ if(m) use(m); else if(!done){ done=true; resolve(Response.error()); } }); });
    }));
    e.waitUntil(net.catch(()=>{}));
  } else if(/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)){
    e.respondWith(caches.match(req).then(m=>m||fetch(req).then(res=>keep(req,res))));
  }
});

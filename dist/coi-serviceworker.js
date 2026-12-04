// COOP/COEP adapter for hosts without custom response headers.
// No offline cache and no data storage. Its scope is the application directory.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  const request=event.request;
  if (request.cache==='only-if-cached' && request.mode!=='same-origin') return;
  event.respondWith((async()=>{
    const response=await fetch(request);
    if (response.status===0) return response;
    const headers=new Headers(response.headers);
    headers.set('Cross-Origin-Opener-Policy','same-origin');
    headers.set('Cross-Origin-Embedder-Policy','require-corp');
    headers.set('Cross-Origin-Resource-Policy','cross-origin');
    return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
  })());
});

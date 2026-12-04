// GitHub Pages cannot configure COOP/COEP HTTP headers. A worker scoped to
// this application supplies them so Safari can use the local recognition engine.
globalThis.musicRuntimeReady=(async()=>{
  if (globalThis.crossOriginIsolated || !globalThis.isSecureContext || !navigator.serviceWorker) return;
  const key='analyse-musicale-isolation-reload';
  let reloaded=false;
  try {reloaded=sessionStorage.getItem(key)==='1';} catch {return;}
  try {
    await navigator.serviceWorker.register(new URL('coi-serviceworker.js',document.baseURI),{
      scope:new URL('./',document.baseURI).pathname,updateViaCache:'none'
    });
    if (!navigator.serviceWorker.controller) {
      await new Promise(resolve=>{
        const done=()=>{clearTimeout(timer);navigator.serviceWorker.removeEventListener('controllerchange',done);resolve();};
        const timer=setTimeout(done,8000);
        navigator.serviceWorker.addEventListener('controllerchange',done,{once:true});
        if (navigator.serviceWorker.controller) done();
      });
    }
    if (navigator.serviceWorker.controller && !reloaded) {
      sessionStorage.setItem(key,'1');
      location.reload();
      // Initial setup completes through the controlled navigation, before any
      // editable data or file-import form is opened.
      await new Promise(()=>{});
    }
  } catch (error) {console.warn('Préparation de la reconnaissance locale indisponible.',error);}
})();

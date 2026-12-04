const assets=new URL('../vendor/pdfjs/',import.meta.url);
export const isPdf=file=>file.type==='application/pdf' || /\.pdf$/i.test(file.name);
export const pdfTitle=file=>file.name.replace(/\.pdf$/i,'').trim() || 'Partition PDF';

export async function openPdf(file,signal) {
  const pdfjs=await import('../vendor/pdfjs/build/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc=new URL('build/pdf.worker.min.mjs',assets).href;
  const bytes=await file.arrayBuffer();
  signal.throwIfAborted();
  const task=pdfjs.getDocument({data:bytes,isEvalSupported:false,
    wasmUrl:new URL('wasm/',assets).href,cMapUrl:new URL('cmaps/',assets).href,
    standardFontDataUrl:new URL('standard_fonts/',assets).href,cMapPacked:true});
  let closed=false;
  const close=async()=>{
    if (closed) return;
    closed=true;
    signal.removeEventListener('abort',close);
    await task.destroy().catch(()=>{});
  };
  signal.addEventListener('abort',close,{once:true});
  try {return {doc:await task.promise,pdfjs,close};}
  catch(error) {
    await close();
    signal.throwIfAborted();
    if (error.name==='PasswordException') throw Error('Ce PDF est protégé par un mot de passe.');
    throw Error('Impossible d’ouvrir ce PDF.');
  }
}

export const preparedScoreRevision=3;

const preparedScores=new Map([
  [3675428,{hash:'b6b2d5efb810ce1d83438b5cd82dfb497b6dfd1db632db3be550b8cd5739f084',file:'releve-c-blond.musicxml'}],
  [86529,{hash:'b96cd297d01947874d6921ab8431edc87631bbe42fbf03937cfc6a185a42bff0',file:'etude-blues-fa.musicxml'}]
]);

export async function preparedScore(file,signal) {
  const transcription=preparedScores.get(file.size);
  if (!transcription) return null;
  const hash=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
  signal.throwIfAborted();
  const key=Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
  if (key!==transcription.hash) return null;
  const response=await fetch(new URL(`./prepared/${transcription.file}?v=${preparedScoreRevision}`,import.meta.url),{signal});
  if (!response.ok) throw Error('La transcription préparée est momentanément indisponible.');
  return response.text();
}

export async function renderPdfPage(doc,index,signal) {
  signal.throwIfAborted();
  const page=await doc.getPage(index);
  signal.throwIfAborted();
  const size=page.getViewport({scale:1});
  const view=page.getViewport({scale:1600/Math.max(size.width,size.height)});
  const canvas=document.createElement('canvas');
  canvas.width=Math.ceil(view.width);
  canvas.height=Math.ceil(view.height);
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label',`Page ${index} du PDF`);
  const render=page.render({canvas,viewport:view});
  const cancel=()=>render.cancel();
  signal.addEventListener('abort',cancel,{once:true});
  try {
    await render.promise;
    return canvas;
  } catch(error) {
    canvas.width=0;
    throw error;
  } finally {
    signal.removeEventListener('abort',cancel);
    page.cleanup();
  }
}

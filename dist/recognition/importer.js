import {annotate,tokens} from './annotate.js';
import {isPdf,openPdf} from './pdf.js';

const canvasSize=2900;
const photo=/\.(?:png|jpe?g|webp|heic|heif|avif|bmp|gif)$/i;
function imageCanvas(width,height,minimum=0) {
  const side=Math.max(width,height);
  const scale=Math.min(canvasSize/side,Math.max(1,Math.min(1.75,minimum/side)));
  return Object.assign(document.createElement('canvas'),{width:Math.ceil(width*scale),height:Math.ceil(height*scale)});
}
async function capture(canvas,words=[]) {
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  const {width,height}=canvas;
  canvas.width=0;
  if (!blob) throw Error('Impossible de préparer cette image.');
  return {bytes:await blob.arrayBuffer(),url:URL.createObjectURL(blob),width,height,words};
}
async function readImage(file) {
  const url=URL.createObjectURL(file);
  try {
    const image=new Image();
    image.src=url;
    await image.decode();
    const canvas=imageCanvas(image.naturalWidth,image.naturalHeight,2330);
    const context=canvas.getContext('2d',{alpha:false});
    context.fillStyle='#fff';
    context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(image,0,0,canvas.width,canvas.height);
    return await capture(canvas);
  } catch {
    throw Error('Cette image est illisible. Sur iPad, tu peux choisir une photo en JPEG ou une capture en PNG.');
  } finally {URL.revokeObjectURL(url);}
}
function printedText(word,context) {
  // Cropped PDF fragments can leave invisible headings in the extracted text layer.
  if (word.h<=0 || word.w<3*word.h || !/\p{L}{5}/u.test(word.str)) return true;
  const left=Math.max(0,Math.floor(word.x));
  const top=Math.max(0,Math.floor(word.y-.65*word.h));
  const right=Math.min(context.canvas.width,Math.ceil(word.x+word.w));
  const bottom=Math.min(context.canvas.height,Math.ceil(word.y));
  if (right<=left || bottom<=top) return false;
  const {data}=context.getImageData(left,top,right-left,bottom-top);
  let ink=0;
  for (let i=0;i<data.length;i+=4) {
    if (data[i]+data[i+1]+data[i+2]<570) ink++;
  }
  return ink>=.05*(data.length/4);
}
async function* readPDF(file,progress,signal) {
  const {doc,pdfjs,close}=await openPdf(file,signal);
  try {
    for (let i=1;i<=doc.numPages;i++) {
      signal.throwIfAborted();
      progress(`Préparation de la page ${i} sur ${doc.numPages}…`,i-1,doc.numPages);
      const page=await doc.getPage(i);
      const defaultView=page.getViewport({scale:240/72});
      const canvas=imageCanvas(defaultView.width,defaultView.height);
      const view=page.getViewport({scale:canvas.width/page.getViewport({scale:1}).width});
      const context=canvas.getContext('2d',{alpha:false});
      await page.render({canvasContext:context,canvas,viewport:view,intent:'print'}).promise;
      const text=await page.getTextContent().catch(()=>({items:[]}));
      const words=text.items.filter(item=>item.str?.trim()).map(item=>{
        const coords=pdfjs.Util.transform(view.transform,item.transform);
        return {str:item.str,x:coords[4],y:coords[5],h:Math.hypot(coords[2],coords[3]),w:item.width*view.scale};
      });
      let visible=words;
      try {visible=words.filter(word=>printedText(word,context));} catch {}
      const result=await capture(canvas,visible);
      page.cleanup();
      yield {...result,documentPage:i,documentPages:doc.numPages};
    }
  } finally {await close();}
}
const recognitionStages={
  runtime:'Démarrage du moteur',
  segmentation:'Détection des portées',
  notation:'Lecture des notes',
  assembly:'Assemblage de la partition'
};
function recognitionError(detail,stage) {
  let message='Le moteur de reconnaissance s’est interrompu.';
  if (/No music found/i.test(detail)) {
    message='Aucune portée n’a été reconnue dans le document.';
  } else if (/out of memory|\bMemoryError\b|allocation failed|allocat(?:e|ing) (?:memory|(?:an? )?ArrayBuffer)|cannot (?:enlarge|grow) memory|bad_alloc/i.test(detail)) {
    message='Le navigateur n’a pas pu réserver la mémoire nécessaire au moteur de reconnaissance.';
  } else if (/SharedArrayBuffer|shared memory|suspend|out of bounds|WebAssembly/i.test(detail)) {
    message='Le moteur de reconnaissance a rencontré une incompatibilité avec le navigateur.';
  } else if (/load|fetch|network|HTTP|script/i.test(detail)) {
    message='Un fichier du moteur de reconnaissance n’a pas pu être téléchargé. Vérifie la connexion puis réessaie.';
  }
  return Object.assign(Error(message),{stage:recognitionStages[stage]});
}
function engine(progress,signal) {
  signal.throwIfAborted();
  const jspi=typeof WebAssembly.Suspending==='function' && typeof WebAssembly.promising==='function';
  const shared=typeof SharedArrayBuffer==='function' && globalThis.crossOriginIsolated;
  if (!jspi && !shared) {
    throw Error('Ce navigateur ne permet pas la reconnaissance locale. Ouvre Analyse musicale directement dans Safari ou Chrome et réessaie.');
  }
  const worker=new Worker(new URL('./omr.worker.js',import.meta.url),{type:'module'});
  const bridge=new Worker(new URL('./ort.worker.js',import.meta.url),{type:'module'});
  const {port1,port2}=new MessageChannel();
  const blocking=shared && (!jspi || navigator.vendor?.includes('Apple'));
  let readingPage, stage='runtime', pending, failure;
  bridge.postMessage({port:port1},[port1]);
  bridge.onerror=event=>fail(recognitionError(event.message,stage));
  function stop() {
    signal.removeEventListener('abort',abort);
    worker.terminate();
    bridge.terminate();
  }
  function fail(error) {
    failure=error;
    stop();
    pending?.reject(error);
    pending=null;
  }
  const abort=()=>fail(signal.reason);
  signal.addEventListener('abort',abort,{once:true});
  worker.onerror=event=>fail(recognitionError(event.message,stage));
  worker.onmessage=({data})=>{
    if (data.type==='status') {
      if (data.text.startsWith('Downloading')) {
        progress(`Téléchargement des modèles · ${Math.round(data.done/1000000)} Mo reçus…`);
      } else progress('Initialisation de la reconnaissance musicale…');
    } else if (data.type==='log') {
      const staff=/Running TrOmr inference on staff image (\d+)/.exec(data.text);
      if (readingPage && data.text.startsWith('Detected straight staves')) {
        stage='notation';
        progress(`Page ${readingPage} · portées repérées…`);
      } else if (staff && readingPage) {
        stage='notation';
        progress(`Page ${readingPage} · lecture de la portée ${Number(staff[1])+1}…`);
      }
    } else if (data.type==='error') fail(recognitionError(data.text,data.stage || stage));
    else {
      const reply=pending;
      pending=null;
      reply?.resolve(data);
    }
  };
  function request(type,data={},transfer=[]) {
    signal.throwIfAborted();
    if (failure) return Promise.reject(failure);
    return new Promise((resolve,reject)=>{
      pending={resolve,reject};
      worker.postMessage({type,...data},transfer);
    });
  }
  return {
    start:()=>request('start',{port:port2,blocking},[port2]),
    async read(page,index) {
      stage='segmentation';
      readingPage=page.documentPages>1 ? `${page.documentPage} sur ${page.documentPages}` : index+1;
      progress(`Lecture de la page ${readingPage}…`);
      const bytes=page.bytes;
      const result=await request('page',{bytes,index},[bytes]);
      delete page.bytes;
      return result;
    },
    finish() {
      stage='assembly';
      return request('finish');
    },
    stop
  };
}
export function disposePages(pages) {
  for (const page of pages) URL.revokeObjectURL(page.url);
}
export function checkScanFiles(files) {
  if (!files.length || files.some(file=>!isPdf(file) && !file.type.startsWith('image/') && !photo.test(file.name))) {
    throw Error('Choisis un PDF ou une image de partition.');
  }
  if (files.some(file=>file.size===0)) {
    throw Error('Le fichier sélectionné est vide. S’il vient de Google Drive, vérifie qu’il s’ouvre dans Fichiers puis sélectionne-le à nouveau.');
  }
}
export async function scanScore(files,{progress,signal}) {
  checkScanFiles(files);
  const pages=[],skipped=[];
  let recognizer;
  async function recognize(page) {
    pages.push(page);
    if (!recognizer) {
      recognizer=engine(progress,signal);
      await recognizer.start();
    }
    const result=await recognizer.read(page,pages.length-1);
    if (!result.recognized) skipped.push(result.index+1);
  }
  try {
    for (const file of files) {
      signal.throwIfAborted();
      if (isPdf(file)) {
        for await (const page of readPDF(file,progress,signal)) await recognize(page);
      } else {
        progress(`Préparation de l’image ${pages.length+1}…`);
        await recognize(await readImage(file));
      }
    }
    signal.throwIfAborted();
    if (!pages.length || skipped.length===pages.length) throw Error('Aucune portée n’a été reconnue. Essaie une partition imprimée et bien cadrée.');
    progress('Assemblage des pages reconnues…');
    const {xml}=await recognizer.finish();
    recognizer.stop();
    signal.throwIfAborted();
    const doc=new DOMParser().parseFromString(xml,'application/xml');
    if (doc.querySelector('parsererror') || !doc.querySelector('note pitch')) throw Error('Aucune note n’a été reconnue dans ce document.');
    const {readPageText}=await import('./ocr.js');
    const textController=new AbortController();
    const textSignal=AbortSignal.any([signal,textController.signal]);
    const textTimeout=setTimeout(()=>textController.abort(),Math.max(60000,pages.length*25000));
    const layout=JSON.parse(doc.querySelector('miscellaneous-field[name="staff-layout"]')?.textContent??'[]');
    const warnings=[];
    try {await readPageText(pages,progress,textSignal,layout);}
    catch (error) {
      if (signal.aborted) throw error;
      warnings.push('La lecture des accords est incomplète. Vérifie le chiffrage avec l’original.');
    }
    finally {clearTimeout(textTimeout);}
    signal.throwIfAborted();
    progress('Préparation de l’aperçu à vérifier…');
    const metadata=doc.querySelector('identification miscellaneous');
    if (metadata) {
      const field=doc.createElement('miscellaneous-field');
      field.setAttribute('name','chord-text');
      field.textContent=JSON.stringify(pages.map(page=>page.words));
      metadata.append(field);
    }
    try {annotate(doc,pages.map(page=>tokens(page.words)));}
    catch {warnings.push('Certains accords lus n’ont pas pu être placés. Vérifie leur position avec l’original.');}
    return {xml:new XMLSerializer().serializeToString(doc),pages,skipped,warnings};
  } catch (error) {
    disposePages(pages);
    throw error;
  } finally {recognizer?.stop();}
}

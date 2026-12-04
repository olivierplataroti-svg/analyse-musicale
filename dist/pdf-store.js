let database;
function open() {
  return database ??= new Promise((resolve,reject)=>{
    const request=indexedDB.open('analyse-musicale-pdf',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('documents');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(Error('Le stockage des PDF est indisponible.'));
  }).catch(error=>{database=undefined;throw error;});
}
async function transaction(mode,operation) {
  const db=await open();
  return new Promise((resolve,reject)=>{
    const change=db.transaction('documents',mode);
    const result=operation(change.objectStore('documents'));
    change.oncomplete=()=>resolve(result?.result);
    change.onabort=()=>reject(Error('Le navigateur n’a pas pu enregistrer ou ouvrir le PDF.'));
  });
}
export const getPdf=id=>transaction('readonly',store=>store.get(id));
export const storePdf=(id,file)=>transaction('readwrite',store=>store.put(file,id));
export const removePdf=id=>transaction('readwrite',store=>store.delete(id));
export function restorePdfs(files) {
  if (!files.length) return Promise.resolve();
  return transaction('readwrite',store=>{
    for (const [id,file] of files) store.put(file,id);
  });
}

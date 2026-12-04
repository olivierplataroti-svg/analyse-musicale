let engine;
let currentJob;
function loadEngine() {
  engine ??= new Promise((resolve,reject)=>{
    try {
      self.addEventListener('unhandledrejection', event=>reject(event.reason),{once:true});
      importScripts('./vendor/verovio.js');
      const {module,toolkit}=self.verovio;
      const start=()=>resolve(new toolkit());
      if (module.calledRun) start();
      else module.onRuntimeInitialized=start;
    } catch (error) {reject(error);}
  });
  return engine;
}

self.onmessage=async ({data:{id,xml,type,page}})=>{
  try {
    const toolkit=await loadEngine();
    if (type==='open') {
      currentJob=id;
      toolkit.setOptions({pageWidth:1800,pageHeight:1750,pageMarginLeft:25,pageMarginRight:25,pageMarginTop:83,pageMarginBottom:46,
        scale:50,breaks:'encoded',adjustPageHeight:true,svgViewBox:true,
        header:'none',footer:'none',spacingSystem:12,spacingStaff:10,minLastJustification:0,mnumInterval:1});
      if (!toolkit.loadData(xml)) throw Error('Impossible de graver cette partition MusicXML.');
      self.postMessage({id, count:toolkit.getPageCount()});
    } else if (currentJob===id) {
      self.postMessage({id,svg:toolkit.renderToSVG(page)});
    } else {
      self.postMessage({id,error:'Le rendu a été remplacé par une autre partition.'});
    }
  } catch (error) {self.postMessage({id,error:error.message});}
};

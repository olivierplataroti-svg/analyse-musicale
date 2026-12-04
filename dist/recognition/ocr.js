import {parseChordSymbol} from '../chords.js';
import {tokens} from './annotate.js';

const tesseractURL='https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.esm.min.js';

const wordsFrom=data=>(data.blocks??[]).flatMap(block=>block.paragraphs??[])
  .flatMap(paragraph=>paragraph.lines??[]).flatMap(line=>line.words??[]);

export function chordRegions(staffs,width,height) {
  return staffs.flatMap(([left,top,right,bottom,system],i)=>{
    const previous=staffs[i-1];
    if (previous && system!==undefined && previous[4]===system) return [];
    const unit=(bottom-top)/4;
    const x=Math.max(0,Math.floor(left+2.5*unit));
    const y=Math.max(0,Math.floor(top-7*unit),Math.ceil((previous?.[3]??0)+unit));
    return [{x,y,width:Math.max(1,Math.min(width,Math.ceil(right+unit))-x),
      height:Math.max(1,Math.min(height,Math.floor(top-1.6*unit))-y),unit}];
  });
}

function readWords(data,region,scale=1) {
  return wordsFrom(data).filter(word=>word.confidence>=0 && word.text.trim())
    .map(({text,confidence,bbox})=>({str:text,confidence,ocr:true,
      x:region.x+(bbox.x0-16)/scale,y:region.y+(bbox.y1-16)/scale,
      h:(bbox.y1-bbox.y0)/scale,w:(bbox.x1-bbox.x0)/scale}));
}

export async function readPageText(pages,progress,signal,layout=[]) {
  let worker, abort;
  const cancelled=new Promise((_,reject)=>{
    abort=()=>reject(signal.reason);
    signal.addEventListener('abort',abort,{once:true});
  });
  const read=async()=>{
    try {
      progress('Lecture des accords et du texte imprimés…');
      const tesseract=await import(tesseractURL);
      signal.throwIfAborted();
      worker=await (tesseract.default ?? tesseract).createWorker('eng');
      signal.throwIfAborted();
      for (const [index,page] of pages.entries()) {
        signal.throwIfAborted();
        if (!page.words.length) {
          await worker.setParameters({tessedit_pageseg_mode:'11'});
          const {data}=await worker.recognize(page.url, {}, {blocks:true});
          page.words=wordsFrom(data).filter(word=>word.confidence>40 && /\p{L}|=|^\d{2,3}\)?$/u.test(word.text))
            .map(({text,confidence,bbox})=>({str:text,confidence,ocr:true,x:bbox.x0,y:bbox.y1,h:bbox.y1-bbox.y0,w:bbox.x1-bbox.x0}));
        }
        const regions=chordRegions(layout[index]??[],page.width,page.height);
        if (!regions.length) continue;
        const image=new Image();
        image.src=page.url;
        await image.decode();
        await worker.setParameters({tessedit_pageseg_mode:'6'});
        for (const [row,region] of regions.entries()) {
          signal.throwIfAborted();
          progress(`Page ${index+1} · lecture des accords, ligne ${row+1} sur ${regions.length}…`);
          const scale=Math.min(3,Math.max(1.5,32/region.unit));
          const canvas=Object.assign(document.createElement('canvas'),{
            width:Math.ceil(region.width*scale)+32,height:Math.ceil(region.height*scale)+32});
          const context=canvas.getContext('2d',{alpha:false});
          context.fillStyle='#fff';
          context.fillRect(0,0,canvas.width,canvas.height);
          context.drawImage(image,region.x,region.y,region.width,region.height,16,16,region.width*scale,region.height*scale);
          let data;
          try {({data}=await worker.recognize(canvas,{}, {blocks:true}));}
          finally {canvas.width=0;}
          const targeted=tokens(readWords(data,region,scale)).filter(word=>{
            const chord=parseChordSymbol(word.str,{ocr:true});
            return chord ? (chord.suffix || chord.none || word.confidence>65) : /^[A-G][#b]?(?:m|maj|dim|aug|[0-9])/.test(word.str);
          });
          for (const word of targeted) {
            const overlaps=other=>Math.abs(other.y-word.y)<Math.max(other.h,word.h)*1.1 &&
              other.x<word.x+word.w+region.unit*.4 && other.x+other.w>word.x-region.unit*.4;
            if (page.words.some(other=>!other.ocr && overlaps(other))) continue;
            page.words=page.words.filter(other=>!overlaps(other));
            page.words.push(word);
          }
        }
      }
    } finally {await worker?.terminate().catch(()=>{});}
  };
  try {await Promise.race([read(),cancelled]);}
  catch (error) {
    worker?.terminate().catch(()=>{});
    throw error;
  } finally {signal.removeEventListener('abort',abort);}
}

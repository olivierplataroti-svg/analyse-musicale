import {phraseAt, pickupOffset, rhythmData, scoreLayout, phraseStartNote, phraseEndNote, noteName} from './music.js';
import {colorVariables} from './palette.js';
import {textLift} from './score-text.js';

const ns = 'http://www.w3.org/2000/svg';
const registry = new WeakMap();
const bandGap = 285;
const rowPitch = 440;
const labelHeight = 260;
const toneInk = 'var(--tone-ink)';
const toneFill = 'var(--tone-bg)';
const toneEdge = 'var(--tone-border)';
const engravingCache=new Map();
let renderer, jobId=0;
const waiting=new Map();
function requestRender(message) {
  if (!renderer) {
    renderer=new Worker(new URL('./engraving-worker.js',import.meta.url));
    renderer.onmessage=({data})=>{
      const pending=waiting.get(data.id);
      if (!pending) return;
      waiting.delete(data.id);
      if (data.error) pending.reject(Error(data.error));
      else pending.resolve(data);
    };
    renderer.onerror=()=>{
      for (const {reject} of waiting.values()) reject(Error('Le moteur de notation n’a pas pu être chargé.'));
      waiting.clear();
      renderer.terminate();
      renderer=undefined;
    };
  }
  return new Promise((resolve,reject)=>{
    waiting.set(message.id,{resolve,reject});
    renderer.postMessage(message);
  });
}
function make(tag, attributes = {}, text) {
  const node = document.createElementNS(ns, tag);
  for (const [key,value] of Object.entries(attributes)) {
    if (key==='stroke') node.style.stroke=value;
    else node.setAttribute(key,value);
  }
  if (text !== undefined) node.textContent = text;
  return node;
}
function safeSvg(source) {
  const parsed = new DOMParser().parseFromString(source,'image/svg+xml');
  for (const node of parsed.querySelectorAll('script, foreignObject, image')) node.remove();
  for (const node of parsed.querySelectorAll('*')) {
    for (const attr of node.attributes) {
      if (/^on/i.test(attr.name) || (attr.localName === 'href' && !attr.value.startsWith('#'))) node.removeAttributeNode(attr);
    }
  }
  return document.importNode(parsed.documentElement,true);
}
export async function renderScore(piece, node, {onPage=()=>{}, isCurrent=()=>true}={}) {
  const cacheKey=piece.xml+JSON.stringify(piece.measures.filter(m=>m.customChords).map(m=>[m.number,m.chords,m.noChordTimes]));
  const snapshot=engravingCache.get(cacheKey);
  const id=++jobId;
  const count=snapshot?.length ?? (await requestRender({id,type:'open',xml:scoreLayout(piece)})).count;
  const systems=[];
  const rawPages=[];
  let index=0;
  node.replaceChildren();
  registry.set(node,systems);
  for (let page=1; page<=count && isCurrent(); page++) {
    const source=snapshot?.[page-1] ?? (await requestRender({id,type:'page',page})).svg;
    if (!isCurrent()) return;
    rawPages.push(source);
    const wrap = document.createElement('div');
    wrap.className = 'score-page';
    const svg = safeSvg(source);
    svg.setAttribute('role','group');
    svg.setAttribute('aria-label',`Partition, page ${page}`);
    wrap.append(svg);
    const pageSystems = [];
    for (const system of svg.querySelectorAll('.system')) {
      const ms = [];
      for (const element of system.querySelectorAll('.measure')) {
        const i = index++;
        const scoreMeasure=piece.measures[i];
        if (scoreMeasure?.chords.some(chord=>chord.inferred)) {
          for (const chord of element.querySelectorAll('.harm')) chord.classList.add('estimated-harmony');
        }
        const staffs = [...element.children].filter(g=>g.classList.contains('staff'));
        const lines = staffs.flatMap(g=>[...g.children].filter(n=>n.localName === 'path')).map(p=>(p.getAttribute('d')?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)).filter(x=>x.length===4 && x[1]===x[3]);
        if (!lines.length || !piece.measures[i]) continue;
        ms.push({i,element,left:Math.min(...lines.map(n=>n[0])),right:Math.max(...lines.map(n=>n[2])),top:Math.min(...lines.map(n=>n[1])),bottom:Math.max(...lines.map(n=>n[3])),staff:staffs[0]});
      }
      const back = make('g',{'pointer-events':'none','aria-hidden':'true'});
      const front = make('g',{'aria-label':'Repères d’analyse'});
      system.prepend(back);
      system.append(front);
      pageSystems.push({system, ms, back, front});
    }
    systems.push({svg, pageSystems});
    node.append(wrap);
    await onPage(page,count);
  }
  if (!isCurrent()) return;
  if (!index) throw Error('Aucune portée n’a pu être affichée.');
  if (rawPages.reduce((length,page)=>length+page.length,0)<6*1024*1024) {
    engravingCache.delete(cacheKey);
    engravingCache.set(cacheKey,rawPages);
    if (engravingCache.size>4) engravingCache.delete(engravingCache.keys().next().value);
  }
}
function relativeBox(element,system) {
  const box=element.getBBox(),matrix=system.getCTM().inverse().multiply(element.getCTM());
  const corners=[[box.x,box.y],[box.x+box.width,box.y],[box.x,box.y+box.height],[box.x+box.width,box.y+box.height]].map(([x,y])=>new DOMPoint(x,y).matrixTransform(matrix));
  return {x:Math.min(...corners.map(p=>p.x)),y:Math.min(...corners.map(p=>p.y)),width:Math.max(...corners.map(p=>p.x))-Math.min(...corners.map(p=>p.x)),height:Math.max(...corners.map(p=>p.y))-Math.min(...corners.map(p=>p.y))};
}
function separatePrintedText({system}) {
  const harmonies=[...system.querySelectorAll('.harm')].map(el=>relativeBox(el,system)).filter(b=>b.width&&b.height);
  if(!harmonies.length)return;
  const placed=[...harmonies];
  for(const el of system.querySelectorAll('.dir,.tempo,.reh,.mNum')) {
    const box=relativeBox(el,system);
    if(!box.width||!box.height)continue;
    const dy=textLift(box,placed,{number:el.classList.contains('mNum')});
    if(dy) {
      const matrix=el.parentElement.getCTM().inverse().multiply(system.getCTM());
      const shift=new DOMPoint(0,dy).matrixTransform(matrix),zero=new DOMPoint(0,0).matrixTransform(matrix);
      el.setAttribute('transform',`translate(${shift.x-zero.x},${shift.y-zero.y}) ${el.getAttribute('transform')??''}`);
    }
    // Measure numbers share their reserved row instead of stacking above one another.
    if(!el.classList.contains('mNum'))placed.push({...box,y:box.y+dy});
  }
}
function label(parent,x,y,value,ink) {
  const text=make('text',{x,y,fill:ink,'text-anchor':'middle','font-size':labelHeight,'class':'annotation-label','pointer-events':'none'},value);
  parent.append(text);
  return text;
}
function bounds(m) {
  return {x:m.left+18,y:m.top-185,width:Math.max(1,m.right-m.left-36),height:m.bottom-m.top+405,rx:75};
}
function glyphBox(m,note) {
  if (!note) return null;
  const group=m.element.querySelector('#'+note.id);
  if (!group) return null;
  return (group.querySelector('.notehead') ?? group).getBBox();
}
function noteX(m,note,measure) {
  const box=glyphBox(m,note);
  return box ? box.x+box.width/2 : xFor(note.start,m,measure);
}
function phraseEdges(m,piece,phrase) {
  let left=m.left, right=m.right;
  const measure=piece.measures[m.i];
  const starts=phrase.start===m.i && (phrase.startNote || phrase.beat!==undefined);
  const ends=phrase.end===m.i && phrase.endNote;
  const first=starts ? phraseStartNote(piece,phrase) : null;
  const last=ends ? phraseEndNote(piece,phrase) : null;
  if (first) {
    const earlier=measure.notes.filter(n=>n.name&&n.start<first.start-.0001).sort((a,b)=>b.start-a.start)[0];
    const x=noteX(m,first,measure);
    if (earlier) left=Math.max(m.left,(noteX(m,earlier,measure)+x)/2);
  }
  if (last) {
    const later=measure.notes.filter(n=>n.name&&n.start>last.start+.0001).sort((a,b)=>a.start-b.start)[0];
    const x=noteX(m,last,measure);
    if (later) right=Math.min(m.right,(x+noteX(m,later,measure))/2);
  }
  return {...m,left,right:Math.max(left+1,right)};
}
function xFor(time,m,notes) {
  const source = notes.melody.filter((n,i,arr)=>!i || n.start!==arr[i-1].start);
  const elements = m.staff?.querySelector('.layer')?.querySelectorAll('g.note') ?? [];
  const anchors=source.map((n,i)=>{
    const box=glyphBox(m,n) ?? (source.length===elements.length ? elements[i].getBBox() : null);
    return box ? {time:n.start,x:box.x+box.width/2} : null;
  }).filter(Boolean);
  const start = anchors.find(a=>a.time===0)?.x ?? m.left+Math.min(900,(m.right-m.left)*.22);
  anchors.unshift({time:0,x:start});
  anchors.push({time:notes.duration,x:m.right-130});
  const rightIndex = anchors.findIndex(a=>a.time>time);
  if (rightIndex < 1) return anchors.at(-1).x;
  const [a,b]=anchors.slice(rightIndex-1,rightIndex+1);
  return a.x+(b.x-a.x)*(time-a.time)/(b.time-a.time);
}
function reserveAnnotationSpace(pages, phrases, events) {
  for (const page of pages) {
    if (page.positioned) continue;
    const {svg,pageSystems}=page;
    const inner=svg.querySelector('.definition-scale');
    if (!inner || !pageSystems.length) continue;
    const outer=svg.viewBox.baseVal;
    const view=inner.viewBox.baseVal;
    const scale=outer.width/view.width;
    const transforms=pageSystems[0].system.parentElement.transform?.baseVal;
    const margin=transforms?.numberOfItems ? transforms.getItem(0).matrix.f : 0;
    let shift=0, previousBottom=-margin+110;
    for (const layout of pageSystems) {
      const {system,ms}=layout;
      const nativeBoxes=[...system.children]
        .filter(el=>el!==layout.back && el!==layout.front && !el.classList.contains('placeholder'))
        .map(el=>el.getBBox())
        .filter(box=>box.height>0);
      if (!nativeBoxes.length && !ms.length) continue;
      const top=Math.min(...nativeBoxes.map(box=>box.y),...ms.map(m=>m.top));
      const bottom=Math.max(...nativeBoxes.map(box=>box.y+box.height),...ms.map(m=>m.bottom));
      const stacked=ms.some(({i})=>[phrases,events].some(list=>list.filter(b=>b.start<=i && i<=b.end).length>1));
      layout.rows=stacked ? 2 : 1;
      layout.bandY=top-bandGap;
      layout.captionY=bottom+410;
      const firstBandTop=layout.bandY-(layout.rows-1)*rowPitch-220;
      shift+=Math.max(0,previousBottom+100-firstBandTop-shift);
      if (shift) system.setAttribute('transform',`translate(0,${shift})`);
      previousBottom=layout.captionY+95+shift;
    }
    const height=Math.max(view.height+shift,previousBottom+margin+110);
    svg.setAttribute('viewBox',`${outer.x} ${outer.y} ${outer.width} ${outer.height+(height-view.height)*scale}`);
    inner.setAttribute('viewBox',`${view.x} ${view.y} ${view.width} ${height}`);
    page.positioned=true;
  }
}
function noteCircle(m,note,attrs) {
  const box=glyphBox(m,note);
  if (!box || !box.width || !box.height) return null;
  return make('ellipse',{cx:box.x+box.width/2,cy:box.y+box.height/2,rx:box.width/2+68,ry:box.height/2+65,fill:'none',...attrs});
}
export function annotateScore(node, piece, phrases, events, state, callbacks, latestPageOnly=false) {
  const {layer, selected, sections, phraseId, eventId, plain, review, reveal, colors, match, targets, target} = state;
  const differences=new Set(match?.differences.flatMap(diff=>[diff.left,diff.right]));
  const motifBands=match && layer==='motifs' ? [
    {...match.left,name:`M. ${piece.measures[match.left.start].number}`,tone:'repeat',active:true},
    ...(match.right?[{...match.right,name:`M. ${piece.measures[match.right.start].number}`,tone:'repeat',active:true}]:[])
  ] : [];
  const targetsByMeasure=new Map();
  if (layer==='targets' && !plain && !review) {
    for (const [index,t] of targets.entries()) {
      if (!targetsByMeasure.has(t.measure)) targetsByMeasure.set(t.measure,[]);
      targetsByMeasure.get(t.measure).push({t,index});
    }
  }
  const hidden = review && !reveal ? phraseAt(phrases,selected,phraseId) : null;
  const displayed=registry.get(node) ?? [];
  const pages=latestPageOnly?displayed.slice(-1):displayed;
  for(const page of pages) for(const layout of page.pageSystems) {
    if(layout.textPlaced)continue;
    separatePrintedText(layout);
    layout.textPlaced=true;
  }
  reserveAnnotationSpace(pages,phrases,events);
  for (const {ms,back,front,bandY,captionY,rows} of pages.flatMap(page=>page.pageSystems)) {
    if (!ms.length) continue;
    back.replaceChildren();
    front.replaceChildren();
    for (const m of ms) {
      const {i,element} = m;
      const isHidden = hidden && hidden.start<=i && hidden.end>=i;
      const hiddenSpan=isHidden ? phraseEdges(m,piece,hidden) : null;
      const full=hiddenSpan && hiddenSpan.left===m.left && hiddenSpan.right===m.right;
      element.classList.toggle('is-hidden',!!full);
      element.setAttribute('aria-hidden',full ? 'true' : 'false');
      if (hiddenSpan) {
        const {x,y,width,height,rx}=bounds(hiddenSpan);
        const mask=make('rect',{x,y:y-135,width,height:height+260,rx,fill:'#eef1eb',stroke:'#c4d2c7','stroke-width':12,'stroke-dasharray':'48 40'});
        (full ? back : front).append(mask);
        if (width>1250) label(front,(hiddenSpan.left+hiddenSpan.right)/2,(m.top+m.bottom)/2+100,'Masquée','#2b5843');
        continue;
      }
      if (!plain && !review) {
        const event = events.find(e=>e.id===eventId && e.start<=i && e.end>=i) ?? events.find(e=>e.start<=i && e.end>=i);
        const phrase = phraseAt(phrases,i,phraseId);
        const section=layer==='form' && sections.find(s=>s.active && s.start<=i && s.end>=i);
        if (section) back.append(make('rect',{...bounds(m),class:'tone-'+section.tone,style:section.style,fill:toneFill,stroke:'none'}));
        if (layer==='phrases' && phrase?.id===phraseId) {
          const tone='tone-'+phrases.indexOf(phrase)%3;
          const style=colorVariables(colors[phrase.id]);
          back.append(make('rect',{...bounds(phraseEdges(m,piece,phrase)),class:tone,style,fill:toneFill,stroke:'none'}));
          if (phrase.change===i) label(front,(m.left+m.right)/2,captionY,'Variante','#81512e');
          if (phrase.end===i && phrase.endNote) {
            const circle=noteCircle(m,phraseEndNote(piece,phrase),{class:tone+' phrase-end-mark',style,'stroke-width':19,'pointer-events':'none'});
            if (circle) {circle.style.stroke=toneInk;front.append(circle);}
          }
        }
        if (layer==='harmony' && event || layer==='rhythm' && selected===i) {
          const tone='tone-'+(layer==='harmony'?event.tone:0);
          back.append(make('rect',{...bounds(m),class:tone,fill:toneFill,stroke:'none'}));
          if (selected===i) back.append(make('rect',{...bounds(m),class:tone,fill:'none',stroke:toneEdge,'stroke-width':20}));
        }
        for (const span of motifBands.filter(b=>b.start<=i && i<=b.end)) {
          const variation=differences.has(i);
          back.append(make('rect',{...bounds(phraseEdges(m,piece,span)),class:variation?'tone-variation':'tone-repeat',fill:toneFill,stroke:'none'}));
          for (const note of span.notes.filter(n=>n.measure===i && match.changedNotes.get(i)?.has(n.id))) {
            const circle=noteCircle(m,note,{class:'tone-variation motif-change-mark',stroke:toneEdge,'stroke-width':25,'pointer-events':'none'});
            if (circle) front.append(circle);
          }
        }
        if (layer === 'rhythm' && i === selected) {
          const notes = piece.measures[i];
          const rhythm = rhythmData(notes,pickupOffset(notes,i));
          for (const cell of rhythm.cells) {
            const simult=rhythm.simultaneous.some(t=>Math.abs(t-cell.time)<.008);
            if (rhythm.divisions>6 && !cell.beat && !simult) continue;
            const x=xFor(cell.time,m,notes);
            if (cell.beat) back.append(make('line',{x1:x,y1:m.top,x2:x,y2:m.bottom+130,stroke:'#6f9c84','stroke-width':12,'stroke-dasharray':'42 36'}));
            label(front,x,captionY,simult ? '◆ '+cell.label : cell.label,'#2b5843');
          }
        }
      }
      const clickable = make('rect',{...bounds(m),class:'measure-focus','data-index':i,role:'button',tabindex:'0','aria-label':`Mesure ${piece.measures[i].number}`});
      clickable.addEventListener('click',()=>callbacks.measure(i));
      clickable.addEventListener('keydown',e=>{
        if (e.key==='Enter'||e.key===' ') {
          e.preventDefault();
          callbacks.measure(i);
          node.querySelector(`.measure-focus[data-index="${i}"]`)?.focus({preventScroll:true});
        }
      });
      front.append(clickable);
      if(!review && callbacks.chord) {
        for(const harmony of element.querySelectorAll('.harm')) {
          const box=relativeBox(harmony,front.parentElement);
          if(!box.width||!box.height)continue;
          const hit=make('rect',{x:box.x-50,y:box.y-65,width:Math.max(300,box.width+100),height:Math.max(320,box.height+130),rx:40,class:'chord-edit-hit',role:'button',tabindex:'0','data-edit-chord':i,'aria-label':`Modifier l’accord ${harmony.textContent.trim()}, mesure ${piece.measures[i].number}`});
          const edit=()=>callbacks.chord(i);
          hit.addEventListener('click',edit);
          hit.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();edit();}});
          front.append(hit);
        }
      }
      for (const {t,index} of targetsByMeasure.get(i) ?? []) {
        const active=t===target;
        const circle=noteCircle(m,t.note,{stroke:active?'#a81724':'#c3323e','stroke-width':active?38:29});
        if (!circle) continue;
        const mark=make('g',{class:'target-mark',role:'button',tabindex:'0','aria-label':`Note cible ${noteName(t.note)}, mesure ${piece.measures[i].number}`,'aria-pressed':active?'true':'false','data-target':index});
        mark.style.cursor='pointer';
        mark.append(make('ellipse',{cx:circle.getAttribute('cx'),cy:circle.getAttribute('cy'),rx:Number(circle.getAttribute('rx'))+35,ry:Number(circle.getAttribute('ry'))+35,fill:'transparent',stroke:'none','pointer-events':'all'}),circle);
        mark.addEventListener('click',()=>callbacks.target(index));
        mark.addEventListener('keydown',e=>{
          if(e.key==='Enter'||e.key===' '){e.preventDefault();callbacks.target(index);node.querySelector(`.target-mark[data-target="${index}"]`)?.focus({preventScroll:true});}
        });
        front.append(mark);
      }
    }
    if (plain || review) continue;
    const bands = layer==='phrases' ? phrases.map((p,k)=>({...p,name:p.label,tone:k%3,style:colorVariables(colors[p.id]),active:p.id===phraseId})) :
      layer==='form' ? sections.map(s=>({...s,name:s.label,tag:s.label})) :
      layer==='harmony' ? events.map(e=>({...e,name:e.name,tone:e.tone,active:e.id===eventId})) : motifBands;
    const occupied=Array.from({length:rows},()=>[]);
    for (const band of bands.sort((a,b)=>Number(b.active)-Number(a.active) || a.start-b.start || a.end-b.end)) {
      const span = ms.filter(m=>m.i>=band.start && m.i<=band.end);
      if (!span.length) continue;
      const first=span[0],last=span.at(-1);
      const partial=layer==='phrases' || layer==='motifs';
      const firstEdge=partial ? phraseEdges(first,piece,band) : first;
      const lastEdge=partial ? phraseEdges(last,piece,band) : last;
      const x1=firstEdge.left+46;
      const x2=Math.max(x1+45,lastEdge.right-46);
      const slot=occupied.findIndex(lane=>lane.every(([left,right])=>x2+25<=left || x1-25>=right));
      if (slot<0) continue;
      occupied[slot].push([x1,x2]);
      const y=bandY-slot*rowPitch;
      const clickable=make('g',{class:`annotation-band tone-${band.tone}`,style:band.style ?? '',tabindex:'0',role:'button','aria-label':`${band.name}, mesures ${piece.measures[band.start].number} à ${piece.measures[band.end].number}`});
      clickable.style.cursor='pointer';
      clickable.append(make('rect',{x:x1,y:y-210,width:x2-x1,height:325,rx:50,fill:'transparent',stroke:'none','pointer-events':'all'}));
      clickable.append(make('path',{class:'annotation-bracket',d:`M${x1} ${y+115}V${y}H${x2}V${y+115}`,fill:'none',stroke:band.active?toneInk:toneEdge,'stroke-width':band.active?34:26,'stroke-linecap':'round'}));
      front.append(clickable);
      const available=x2-x1-120;
      if (available>260) {
        const tag=layer==='phrases' || band.name.length<=21 ? band.name : band.tag;
        const center=(x1+x2)/2;
        const badge=make('rect',{y:y-205,height:322,rx:65,fill:toneFill,stroke:'none'});
        clickable.append(badge);
        const text=label(clickable,center,y+40,tag,toneInk);
        if (text.getComputedTextLength()+150>available && tag!==band.tag && band.tag) text.textContent=band.tag;
        const naturalWidth=text.getComputedTextLength();
        const badgeWidth=Math.min(available,Math.max(365,naturalWidth+160));
        if (naturalWidth+120>badgeWidth) {
          text.setAttribute('textLength',badgeWidth-120);
          text.setAttribute('lengthAdjust','spacingAndGlyphs');
        }
        badge.setAttribute('x',center-badgeWidth/2);
        badge.setAttribute('width',badgeWidth);
      }
      const select = ()=>{
        if (layer==='phrases') callbacks.phrase(band.id);
        else if (layer==='form') callbacks.section(band.id);
        else if (layer==='harmony') callbacks.event(band.id);
        else callbacks.measure(band.start);
      };
      clickable.addEventListener('click',select);
      clickable.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select();}});
    }
  }
}

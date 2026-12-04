import {bluesForm,pickupOffset,rhythmStep} from './music.js';

const letter = index => index<26 ? String.fromCharCode(65+index) : String(index+1);
const timeKey = value => Math.round(value*96);
const mod = n => (n%12+12)%12;
const pickup={start:0,end:0,label:'Anacrouse',group:-1};
const statedBluesLength=title=>Number(/\bblues\b[^0-9\n]{0,40}\b(12|16)\s+(?:mesures|bars)\b/i.exec(title)?.[1] ??
  /\b(12|16)[-‑–\s]+bar\s+blues\b/i.exec(title)?.[1]);
const repeatStart = measure => measure.repeat.includes('Début de reprise');
const repeatEnd = measure => measure.repeat.includes('Fin de reprise');

function assignSectionIds(sections) {
  return sections.map((section,i)=>({...section,id:'f'+i}));
}

function bluesLengthFromBarlines(measures) {
  const internal=measures.flatMap((m,i)=>i>0 && (repeatStart(m) || repeatEnd(measures[i-1]) || measures[i-1].doubleBar)?[i]:[]);
  const candidates=[12,16].map(length=>{
    const expected=Math.floor((measures.length-1)/length);
    const aligned=internal.filter(i=>i%length===0).length;
    return {length,aligned,expected};
  }).filter(({aligned,expected})=>aligned>=2 && aligned>=Math.ceil(expected*2/3) && aligned>internal.length-aligned);
  candidates.sort((a,b)=>b.aligned-a.aligned);
  if (candidates[0]?.aligned> (candidates[1]?.aligned ?? 0)) return candidates[0].length;
}

function structuralBlues(piece,first) {
  const measures=piece.measures.slice(first);
  const title=piece.title ?? '';
  const shape=bluesForm({...piece,measures});
  if (shape) return {length:shape.length,source:'Enchaînement des accords du blues'};
  const stated=statedBluesLength(title);
  const opening=measures.slice(0,2).flatMap(m=>m.chords).find(c=>c.dominant && !c.inferred);
  const marked=/\bblues\b/i.test(title) || piece.feel==='blues';
  const markedLength=marked && bluesLengthFromBarlines(measures);
  if (markedLength) return {length:markedLength,source:'Doubles barres et reprises régulières de la grille de blues'};
  if (!opening) {
    return stated && measures.length%stated===0 && measures.length>=stated
      ? {length:stated,source:'Longueur du chorus indiquée dans le titre',proposed:true} : null;
  }
  const contains=(bars,check)=>bars.some(m=>m.chords.some(c=>!c.inferred && check(c)));
  const degree=(chord,value)=>mod(chord.root-opening.root)===value;
  const subdominant=chord=>chord.dominant && degree(chord,5);
  const tonic=chord=>chord.dominant && degree(chord,0);
  const after=measures.slice(8,12).flatMap(m=>m.chords.filter(c=>!c.inferred));
  const turnaround=after.some((chord,i)=>chord.dominant && degree(chord,7) &&
    after.slice(0,i).some(c=>c.minor && degree(c,2)));
  const fourth=contains(measures.slice(4,6),subdominant);
  if (!fourth) {
    return stated && measures.length%stated===0 && measures.length>=stated
      ? {length:stated,source:'Longueur du chorus indiquée dans le titre',proposed:true} : null;
  }
  if (!marked && !turnaround) return null;
  if (stated && measures.length>=stated) return {length:stated,source:'Longueur du chorus et accords du blues'};
  for (const length of [12,16]) {
    const restarts=contains(measures.slice(length,length+2),tonic) &&
      (contains(measures.slice(length+4,length+6),subdominant) || measures[length-1]?.doubleBar);
    if (measures.length===length || restarts) return {length,source:'Enchaînement des accords du blues'};
  }
  return null;
}

function fingerprint(measures,harmonic) {
  const features=[];
  for (const [bar,m] of measures.entries()) {
    if (harmonic) {
      for (const c of m.chords.filter(c=>!c.inferred)) {
        features.push({bar,material:c.label,key:`${bar}:${timeKey(c.time)}:${c.label}`});
      }
    } else {
      for (const n of m.melody.filter(n=>!n.tie)) {
        features.push({bar,material:n.name.midi,key:`${bar}:${timeKey(n.start)}:${n.name.midi}:${timeKey(n.length)}`});
      }
    }
  }
  return features;
}

function similarity(a,b) {
  const reference=new Set(a.map(n=>n.key));
  return b.filter(n=>reference.has(n.key)).length/Math.max(a.length,b.length,1);
}

function related(a,b,width,harmonic) {
  const minimum=Math.min(a.length,b.length);
  const distinct=new Set(a.map(n=>n.material)).size;
  if (minimum<4 || distinct<(harmonic?2:3)) return 0;
  const full=similarity(a,b);
  if (full===1) return full;
  const start=Math.min(4,Math.ceil(width/2));
  const beginning=similarity(a.filter(n=>n.bar<start),b.filter(n=>n.bar<start));
  if (full>=.63 && beginning>=.76) return full;
  if (harmonic || width<8 || full<.5) return 0;
  // An ending can change over several bars while the theme remains identifiable.
  const core=Math.ceil(width*.6);
  const opening=a.filter(n=>n.bar<core),answer=b.filter(n=>n.bar<core);
  const occupied=new Set(opening.map(n=>n.bar)).size;
  const prefix=similarity(opening,answer);
  return occupied>=core-1 && opening.length>=7 && prefix>=.89 ? (prefix+full)/2 : 0;
}

function repeatedSections(measures,first) {
  const harmonic=!measures.some(m=>m.melody.length);
  let best;
  for (const width of [8,4,12,16]) {
    const count=(measures.length-first)/width;
    if (!Number.isInteger(count) || count<2 || count>8) continue;
    const themes=[];
    const chunks=[];
    let repetitions=0,agreement=0;
    for (let n=0;n<count;n++) {
      const start=first+n*width;
      const features=fingerprint(measures.slice(start,start+width),harmonic);
      const relationships=themes.map(theme=>related(theme.features,features,width,harmonic));
      const match=Math.max(0,...relationships);
      let group=relationships.indexOf(match),label;
      if (match) {
        const original=themes[group];
        label=original.label+(match===1?'':'′');
        repetitions++;
        agreement+=match;
      } else {
        group=themes.length;
        label=letter(group);
        themes.push({label,features});
      }
      chunks.push({start,end:start+width-1,label,group});
    }
    if (!repetitions) continue;
    // In a 32-bar song, prefer four eight-bar themes over recurring four-bar fragments.
    const score=agreement/repetitions+.25*repetitions/count+(count===4 ? .22 : 0)+(width===8 ? .12 : 0);
    if (!best || score>best.score) best={chunks,score,harmonic};
  }
  return best;
}

function paddedPickup(measures) {
  const opening=measures[0],attacks=opening.melody.filter(n=>!n.tie);
  if (!attacks.length || !measures[1]?.melody.length) return false;
  const pulse=rhythmStep(opening),last=attacks.at(-1);
  if (attacks[0].start<pulse*.48 || attacks.length>3 ||
    last.start+last.length<opening.duration-.015 || opening.chords.some(c=>!c.inferred && c.time<attacks[0].start-.015)) return false;
  // Some editions put the pickup in a full bar with a rest. Look for its
  // reappearance before a later theme, or a full recurring form just after it.
  const signature=fingerprint([opening],false);
  return [4,8,12,16,24,32].some(index=>measures[index] &&
    similarity(signature,fingerprint([measures[index]],false))===1) || !!repeatedSections(measures,1);
}

export function analyzeForm(piece) {
  const ms=piece.measures;
  if (!ms.length) return {label:'Forme à confirmer',source:'',sections:[]};
  const first=ms.length>1 && (pickupOffset(ms[0],0)>.015 || paddedPickup(ms)) ? 1 : 0;
  const finish=(label,source,sections,extra={})=>({...extra,label,source,
    sections:assignSectionIds(first?[pickup,...sections]:sections)});
  const blues=structuralBlues(piece,first);
  if (blues) {
    const sections=[];
    for (let start=first;start<ms.length;start+=blues.length) {
      const end=Math.min(start+blues.length-1,ms.length-1);
      const partial=end-start+1<blues.length;
      sections.push({start,end,label:`Chorus ${sections.length+1}`,group:0,partial});
    }
    const last=sections.at(-1);
    return finish(`Blues en ${blues.length} mesures`,blues.source,sections,
      {choruses:sections.length-Number(last.partial),partial:last.partial,proposed:blues.proposed});
  }

  const written=ms.flatMap((m,i)=>m.rehearsal && i>=first?[{start:i,label:m.rehearsal}]:[]);
  if (written.length>=2) {
    if (written[0].start>first) written.unshift({start:first,label:'Début'});
    const family=label=>/^[A-Z]\d+$/.test(label) ? label[0] : label.replace(/['’′]$/,'');
    const names=[...new Set(written.map(section=>family(section.label)))];
    const sections=written.map((part,i)=>({...part,end:(written[i+1]?.start??ms.length)-1,group:names.indexOf(family(part.label))}));
    return finish(written.map(s=>s.label).join(' – '),'Repères inscrits dans la partition',sections);
  }
  const repeats=repeatedSections(ms,first);
  if (repeats) return finish(repeats.chunks.map(s=>s.label).join(''),
    repeats.harmonic?'Accords et reprises de la grille':'Reprises et variantes de la mélodie',repeats.chunks,{proposed:true});

  const starts=[first];
  for (let i=first+4;i<=ms.length-4;i++) {
    if (i-starts.at(-1)<4) continue;
    if (repeatStart(ms[i]) || repeatEnd(ms[i-1]) || ms[i-1].doubleBar) starts.push(i);
  }
  if (starts.length>1) return finish('Sections repérées','Barres de reprise et doubles barres',
    starts.map((start,group)=>({start,end:(starts[group+1]??ms.length)-1,label:letter(group),group})));
  return finish('Forme à confirmer','', [{start:first,end:ms.length-1,label:'Ensemble',group:0}]);
}

export function checkForm(value,count) {
  if (!value || typeof value.label!=='string' || value.label.length>120 || !Array.isArray(value.sections) ||
    !value.sections.length || value.sections.length>count) throw Error('La forme est incomplète.');
  let next=0;
  const sections=value.sections.map(section=>{
    if (!section || typeof section.label!=='string' || !section.label.trim() || section.label.length>40 ||
      section.start!==next || !Number.isInteger(section.end) || section.end<section.start || section.end>=count) {
      throw Error('Les sections doivent couvrir toutes les mesures dans l’ordre.');
    }
    next=section.end+1;
    return {start:section.start,end:section.end,label:section.label.trim()};
  });
  if (next!==count) throw Error('La dernière section doit aller jusqu’à la fin du morceau.');
  return {label:value.label.trim(),sections};
}

export function customForm(value,count) {
  const {label,sections}=checkForm(value,count);
  const family=label=>label.replace(/['’′]+$/,'');
  const groups=[...new Set(sections.map(s=>family(s.label)))];
  return {label:label || sections.map(s=>s.label).join(' – '),source:'Forme personnalisée',
    sections:assignSectionIds(sections.map(s=>({...s,group:groups.indexOf(family(s.label))})))};
}

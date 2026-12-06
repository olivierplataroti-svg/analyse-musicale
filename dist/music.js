import {parseChordSymbol} from './chords.js';
import {annotate,tokens} from './recognition/annotate.js';
import {applyTonality} from './tonality.js';

const natural = {C:0,D:2,E:4,F:5,G:7,A:9,B:11};
const french = {C:'do',D:'ré',E:'mi',F:'fa',G:'sol',A:'la',B:'si'};
const mod = n => (n%12+12)%12;
const child = (node, name) => [...(node?.children ?? [])].find(item => item.localName === name);
const str = (node, name) => child(node, name)?.textContent.trim() || '';
const num = (node, name, fallback = 0) => {
  const value = Number(str(node, name));
  return str(node, name) && Number.isFinite(value) ? value : fallback;
};
const alteration = n => n === 0 ? '' : n > 0 ? '♯'.repeat(Math.min(n, 2)) : '♭'.repeat(Math.min(-n, 2));
export const letterName = name => name ? (french[name[0]] ?? name[0]) + name.slice(1) : '';
const qualitySuffix = {major:'',minor:'m','dominant':'7','major-seventh':'maj7','minor-seventh':'m7','half-diminished':'m7♭5',diminished:'°','diminished-seventh':'°7',augmented:'+', 'major-sixth':'6','minor-sixth':'m6','minor-major':'mMaj7','major-ninth':'maj9','minor-ninth':'m9','major-11th':'maj11','minor-11th':'m11','major-13th':'maj13','minor-13th':'m13','dominant-ninth':'9','dominant-11th':'11','dominant-13th':'13','suspended-fourth':'sus4','suspended-second':'sus2',none:''};
function pitch(node, prefix) {
  const step = str(node, prefix ? prefix+'-step' : 'step');
  if (!(step in natural)) return null;
  const alt = num(node, prefix ? prefix+'-alter' : 'alter');
  const octave=num(node,'octave',4);
  return {pc:mod(natural[step]+alt), label:step+alteration(alt), octave, midi:12*(octave+1)+natural[step]+alt};
}
function readChord(node, time) {
  const root = pitch(child(node,'root'),'root');
  const bass = pitch(child(node,'bass'),'bass');
  if (!root || str(node,'kind') === 'none') return null;
  const kind=str(node,'kind');
  const suffix=qualitySuffix[kind] ?? {'major-minor':'mMaj7','augmented-seventh':'aug7',power:'5'}[kind] ?? '';
  const printed=child(node,'kind')?.getAttribute('text');
  const printedChord=printed!==null && printed!==undefined && parseChordSymbol(root.label+printed);
  const printedKind=printedChord?.kind;
  const base=printedKind && (printedKind===kind || kind==='other')
    ? printed : suffix;
  const degrees=[...node.children].filter(n=>n.localName==='degree');
  const extra=degrees.map(degree=>{
    const value=num(degree,'degree-value'),alter=num(degree,'degree-alter');
    if (printedChord?.degrees.some(item=>item.value===value && item.alter===alter && item.type===str(degree,'degree-type'))) return '';
    const text=(alter>0?'#':alter<0?'b':'')+value;
    if (str(degree,'degree-type')==='subtract') return 'omit'+value;
    return alter?text:'add'+value;
  }).filter(text=>text && !base.replace(/[()♭♯]/g,c=>c==='♭'?'b':c==='♯'?'#':'').includes(text)).join('');
  return fromName(root.label+base+extra+(bass ? '/'+bass.label : ''), time);
}
function fromName(token, time = 0) {
  const solfege=/^(do|ré|re|mi|fa|sol|la|si)(?=[#♯b♭\d/(]|m|M|dim|aug|sus|add|$)/i.exec(token);
  const value=solfege ? Object.keys(french).find(key=>french[key]===solfege[0].toLowerCase().replace(/^re$/,'ré'))+token.slice(solfege[0].length)
    : token.replace(/^[a-g]/,letter=>letter.toUpperCase());
  const parsed=parseChordSymbol(value);
  if (!parsed || parsed.none) return null;
  const {step,alter,bassStep}=parsed;
  const suffix=parsed.quality;
  const root = mod(natural[step]+alter);
  const diminished = /dim/.test(suffix) || parsed.kind==='half-diminished';
  const minor = /^(m(?!aj)|min|−|-)/.test(suffix) && !diminished;
  const major = !minor && !diminished && !/(aug|\+|sus)/i.test(suffix);
  const dominant = /^dominant(?:-|$)/.test(parsed.kind) || parsed.kind==='augmented-seventh';
  const name = parsed.symbol;
  const third = /sus|^5$/.test(suffix) ? null : minor || diminished ? 3 : 4;
  const fifth = diminished || /b5/.test(suffix) ? 6 : /aug|\+|#5/.test(suffix) ? 8 : 7;
  const seventh = /maj(?:7|9|11|13)/i.test(suffix)
    ? 11 : /dim7/.test(suffix) ? 9 : /^(?:m|aug)?(?:7|9|11|13)/.test(suffix) ? 10 : null;
  const sixth = /6/.test(suffix) && !/(?:b|#)6/.test(suffix) ? 9 : null;
  return {root, label:name.replaceAll('#','♯').replaceAll('b','♭'), time, diminished, minor, major, dominant, inverted:!!bassStep,third,fifth,seventh,sixth};
}
export const chordFromName=fromName;
const majorKeys = ['C♭','G♭','D♭','A♭','E♭','B♭','F','C','G','D','A','E','B','F♯','C♯'];
const minorKeys = ['A♭','E♭','B♭','F','C','G','D','A','E','B','F♯','C♯','G♯','D♯','A♯'];
const capitalize = s => s ? s[0].toUpperCase()+s.slice(1) : s;
const tonicName = (tonic, minor) => capitalize(letterName(tonic))+' '+(minor?'mineur':'majeur');
export function bluesForm(piece) {
  const ms=piece.measures;
  const opening=ms[0]?.chords[0];
  if (!opening?.dominant || ms.length<12) return null;
  const matches=(start,offset,degree)=>{
    const chord=ms[start+offset]?.chords[0];
    return chord?.dominant && mod(chord.root-opening.root)===degree;
  };
  if (!matches(0,4,5) || !matches(0,8,7)) return null;
  const complete=(length,start)=>matches(start,0,0) && matches(start,4,5) && matches(start,8,7) && start+length<=ms.length;
  const stated=/\b(12|16)\s+mesures\b/i.exec(piece.title)?.[1];
  const length=[Number(stated),12,16].find(n=>[12,16].includes(n) &&
    (ms.length===n || complete(n,n) || n===Number(stated) && ms.length>=n));
  if (!length) return null;
  const rootName=/^[A-G][♭♯]?/.exec(opening.label)[0];
  return {length,root:opening.root,rootName,center:capitalize(letterName(rootName)),complete:start=>complete(length,start)};
}
function getKey(node) {
  if (!node || !str(node,'fifths')) return null;
  const index = num(node,'fifths')+7;
  const major = majorKeys[index];
  if (!major) return null;
  const mode = str(node,'mode');
  if (mode === 'minor' || mode === 'major') {
    const tonic = mode === 'minor' ? minorKeys[index] : major;
    return {root:fromName(tonic).root, label:tonicName(tonic, mode === 'minor'),mode,declared:true};
  }
  return {root:null,label:'Armure de '+capitalize(letterName(major)), candidates:[major,minorKeys[index]]};
}
function normalizeXML(doc) {
  const root = doc.documentElement;
  if (root.localName === 'score-partwise') return doc;
  if (root.localName !== 'score-timewise') throw Error('Ce fichier ne contient pas de partition MusicXML.');
  const result = document.implementation.createDocument(null, 'score-partwise');
  for (const attr of root.attributes) result.documentElement.setAttribute(attr.name,attr.value);
  const parts = new Map();
  for (const source of root.children) {
    if (source.localName !== 'measure') {
      result.documentElement.append(result.importNode(source,true));
      continue;
    }
    for (const original of source.children) {
      if (original.localName !== 'part') continue;
      const id = original.getAttribute('id');
      if (!parts.has(id)) {
        const part = result.createElement('part');
        part.id = id;
        part.setAttribute('id',id);
        parts.set(id,part);
      }
      const target = result.createElement('measure');
      for (const attr of source.attributes) target.setAttribute(attr.name,attr.value);
      target.append(...[...original.children].map(node => result.importNode(node,true)));
      parts.get(id).append(target);
    }
  }
  result.documentElement.append(...parts.values());
  return result;
}
export const genericGridLabel = value => /^grille\s+d[’'ʼ]accords$/iu.test(value.trim());
export const displayTitle = value => value.replace(/\s+[—–-]\s+grille\s+d[’'ʼ]accords\s*$/iu,'').trim() || value;
export function completeScoreTitle(workTitle,movementTitle,filename='') {
  const file=filename.replace(/\.[^.]+$/,'').replaceAll('_',' ').trim();
  const first=workTitle || movementTitle || file;
  if (!/(?:\.{3}|…)\s*$/.test(first)) return first;
  const normalize=s=>s.normalize('NFD').replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]/gu,'').toLowerCase();
  const prefix=normalize(first.replace(/(?:\.{3}|…)\s*$/,''));
  return [movementTitle,file].find(s=>s && !/(?:\.{3}|…)\s*$/.test(s) && normalize(s).startsWith(prefix)) || first;
}
const noteId = (part, measure, index) => `em-note-${part}-${measure}-${index}`;

function addEstimatedSymbols(doc, node, measure) {
  const make = (name, value) => {
    const element=doc.createElementNS(node.namespaceURI,name);
    if (value!==undefined) element.textContent=String(value);
    return element;
  };
  const makePitch = (type,pitch) => {
    const element=make(type);
    const alter=[...pitch.slice(1)].reduce((total,sign)=>total+(sign==='♯'?1:-1),0);
    element.append(make(type+'-step',pitch[0]));
    if (alter) element.append(make(type+'-alter',alter));
    return element;
  };
  const insertBefore=[...node.children].find(n=>['note','backup','forward','harmony','barline'].includes(n.localName));
  for (const chord of measure.chords.filter(chord=>chord.inferred)) {
    const symbol=make('harmony');
    symbol.append(makePitch('root',chord.rootName),make('kind',chord.xmlKind));
    if (chord.bassName) symbol.append(makePitch('bass',chord.bassName));
    if (chord.time) symbol.append(make('offset',Math.round(chord.time*measure.divisions)));
    node.insertBefore(symbol,insertBefore ?? null);
  }
}

function addCustomSymbols(doc,node,measure) {
  const make=(name,text)=>{const el=doc.createElementNS(node.namespaceURI,name);if(text!==undefined)el.textContent=String(text);return el;};
  const anchor=[...node.children].find(n=>['note','backup','forward','barline'].includes(n.localName));
  const entries=[...measure.chords.map(c=>({time:c.time,symbol:c.label})),...(measure.noChordTimes??[]).map(time=>({time,symbol:'N.C.'}))].sort((a,b)=>a.time-b.time);
  if (!entries.length) return;
  for (const entry of entries) {
    const parsed=parseChordSymbol(entry.symbol),harmony=make('harmony');
    harmony.setAttribute('data-custom','true');
    if(!parsed.none) {
      const root=make('root');root.append(make('root-step',parsed.step));
      if(parsed.alter)root.append(make('root-alter',parsed.alter));harmony.append(root);
    }
    const kind=make('kind',parsed.none?'none':parsed.kind);
    kind.setAttribute('text',parsed.none?'N.C.':parsed.degrees.length?parsed.base:parsed.suffix);
    harmony.append(kind);
    if(parsed.bassStep) {
      const bass=make('bass');bass.append(make('bass-step',parsed.bassStep));
      if(parsed.bassAlter)bass.append(make('bass-alter',parsed.bassAlter));harmony.append(bass);
    }
    for (const degree of parsed.degrees??[]) {
      const el=make('degree');el.append(make('degree-value',degree.value),make('degree-alter',degree.alter),make('degree-type',degree.type));harmony.append(el);
    }
    if(entry.time) harmony.append(make('offset',Math.round(entry.time*measure.divisions)));
    node.insertBefore(harmony,anchor??null);
  }
}

const beamDepth={eighth:1,'16th':2,'32nd':3,'64th':4,'128th':5,'256th':6};
function addBeams(run) {
  if (run.length<2) return;
  for (const [index,{node,depth}] of run.entries()) {
    const previous=run[index-1],next=run[index+1];
    const before=[...node.children].find(n=>['notations','lyric','play','listen'].includes(n.localName));
    for (let level=1;level<=depth;level++) {
      const joinsLeft=previous?.depth>=level,joinsRight=next?.depth>=level;
      const mode=joinsLeft ? joinsRight?'continue':'end' : joinsRight?'begin' : index===0?'forward hook':'backward hook';
      const beam=node.ownerDocument.createElementNS(node.namespaceURI,'beam');
      beam.setAttribute('number',String(level));
      beam.textContent=mode;
      node.insertBefore(beam,before ?? null);
    }
  }
}

function groupRecognizedNotes(nodes,measure,partIndex,index) {
  const byId=new Map(measure.notes.filter(n=>n.part===partIndex).map(n=>[n.id,n]));
  const voices=new Map();
  for (const node of nodes) {
    const note=byId.get(node.getAttribute('id'));
    if (!note || child(node,'chord')) continue;
    const key=`${note.staff}/${note.voice}`;
    if (!voices.has(key)) voices.set(key,[]);
    voices.get(key).push({node,note,depth:note.name && str(node,'stem')!=='none' ? beamDepth[str(node,'type')] ?? 0 : 0});
  }
  const pulse=rhythmStep(measure);
  const span=measure.beats===4 && measure.beatType===4 ? 2 : pulse;
  const offset=pickupOffset(measure,index);
  for (const voice of voices.values()) {
    if (voice.some(({node})=>child(node,'beam'))) continue;
    let run=[];
    for (const entry of voice.sort((a,b)=>a.note.start-b.note.start)) {
      const {node,note,depth}=entry;
      const tuplet=child(node,'time-modification');
      const tupletMarks=[...(child(node,'notations')?.children ?? [])].filter(n=>n.localName==='tuplet');
      entry.bucket=Math.floor((note.start+offset+.0001)/(tuplet ? pulse : span));
      entry.ratio=tuplet ? str(tuplet,'actual-notes')+'/'+str(tuplet,'normal-notes') : '';
      const previous=run.at(-1);
      if (previous && (!depth || previous.bucket!==entry.bucket || previous.ratio!==entry.ratio ||
        Math.abs(previous.note.start+previous.note.length-note.start)>.0001 ||
        tupletMarks.some(n=>n.getAttribute('type')==='start'))) {
        addBeams(run);
        run=[];
      }
      if (depth) run.push(entry);
      if (tupletMarks.some(n=>n.getAttribute('type')==='stop')) {
        addBeams(run);
        run=[];
      }
    }
    addBeams(run);
  }
}

function completeAccidentals(nodes,measure,partIndex,keys) {
  const symbols={'-2':'flat-flat','-1':'flat',0:'natural',1:'sharp',2:'double-sharp'};
  const noteById=new Map(nodes.map(node=>[node.getAttribute('id'),node]));
  const previous=new Map();
  const notes=measure.notes.filter(n=>n.part===partIndex && n.name).sort((a,b)=>a.start-b.start);
  for (const note of notes) {
    const node=noteById.get(note.id);
    if (!node || note.tie) continue;
    const pitchNode=child(node,'pitch');
    const step=str(pitchNode,'step'),alter=num(pitchNode,'alter');
    const key=`${note.staff}/${step}/${note.name.octave}`;
    const fifths=keys.get(note.staff) ?? keys.get(0) ?? 0;
    const armure=fifths>0 && 'FCGDAEB'.slice(0,fifths).includes(step) ? 1 :
      fifths<0 && 'BEADGCF'.slice(0,-fifths).includes(step) ? -1 : 0;
    if (symbols[alter] && alter!==(previous.get(key) ?? armure) && !child(node,'accidental')) {
      const sign=node.ownerDocument.createElementNS(node.namespaceURI,'accidental');
      sign.textContent=symbols[alter];
      const after=[...node.children].find(n=>['time-modification','stem','notehead','notehead-text','staff','beam','notations','lyric','play','listen'].includes(n.localName));
      node.insertBefore(sign,after ?? null);
    }
    previous.set(key,alter);
  }
}

export function scoreLayout(piece) {
  const doc = new DOMParser().parseFromString(piece.xml,'application/xml');
  const encoding=child(child(doc.documentElement,'identification'),'encoding');
  const recognized=[...(encoding?.children ?? [])].some(n=>n.localName==='software' && n.textContent.trim().toLowerCase()==='homr');
  for (const meta of doc.querySelectorAll('score-part')) {
    if (!genericGridLabel(str(meta,'part-name'))) continue;
    child(meta,'part-name').textContent='';
    for (const item of meta.children) {
      if (/^part-(name-display|abbreviation|abbreviation-display)$/.test(item.localName) && genericGridLabel(item.textContent)) item.textContent='';
    }
  }
  [...doc.querySelectorAll('part')].forEach((part, partIndex)=>{
    const keys=new Map();
    [...part.children].filter(node=>node.localName==='measure').forEach((measure, i)=>{
      const children=[...measure.children];
      for (const print of children.filter(node=>node.localName==='print')) {
        print.removeAttribute('new-system');
        print.removeAttribute('new-page');
      }
      if (i>0 && i%4===0) {
        const print=child(measure,'print') ?? doc.createElementNS(measure.namespaceURI,'print');
        if (!print.parentNode) measure.prepend(print);
        print.setAttribute('new-system','yes');
      }
      const notes=children.filter(node=>node.localName==='note');
      notes.forEach((node,j)=>node.setAttribute('id',noteId(partIndex,i,j)));
      const info=piece.measures[i];
      if (!info) return;
      if (recognized) {
        for (const attr of children.filter(n=>n.localName==='attributes')) {
          for (const key of [...attr.children].filter(n=>n.localName==='key')) {
            keys.set(Number(key.getAttribute('number'))||0,num(key,'fifths'));
          }
        }
        completeAccidentals(notes,info,partIndex,keys);
        groupRecognizedNotes(notes,info,partIndex,i);
      }
      if (info.customChords) {
        for(const harmony of [...measure.children].filter(n=>n.localName==='harmony')) harmony.remove();
        if(partIndex===0) addCustomSymbols(doc,measure,info);
      } else if (partIndex===0) addEstimatedSymbols(doc,measure,info);
    });
  });
  return new XMLSerializer().serializeToString(doc);
}

export function parseXML(xml, filename) {
  const input = new DOMParser().parseFromString(xml, 'application/xml');
  if (input.querySelector('parsererror')) throw Error('Le fichier XML est illisible.');
  const doc = normalizeXML(input);
  const chordText=doc.querySelector('miscellaneous-field[name="chord-text"]');
  if (chordText) {
    try {annotate(doc,JSON.parse(chordText.textContent).map(tokens),{chordsOnly:true});} catch { /* Keep the saved chords if metadata is incomplete. */ }
  }
  const root = doc.documentElement;
  const parts = [...root.children].filter(node => node.localName === 'part');
  const measures = [];
  parts.forEach((part, partIndex) => {
    let div = 1, beats = 4, beatType = 4, key = null;
    [...part.children].filter(node => node.localName === 'measure').forEach((measure, i) => {
      let time = 0, last = 0, duration = 0;
      const children = [...measure.children];
      if (!measures[i]) measures[i] = {number:measure.getAttribute('number') || String(i+1), notes:[], chords:[], repeat:[], directions:[]};
      const current = measures[i];
      let noteIndex=0;
      for (const node of children) {
        if (node.localName==='note') {
          noteIndex++;
          const original=node.getAttribute('id');
          if (/-p\d+-\d+-\d+$/.test(original??'')) node.setAttribute('data-source-id',original);
        }
        if (node.localName === 'attributes') {
          div = Math.max(1,num(node,'divisions', div));
          const meter = child(node,'time');
          if (meter) {
            beats = str(meter,'beats').split('+').reduce((n,x) => n+(Number(x)||0),0) || beats;
            beatType = Math.max(1,num(meter,'beat-type', beatType));
          }
          if (child(node,'key')) key = getKey(child(node,'key'));
        } else if (node.localName === 'backup' || node.localName === 'forward') {
          time += num(node,'duration')/div*(node.localName === 'backup' ? -1 : 1);
          duration = Math.max(duration,time);
        } else if (node.localName === 'note' && !child(node,'grace')) {
          const chord = !!child(node,'chord');
          const start = chord ? last : time;
          const length = num(node,'duration')/div;
          const name = pitch(child(node,'pitch'));
          const notations=child(node,'notations');
          const ties=[...node.children,...(notations?.children ?? [])].filter(el=>['tie','tied'].includes(el.localName));
          const tie=ties.some(el=>['stop','continue'].includes(el.getAttribute('type')));
          current.notes.push({id:noteId(partIndex,i,noteIndex-1),start,length,name,tie,type:str(node,'type'),fermata:!!child(notations,'fermata'),
            staff:num(node,'staff',1),voice:str(node,'voice') || '1',part:partIndex});
          if (!chord) {
            last = start;
            time += length;
            duration = Math.max(duration,time);
          }
        } else if (node.localName === 'harmony') {
          const at=Math.max(0,time+num(node,'offset')/div);
          if (str(node,'kind')==='none') {
            current.noChord=true;
            (current.noChordTimes ??= []).push(at);
          }
          const chord = readChord(node,at);
          if (chord && !current.chords.some(other => other.time === chord.time && other.label === chord.label)) current.chords.push(chord);
        } else if (node.localName === 'barline' && partIndex === 0) {
          const direction = child(node,'repeat')?.getAttribute('direction');
          if (direction) current.repeat.push(direction === 'forward' ? 'Début de reprise' : 'Fin de reprise');
          const ending = child(node,'ending');
          if (ending?.getAttribute('type') === 'start') current.repeat.push('Fin alternative '+ending.getAttribute('number'));
          if (node.getAttribute('location')!=='left' && ['light-light','light-heavy','heavy-heavy'].includes(str(node,'bar-style'))) current.doubleBar=true;
          if (child(node,'fermata')) current.fermata=true;
        } else if (node.localName === 'direction' && partIndex === 0) {
          const type = child(node,'direction-type');
          const words = str(type,'words');
          const tempo = Number(child(node,'sound')?.getAttribute('tempo') || str(child(type,'metronome'),'per-minute'));
          const rehearsal=[...node.children].map(d=>str(d,'rehearsal')).find(Boolean);
          if (rehearsal && !current.rehearsal) current.rehearsal=rehearsal;
          if (words && !current.directions.includes(words)) current.directions.push(words);
          if (tempo && !current.directions.includes(tempo+' BPM')) current.directions.push(tempo+' BPM');
        }
      }
      if (partIndex === 0 || !current.beats) Object.assign(current,{beats,beatType,key,divisions:div, duration:duration || beats*4/beatType});
      current.duration = Math.max(current.duration,duration);
    });
  });
  if (!measures.length) throw Error('Aucune mesure trouvée dans le fichier.');
  if (measures.length > 700) throw Error('Cette version accepte jusqu’à 700 mesures par fichier.');
  const title=completeScoreTitle(str(child(root,'work'),'work-title'),str(root,'movement-title'),filename);
  const form=bluesForm({title,measures});
  const supportedChoruses=new Set();
  if (form) for (let start=form.length;start<measures.length;start+=form.length) {
    const written=measures.slice(start,start+form.length).flatMap((m,offset)=>m.chords[0]?.time===0?[{chord:m.chords[0],offset}]:[]);
    if (form.complete(start) || written.length>=4 && written.every(({chord,offset})=>chord.root===measures[offset].chords[0]?.root)) supportedChoruses.add(start);
  }
  for (const [index,m] of measures.entries()) {
    const treble = m.notes.filter(n => n.part === 0 && n.staff === 1);
    const voice = [...new Set(treble.map(n => n.voice))].find(candidate => treble.some(n => n.voice === candidate && n.name));
    const attacks=new Map();
    for (const note of treble.filter(n=>n.voice===voice && n.name)) {
      if (!attacks.has(note.start) || note.name.midi>attacks.get(note.start).name.midi) attacks.set(note.start,note);
    }
    m.melody=[...attacks.values()].sort((a,b)=>a.start-b.start);
    m.chords.sort((a,b) => a.time-b.time);
    if (!m.chords.length && !m.noChord) {
      const start=form?index-index%form.length:0;
      const reference=supportedChoruses.has(start) && measures[index-start].chords.filter(chord=>!chord.inferred && /^\w[♭♯]?7$/.test(chord.label));
      if (reference?.length) m.chords.push(...reference.map(chord=>({...chord,inferred:true,origin:'chorus',rootName:/^[A-G][♭♯]?/.exec(chord.label)[0],xmlKind:'dominant'})));
      else m.chords.push(...estimateChords(m));
    }
  }
  const creators = [...(child(root,'identification')?.children ?? [])];
  return applyTonality({xml:new XMLSerializer().serializeToString(doc),kind:'score',title,blues:form,author:creators.find(c => c.getAttribute('type') === 'composer')?.textContent.trim() || '',instrument:str(child(child(root,'part-list'),'score-part'),'part-name'),measures});
}
const chordPatterns = [
  ['dominant',[0,4,7,10]],['major-seventh',[0,4,7,11]],['minor-seventh',[0,3,7,10]],
  ['half-diminished',[0,3,6,10]],['diminished-seventh',[0,3,6,9]],
  ['major',[0,4,7]],['minor',[0,3,7]],['diminished',[0,3,6]],['augmented',[0,4,8]]
];
function estimateAt(notes,time,length,allowSpread) {
  const during=notes.filter(n=>n.name && n.start<time+length-.001 && n.start+n.length>time+.001);
  const stack=during.filter(n=>n.start<=time+.001);
  if (!during.length) return null;
  const lowest = list => list.reduce((a,b)=>a.name.midi<=b.name.midi?a:b).name;
  const infer=(root,kind,source,bass)=>{
    const rootName=source.find(n=>n.name.pc===root).name.label;
    const bassName=bass.pc!==root ? bass.label : '';
    return {...fromName(rootName+qualitySuffix[kind]+(bassName?'/'+bassName:''),time),inferred:true,rootName,bassName,xmlKind:kind};
  };
  const stackedTones=new Set(stack.map(n=>n.name.pc));
  if (stackedTones.size>=3) {
    const bass=lowest(stack);
    for (const root of [bass.pc,...stackedTones]) {
      const exact=chordPatterns.find(([,shape])=>shape.length===stackedTones.size && shape.every(i=>stackedTones.has(mod(root+i))));
      if (exact) return infer(root,exact[0],stack,bass);
    }
  }
  if (!allowSpread) return null;
  const supporting=during.filter(n=>n.staff>1 || n.part>0 || n.voice!==during[0].voice);
  const weights=new Map();
  for (const n of during) {
    const overlap=Math.min(n.start+n.length,time+length)-Math.max(n.start,time);
    const weight=overlap*(supporting.includes(n)?1.8:1);
    weights.set(n.name.pc,(weights.get(n.name.pc) ?? 0)+weight);
  }
  if (weights.size<3) return null;
  const total=[...weights.values()].reduce((a,b)=>a+b,0);
  const bass=lowest(supporting.length?supporting:stack.length?stack:during);
  const candidates=[];
  for (const root of weights.keys()) for (const [kind,shape] of chordPatterns) {
    const tones=shape.map(i=>mod(root+i));
    if (!tones.every(pc=>weights.has(pc))) continue;
    const support=tones.reduce((sum,pc)=>sum+weights.get(pc),0)/total;
    if (support<(supporting.length?.76:.93)) continue;
    if (shape.length===4 && weights.get(tones.at(-1))<total*.13) continue;
    const score=support+(root===bass.pc?.065:0)-(shape.length===4?.02:0);
    candidates.push({root,kind,score});
  }
  candidates.sort((a,b)=>b.score-a.score);
  const [best,other]=candidates;
  if (!best || (other && best.root!==other.root && best.score-other.score<.038)) return null;
  return infer(best.root,best.kind,during,supporting.length || stack.length>1 ? bass : during.find(n=>n.name.pc===best.root).name);
}
export function estimateChords(m) {
  const pulse=rhythmStep(m);
  const middle=Math.ceil(m.duration/pulse/2-.001)*pulse;
  if (middle>=m.duration-.001) {
    const chord=estimateAt(m.notes,0,m.duration,true);
    return chord?[chord]:[];
  }
  const first=estimateAt(m.notes,0,middle,true);
  const last=estimateAt(m.notes,middle,m.duration-middle,false);
  if (last && first?.label!==last.label) return [first,last].filter(Boolean);
  if (first) return [first];
  const whole=estimateAt(m.notes,0,m.duration,true);
  return whole?[whole]:[];
}
export function parseGrid(input, title, feel) {
  const lines = input.trim().split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  if (!lines.length) throw Error('Ajoute au moins une mesure.');
  const bars = lines.flatMap(line => line.includes('|') ? line.split('|').map(s=>s.trim()).filter(Boolean) : lines.length > 1 ? [line] : line.split(/\s+/));
  if (bars.length > 700) throw Error('Cette version accepte jusqu’à 700 mesures.');
  const measures = bars.map((raw,i) => {
    const tokens = raw.split(/[\s,]+/);
    const chords = tokens.map((token, j) => {
      const chord = fromName(token, (4/tokens.length)*j);
      if (!chord && !/^(N\.?C\.?|[-–—%])$/i.test(token)) throw Error(`Mesure ${i+1} · accord non reconnu « ${token} ».`);
      return chord;
    }).filter(Boolean);
    const noChordTimes=tokens.flatMap((token,index)=>/^(N\.?C\.?|[-–—])$/i.test(token)?[4*index/tokens.length]:[]);
    return {number:String(i+1),raw,chords,noChord:noChordTimes.length>0,noChordTimes,
      beats:4,beatType:4,notes:[],melody:[],repeat:[],directions:[],duration:4,key:null};
  });
  measures.forEach((m,i) => {
    if (m.raw !== '%' || !i) return;
    m.chords=[...measures[i-1].chords];
    m.noChord=measures[i-1].noChord;
    m.noChordTimes=measures[i-1].noChordTimes;
  });
  return applyTonality({kind:'grid',title:title.trim() || 'Grille sans titre',feel,measures});
}
export function harmonyChanges(measure) {
  const stops=measure.noChordTimes ?? (measure.noChord?[0]:[]);
  return [...measure.chords.map(chord=>({time:chord.time,chord})),...stops.map(time=>({time,chord:null}))].sort((a,b)=>a.time-b.time);
}
export function phraseAt(phrases, i, preferred) {
  const contains = p => p.start <= i && p.end >= i;
  return phrases.find(p => p.id===preferred && contains(p)) ?? phrases.find(contains);
}
export function boundaryNotes(measure) {
  return measure.notes.filter(note=>note.name).sort((a,b)=>a.part-b.part || a.staff-b.staff || a.start-b.start || b.name.midi-a.name.midi);
}
export function boundaryNote(measure,id) {return id ? measure.notes.find(note=>note.id===id) : undefined;}
export function phraseStartNote(piece,phrase) {
  const measure=piece.measures[phrase.start];
  return boundaryNote(measure,phrase.startNote) ?? measure.melody.find(note=>!note.tie && (phrase.beat===undefined || Math.abs(note.start-phrase.beat)<.0001));
}
export function phraseEndNote(piece,phrase) {
  const measure=piece.measures[phrase.end];
  return boundaryNote(measure,phrase.endNote) ?? measure.melody.at(-1);
}

export function updatePhrase(piece, phrases, i, {start,end,startNote,endNote}) {
  const original=phrases[i];
  const before=phrases[i-1],after=phrases[i+1];
  const startAttack=boundaryNote(piece.measures[start],startNote);
  const endAttack=boundaryNote(piece.measures[end],endNote);
  const adjusted=[...phrases];
  const mark = (p, changes) => {
    const updated={...p,...changes,proposal:false};
    if (p.start!==updated.start || p.end!==updated.end || p.endNote!==updated.endNote || p.beat!==updated.beat) {
      delete updated.change;
      delete updated.memory;
      delete updated.similar;
      delete updated.cues;
      delete updated.tentative;
      updated.title=(piece.kind==='grid'?'Section ':'Phrase ')+p.label;
      updated.description='Limites personnalisées.';
    }
    return updated;
  };
  if (before && (start!==original.start || startNote!==original.startNote)) {
    const m=piece.measures[start];
    const prior=startAttack && m.melody.findLast(n=>n.start<startAttack.start-.0001);
    adjusted[i-1]=mark(before,{end:prior?start:start-1,endNote:prior?.id});
  }
  if (after && (end!==original.end || endNote!==original.endNote)) {
    const m=piece.measures[end];
    const next=endAttack && m.melody.find(n=>!n.tie && n.start>endAttack.start+.0001);
    adjusted[i+1]=mark(after,{start:next?end:end+1,startNote:next?.id,beat:next?.start});
  }
  adjusted[i]=mark(original,{start,end,startNote,beat:startAttack?.start,endNote});
  for (const p of adjusted.slice(Math.max(0,i-1),i+2)) {
    if (p.end<p.start) throw Error('Chaque phrase doit garder au moins un passage.');
    if (p.end===p.start && p.endNote && (phraseStartNote(piece,p)?.start ?? 0)>(phraseEndNote(piece,p)?.start ?? Infinity)+.0001) {
      throw Error('La note d’arrivée doit suivre le départ ou coïncider avec lui.');
    }
  }
  return adjusted;
}
export const rhythmStep = m => (m.beats >= 6 && m.beats%3 === 0 ? 12 : 4)/m.beatType;
export const pickupOffset = (measure,index) => index===0 ? Math.max(0,measure.beats*4/measure.beatType-measure.duration) : 0;
export function beatLabel(m, time) {
  const beat = time/rhythmStep(m);
  const fraction = beat-Math.floor(beat);
  if (fraction < .015 || fraction > .985) return String(Math.round(beat)+1);
  if (Math.abs(fraction-.5) < .02) return 'et de '+(Math.floor(beat)+1);
  return `${Math.floor(beat)+1} + ${Math.round(fraction*100)/100}`;
}
function motif(m) {
  if (m.melody.length < 4 || new Set(m.melody.map(n=>n.name.midi)).size < 3) return '';
  const initial = m.melody[0].name.midi;
  return m.melody.map(n => [n.name.midi-initial,Math.round(n.start*48),Math.round(n.length*48)].join(':')).join('|');
}
function shape(m) {
  return m.melody.map(n => [n.name.midi,Math.round(n.start*48),Math.round(n.length*48)].join(':')).join('|');
}
export function legacyPassages(piece) {
  const ms = piece.measures;
  const sections = [];
  for (let start=0; start<ms.length;) {
    const next = Math.min(start+4,ms.length);
    let end = next-1;
    if (ms[start].duration < ms[start].beats*4/ms[start].beatType-.01 && start === 0 && ms.length > 4 && piece.kind === 'score') end++;
    if (piece.kind === 'score') {
      const earliest = Math.min(start+2,ms.length-1);
      const latest = Math.min(start+6,ms.length-1);
      let best = 0;
      for (let i=earliest;i<=latest;i++) {
        const m = ms[i], following = ms[i+1];
        const chord = m.chords.at(-1), before = ms[i-1]?.chords.at(-1);
        const last = m.melody.at(-1);
        let evidence = 0;
        if (m.repeat.includes('Fin de reprise') || following?.repeat.includes('Début de reprise')) evidence += 8;
        if (last && m.duration-last.start-last.length>=rhythmStep(m)*.48) evidence += 3;
        if (last && last.length>=rhythmStep(m)*1.8) evidence += 1;
        if (m.key?.root != null && chord && before && before.root!==chord.root) {
          if (chord.root===m.key.root && [5,7].includes(mod(before.root-chord.root))) evidence+=4;
          if (chord.root===mod(m.key.root+7)) evidence+=2;
        }
        if (following && motif(ms[start]) && motif(following)===motif(ms[start])) evidence+=5;
        const score=evidence-Math.abs(i-(next-1))*1.65-(ms.length-i===2?3:0);
        if (score>best && evidence>=4) {best=score;end=i;}
      }
    }
    const label = piece.feel === 'blues' ? ['I','IV','V'][sections.length] ?? String(sections.length+1) : sections.length < 26 ? String.fromCharCode(65+sections.length) : String(sections.length+1);
    sections.push({id:'p'+sections.length,start,end,label,title:(piece.kind === 'grid' ? 'Section ' : 'Phrase ')+label,proposal:true});
    start = end+1;
  }
  for (const p of sections) {
    const m = ms[p.start];
    const previous = sections.find(s => s.start < p.start && motif(ms[s.start]) && motif(ms[s.start]) === motif(m));
    if (!previous) continue;
    const count = Math.min(previous.end-previous.start,p.end-p.start)+1;
    let offset = 0;
    while (offset < count && shape(ms[previous.start+offset]) === shape(ms[p.start+offset])) offset++;
    p.similar = previous.label;
    if (offset > 0 && offset < count) p.change = p.start+offset;
    p.label = previous.label+'′';
    p.title = 'Reprise du motif '+previous.label;
  }
  return sections;
}
export function analyzeHarmony(piece, phrases) {
  const ms = piece.measures;
  const events = [];
  let segment=0;
  const chords=ms.flatMap((m,measure)=>harmonyChanges(m).flatMap(({chord})=>{
    if (chord) return [{...chord,measure,segment}];
    segment++;
    return [];
  }));
  const add = (name,tag,tone,from,to,seq,description,more={}) => events.push({
    id:'h'+events.length,name,tag,tone,start:from.measure,end:to.measure,
    sequence:seq.map(c=>c.label).join(' → '),description,arrival:to.label,inferred:seq.some(c=>c.inferred),...more
  });
  const blues=piece.blues ?? bluesForm(piece);
  if (blues) {
    const degrees={
      0:['I7','Tonique du blues','blues-tonic','Accord de départ et de retour du blues.'],
      5:['IV7','Sous-dominante','blues-subdominant','Le IV7 crée un contraste avec l’accord de départ.'],
      7:['V7','Dominante du blues','blues-dominant','Le V7 donne de la tension. Il peut passer par le IV7 avant le retour au I7.']
    };
    for (let i=0;i<chords.length;) {
      const first=chords[i], chorus=Math.floor(first.measure/blues.length)+1;
      const degree=first.dominant && degrees[mod(first.root-blues.root)];
      const [tag,name,tone,description]=degree || ['Accord','Accord de passage','authentic','Accord en dehors des trois degrés principaux du blues.'];
      let end=i+1;
      while (end<chords.length && chords[end].label===first.label &&
        chords[end].segment===first.segment && chords[end].measure===chords[end-1].measure+1 &&
        Math.floor(chords[end].measure/blues.length)+1===chorus) end++;
      const sequence=chords.slice(i,end);
      add(name,tag,tone,first,sequence.at(-1),[first],description,{center:`Blues en ${blues.center.toLowerCase()}`,
        chorus,chorusLength:blues.length,inferred:sequence.some(c=>c.inferred),origin:sequence.some(c=>c.origin==='chorus')?'chorus':undefined});
      i=end;
    }
    if (blues.length===12) {
      for (let start=0;start+12<=ms.length;start+=12) {
        const last=ms[start+11].chords.at(-1);
        if (!last?.dominant || mod(last.root-blues.root)!==7) continue;
        const tail=chords.filter(c=>c.measure>=start+10 && c.measure<=start+11);
        add('Turnaround','Relance','turnaround',tail[0],tail.at(-1),tail,
          'Les dernières mesures préparent le retour au début du chorus.');
      }
    }
    return events;
  }
  const iiVIArrivals = new Set();
  const ends = new Set(phrases.filter(p=>!p.endNote || phraseEndNote(piece,p)?.start===ms[p.end].melody.at(-1)?.start).map(p=>p.end));
  for (let i=0;i<chords.length;i++) {
    const [a,b,c,d] = chords.slice(i,i+4);
    if (!b || b.segment!==a.segment || b.measure-a.measure > 1) continue;
    const fifth = mod(a.root-b.root) === 7;
    const atEnd = ends.has(b.measure) && b === chords.findLast(q=>q.measure === b.measure);
    const key = ms[b.measure].key?.root;
    if (c && c.segment===a.segment && c.measure-b.measure <= 1 && (a.minor || a.diminished) && b.major && (c.major || c.minor) && fifth && mod(b.root-c.root) === 7) {
      iiVIArrivals.add(c);
      add(c.minor?'II–V–I mineur':'II–V–I majeur','II–V–I',c.minor?'minor':'major',a,c,[a,b,c],'Le deuxième degré prépare la dominante, puis la tonique locale donne un point d’arrivée.',{center:tonicName(c.label.split('/')[0].match(/^[A-G][♭♯]?/)?.[0],c.minor)});
    }
    if (d && d.segment===a.segment && c.measure-b.measure<=1 && d.measure-c.measure<=1 && a.major && (b.minor||b.dominant) && c.minor && d.major && mod(b.root-c.root)===7 && mod(c.root-d.root)===7 && mod(d.root-a.root)===7) {
      add('Anatole','Anatole','anatole',a,d,[a,b,c,d],'Le I–VI–II–V mène vers la dominante qui prépare un retour sur le premier accord.');
    }
    if (atEnd && key !== null && key !== undefined && b.root === key && (b.major || b.minor)) {
      if (a.major && fifth) {
        if (iiVIArrivals.has(b)) continue;
        const top = ms[b.measure].melody.at(-1);
        const perfect = !a.inverted && !b.inverted && top?.name.pc === b.root;
        const incomplete=a.inverted || b.inverted || !!top;
        const name=perfect?'Cadence parfaite':incomplete?'Cadence authentique imparfaite':'Arrivée V–I';
        add(name,'V–I',perfect?'perfect':'authentic',a,b,[a,b],perfect?'La dominante et la tonique sont à l’état fondamental. La mélodie termine sur la tonique.':incomplete?'La dominante se résout sur la tonique en fin de phrase. Le renversement ou la note au sommet rend la cadence imparfaite.':'La dominante se résout sur la tonique à l’arrivée de la phrase.');
      } else if (mod(a.root-b.root) === 5 && (a.major || a.minor)) {
        add('Cadence plagale','IV–I','plagal',a,b,[a,b],'La sous-dominante rejoint la tonique. Écoute le mouvement de la basse.');
      }
    } else if (atEnd && key !== null && key !== undefined && b.root === mod(key+7) && b.major && a.root !== b.root) {
      add('Demi-cadence','Demi-cadence','half',a,b,[a,b],'L’arrivée sur la dominante laisse la phrase en suspens.');
    } else if (atEnd && key !== null && key !== undefined && a.root===mod(key+7) && a.major && (b.root===mod(key+9)||b.root===mod(key+8))) {
      add('Cadence rompue','V–VI','deceptive',a,b,[a,b],'La dominante mène au sixième degré et prolonge l’attente de la tonique.');
    }
  }
  if (piece.feel === 'blues' && ms.length === 12 && ms[0].chords.length && ms[11].chords.length) {
    const start = ms[0].chords[0], follow = ms[11].chords.at(-1);
    if (mod(follow.root-start.root) === 7) {
      const tail = chords.filter(c=>c.measure >= 10);
      add('Turnaround','Relance','turnaround',tail[0],tail.at(-1),tail,'Les dernières mesures préparent le retour au début du chorus.');
    }
  }
  return events;
}
export function noteName(note) {return note?.name ? letterName(note.name.label) : '—';}
export function rhythmData(m, offset=0) {
  const step = rhythmStep(m);
  const right = m.notes.filter(n => n.part === 0 && n.staff === 1 && n.name && !n.tie);
  const left = m.notes.filter(n => n.part === 0 && n.staff === 2 && n.name && !n.tie);
  const attacks=[...right,...left];
  const compound = m.beats >= 6 && m.beats%3 === 0;
  const positions=attacks.map(n=>(n.start+offset)/step);
  const fits=(position,d)=>Math.abs(position-Math.round(position*d)/d)<.005;
  const divisions=[2,3,4,5,6,7,8,9,10,12,16,18,24,32].find(d=>
    (!compound || d%3===0) && positions.every(t=>fits(t,d))) ?? (compound?3:2);
  const first=Math.ceil(offset/step*divisions-.005);
  const last=Math.ceil((offset+m.duration)/step*divisions-.005);
  const cells=[];
  for (let k=first;k<Math.min(last,first+96);k++) {
    const beat=k%divisions===0;
    const label=beat ? String(k/divisions+1) : divisions===2 ? '+' : divisions===3 ? (k%3===1?'et':'a') : '·';
    cells.push({beat,label,time:k*step/divisions-offset});
  }
  for (const note of attacks) {
    if (!cells.some(cell=>Math.abs(cell.time-note.start)<.008)) cells.push({beat:false,label:'·',time:note.start});
  }
  cells.sort((a,b)=>a.time-b.time);
  const close=(x,y)=>Math.abs(x-y)<.008;
  const sync=attacks.filter(n=>{
    const position=(n.start+offset)/step;
    if (close(position,Math.round(position))) return false;
    const untilBeat=(Math.floor(position)+1-position)*step;
    return n.length>untilBeat+.001 || n.length>=untilBeat-.001 && m.notes.some(other=>
      other.tie && other.part===n.part && other.voice===n.voice && other.staff===n.staff &&
      other.name?.midi===n.name.midi && close(other.start,n.start+n.length));
  });
  return {cells,divisions,right,left,simultaneous:[...new Set(right.filter(r=>left.some(l=>close(l.start,r.start))).map(n=>n.start))],
    sync:[...new Set(sync.map(n=>n.start))]};
}

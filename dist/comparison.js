import {harmonyChanges,phraseStartNote,phraseEndNote,rhythmStep,pickupOffset,noteName} from './music.js';

const ticks = value => Math.round(value*96);
const mod = n => (n%12+12)%12;
const types = {
  identical:'Phrase identique', transposed:'Phrase transposée', variation:'Phrase avec variante',
  motif:'Motif identique', motifTransposed:'Motif transposé', motifVariation:'Motif avec variante',
  measure:'Mesures identiques', measureVariation:'Même mélodie, accompagnement différent'
};
export const motifClasses={identical:'Motif identique',transposed:'Motif transposé',melodic:'Variation mélodique',
  rhythmic:'Variation rythmique',harmonic:'Variation harmonique',augmentation:'Augmentation',diminution:'Diminution',
  inversion:'Renversement mélodique',retrograde:'Rétrograde',displacement:'Déplacement rythmique',other:'Autre variation'};

export function checkMotif(piece,value) {
  if (!value || typeof value.id!=='string' || !/^motif-[a-z0-9-]{1,80}$/i.test(value.id) ||
    typeof value.title!=='string' || !value.title.trim() || value.title.length>100 ||
    !Object.hasOwn(motifClasses,value.classification) || typeof value.comment!=='string' || value.comment.length>4000 ||
    value.replaces!==undefined && (typeof value.replaces!=='string' || value.replaces.length>300)) throw Error('Le motif est incomplet.');
  const span=s=>{
    if (!s || !Number.isInteger(s.start) || !Number.isInteger(s.end) || s.start<0 || s.end<s.start || s.end>=piece.measures.length) throw Error('Vérifie les mesures du motif.');
    const result={start:s.start,end:s.end};
    for (const field of ['startNote','endNote']) {
      if (!s[field]) continue;
      const m=piece.measures[field==='startNote'?s.start:s.end];
      if (!m.melody.some(n=>n.id===s[field] && !n.tie)) throw Error('Cette note ne fait pas partie de la mélodie.');
      result[field]=s[field];
    }
    const notes=motifPassage(piece,result).notes;
    if (!notes.length) throw Error('Choisis un passage contenant au moins une attaque mélodique.');
    return result;
  };
  return {id:value.id,title:value.title.trim(),classification:value.classification,comment:value.comment,
    ...(value.replaces?{replaces:value.replaces}:{}),left:span(value.left),...(value.right?{right:span(value.right)}:{})};
}
function motifPassage(piece,span) {
  const notes=scoreMelody(piece).filter(n=>n.measure>=span.start && n.measure<=span.end);
  const start=span.startNote?notes.findIndex(n=>n.id===span.startNote):0;
  const end=span.endNote?notes.findIndex(n=>n.id===span.endNote):notes.length-1;
  return {...span,notes:notes.slice(start,end+1)};
}
export function definedMotifs(piece,automatic,definitions=[]) {
  const custom=definitions.map(value=>{
    const definition=checkMotif(piece,value),left=motifPassage(piece,definition.left);
    const right=definition.right?motifPassage(piece,definition.right):undefined;
    const comparison=right?makeComparison(piece,left,right,'variation',commonOpening(left.notes,right.notes)):
      {left,differences:[],changedNotes:new Map(),delta:0,common:0};
    return {...comparison,...definition,left,right,type:'custom',custom:true};
  });
  return [...custom,...automatic.filter(m=>!custom.some(c=>c.replaces===m.id))];
}
function scoreMelody(piece) {
  let offset=0;
  return piece.measures.flatMap((m,measure)=>{
    const notes=m.melody.filter(n=>!n.tie).map(n=>({...n,measure,onset:offset+n.start}));
    offset+=m.duration;
    return notes;
  });
}
function spans(piece, phrases, melody) {
  const groups=new Map(phrases.map(p=>[p.id,[]]));
  for (const p of phrases) {
    const start=phraseStartNote(piece,p)?.start ?? 0;
    const end=p.endNote ? phraseEndNote(piece,p)?.start ?? Infinity : Infinity;
    groups.set(p.id,melody.filter(n=>n.measure>=p.start && n.measure<=p.end
      && (n.measure!==p.start || n.start>=start-.001) && (n.measure!==p.end || n.start<=end+.001)));
  }
  return groups;
}
const sameNote = (a,b,baseA,baseB,delta) => a.name.midi+delta===b.name.midi
  && ticks(a.length)===ticks(b.length)
  && ticks(a.onset-baseA)===ticks(b.onset-baseB);
function commonOpening(a,b) {
  if (!a.length || !b.length) return 0;
  const delta=b[0].name.midi-a[0].name.midi;
  let common=0;
  while (common<Math.min(a.length,b.length) && sameNote(a[common],b[common],a[0].onset,b[0].onset,delta)) common++;
  return common;
}
function bassName(m) {
  const bass=m.notes.filter(n=>n.name && (n.staff>1 || n.part>0) && n.start<.001);
  return bass.length ? noteName(bass.reduce((a,b)=>a.name.midi<=b.name.midi?a:b)) : '';
}
function makeComparison(piece, left, right, type, common) {
  const a=left.notes, b=right.notes, delta=b[0].name.midi-a[0].name.midi;
  const diffs=new Map();
  const ids=new Map();
  const at=(i,j)=>{
    const key=`${i}:${j}`;
    if (!diffs.has(key)) diffs.set(key,{left:i,right:j,reasons:new Set(),harmony:'',bass:''});
    return diffs.get(key);
  };
  const timeMap=notes=>new Map(notes.map(n=>[ticks(n.onset-notes[0].onset),n]));
  const mapA=timeMap(a),mapB=timeMap(b);
  for (const onset of new Set([...mapA.keys(),...mapB.keys()])) {
    const x=mapA.get(onset), y=mapB.get(onset);
    if (x && y && x.name.midi+delta===y.name.midi && ticks(x.length)===ticks(y.length)) continue;
    const i=x?.measure ?? Math.min(left.end,left.start+(y.measure-right.start));
    const j=y?.measure ?? Math.min(right.end,right.start+(x.measure-left.start));
    const diff=at(i,j);
    if (!x || !y || ticks(x.length)!==ticks(y.length)) diff.reasons.add('Rythme');
    if (x && y && x.name.midi+delta!==y.name.midi) {
      diff.reasons.add('Notes');
      diff.example ??= `${noteName(x)} → ${noteName(y)}`;
    }
    for (const n of [x,y].filter(Boolean)) {
      if (!ids.has(n.measure)) ids.set(n.measure,new Set());
      ids.get(n.measure).add(n.id);
    }
  }
  // Compare the written harmony and bass independently of the melodic match.
  if (!type.startsWith('motif') && !delta) {
    for (let k=0;k<=Math.min(left.end-left.start,right.end-right.start);k++) {
      const i=left.start+k,j=right.start+k,m=piece.measures[i],n=piece.measures[j];
      const signature=x=>x.chords.map(chord=>`${ticks(chord.time)}:${chord.label}`).join('/');
      if (m.chords.length && n.chords.length && signature(m)!==signature(n)) {
        const labels=x=>x.chords.map(chord=>chord.label).join(' · ');
        at(i,j).harmony=`${labels(m)} → ${labels(n)}`;
      }
      const bass=bassName(m), next=bassName(n);
      if (bass && next && bass!==next) at(i,j).bass=`${bass} → ${next}`;
    }
  }
  const differences=[...diffs.values()].sort((a,b)=>a.right-b.right).map(d=>({...d,reasons:[...d.reasons]}));
  if (type==='identical' && differences.length) type='variation';
  if (type==='measure' && differences.length) type='measureVariation';
  return {id:`${type}:${a[0].id}:${b[0].id}`,title:types[type],type,common,delta,left,right,differences,changedNotes:ids};
}
const passage = (notes, phrase) => ({
  start:phrase?.start ?? notes[0].measure,end:phrase?.end ?? notes.at(-1).measure,
  startNote:phrase ? phrase.startNote : notes[0].id,
  endNote:phrase ? phrase.endNote : notes.at(-1).id,beat:phrase?.beat,notes
});
export function analyzeMotifs(piece, phrases) {
  const melody=scoreMelody(piece);
  const groups=spans(piece,phrases,melody);
  const results=[];
  for (const [index,p] of phrases.entries()) {
    const right=groups.get(p.id);
    let best;
    for (let j=0;j<index;j++) {
      const other=phrases[j], left=groups.get(other.id);
      if (!left.length || !right.length || left.at(-1).onset>=right[0].onset) continue;
      const common=commonOpening(left,right), full=common===left.length && common===right.length;
      const sameLength=other.end-other.start===p.end-p.start;
      const longer=Math.max(left.length,right.length);
      const minimum=full && sameLength ? 4 : Math.max(5,Math.ceil(longer*.7));
      if (!sameLength || common<minimum || new Set(left.slice(0,common).map(n=>n.name.midi)).size<3) continue;
      const type=full ? left[0].name.midi===right[0].name.midi?'identical':'transposed' : 'variation';
      const rank=common+(full?12:0);
      if (!best || rank>best.rank) best={left,other,common,type,rank};
    }
    if (best) results.push(makeComparison(piece,passage(best.left,best.other),passage(right,p),best.type,best.common));
  }
  const wholeBars=new Map();
  const byMeasure=new Map();
  for (const n of melody) {
    if (!byMeasure.has(n.measure)) byMeasure.set(n.measure,[]);
    byMeasure.get(n.measure).push(n);
  }
  for (const [i,m] of piece.measures.entries()) {
    const notes=byMeasure.get(i);
    if (!notes || notes.length<2) continue;
    const signature=[ticks(m.duration),...notes.map(n=>[n.name.midi,ticks(n.start),ticks(n.length)].join(':'))].join('|');
    const before=wholeBars.get(signature);
    wholeBars.set(signature,i);
    if (before===undefined) continue;
    // Keep an exact bar comparison when it adds information beyond the repeated opening of a phrase.
    const covered=results.some(r=>before>=r.left.start && before<=r.left.end && i>=r.right.start && i<=r.right.end &&
      before-r.left.start===i-r.right.start && !r.differences.some(d=>d.left===before && d.right===i));
    if (covered) continue;
    results.push(makeComparison(piece,passage(byMeasure.get(before),{start:before,end:before}),
      passage(notes,{start:i,end:i}),'measure',notes.length));
  }
  // Compare anchored cells within a measure after checking whole phrases and measures.
  const cells=new Map();
  for (const [measure,notes] of byMeasure) {
    for (const [i,first] of notes.entries()) {
      if (results.length>=48) return results;
      const previous=notes[i-1];
      if (previous && ticks(first.onset-previous.onset-previous.length)<24) continue;
      const remaining=notes.slice(i);
      if (remaining.length<4) continue;
      const opening=remaining.slice(0,4);
      if (new Set(opening.map(n=>n.name.midi)).size<3) continue;
      const key=opening.map(n=>[n.name.midi-first.name.midi,ticks(n.onset-first.onset),ticks(n.length)].join(':')).join('|');
      const earlier=cells.get(key) ?? [];
      for (const prior of earlier) {
        const firstMeasure=prior[0].measure;
        if (firstMeasure===measure || results.some(r=>r.left.start<=firstMeasure && firstMeasure<=r.left.end &&
          r.right.start<=measure && measure<=r.right.end)) continue;
        const count=commonOpening(prior,remaining);
        const delta=first.name.midi-prior[0].name.midi;
        const variedRhythm=new Set(opening.map(n=>ticks(n.length))).size>1 ||
          opening.slice(1).some((n,k)=>ticks(n.onset-opening[k].onset-opening[k].length)>0);
        if (delta && (count<5 || !variedRhythm)) continue;
        const a=prior[count],b=remaining[count];
        const variation=!!(a && b && count>=5 &&
          ticks(a.onset-prior[0].onset)===ticks(b.onset-first.onset) &&
          ticks(a.onset-prior[count-1].onset-prior[count-1].length)<24 &&
          ticks(b.onset-remaining[count-1].onset-remaining[count-1].length)<24);
        const length=count+Number(variation);
        results.push(makeComparison(piece,passage(prior.slice(0,length)),passage(remaining.slice(0,length)),
          variation?'motifVariation':delta?'motifTransposed':'motif',count));
        break;
      }
      if (earlier.length<16) earlier.push(remaining);
      cells.set(key,earlier);
    }
  }
  return results;
}

function chordRole(chord,note) {
  const interval=mod(note.name.pc-chord.root);
  if (interval===chord.third) return 'Tierce';
  if (interval===chord.seventh) return 'Septième';
  if (interval===0) return 'Fondamentale';
  if (interval===chord.fifth) return 'Quinte';
  if (interval===chord.sixth) return 'Sixte';
  return '';
}
export function targetNotes(piece, phrases) {
  const melody=scoreMelody(piece);
  const phraseEnds=new Set(phrases.filter(p=>p.endNote && !p.proposal).map(p=>phraseEndNote(piece,p)?.id));
  const chordTimeline=[];
  let known=null;
  piece.measures.forEach((m,measure)=>{
    if (known?.inferred && known.origin!=='chorus') known=null;
    const existing=known;
    const entries=harmonyChanges(m).map(({time,chord},index)=>{
      const change=!!chord && known?.label!==chord.label;
      known=chord;
      return {time,chord,change,index};
    });
    chordTimeline[measure]={existing,entries};
  });
  const targets=new Map();
  for (const [i,n] of melody.entries()) {
    const m=piece.measures[n.measure];
    const fixedMeter=m.beatType===4 && (m.beats===3 || m.beats===4);
    const {existing,entries}=chordTimeline[n.measure];
    const current=entries.findLast(c=>c.time<=n.start+(fixedMeter ? .0001 : .015));
    const chord=current ? current.chord : existing;
    const role=chord?chordRole(chord,n):'';
    const target={note:n,measure:n.measure,role:role || 'Arrivée mélodique',chord:chord?.label ?? '',inferred:!!chord?.inferred};
    if (fixedMeter) {
      const position=n.start+pickupOffset(m,n.measure);
      const firstBeat=Math.abs(position)<.0001;
      const thirdBeat=m.beats===4 && Math.abs(position-2)<.0001;
      if (role && role!=='Sixte' && (firstBeat || thirdBeat)) {
        targets.set(n.id,{...target,reason:`Temps fort en ${m.beats}/4`});
      }
      continue;
    }

    const pulse=rhythmStep(m);
    const guide=role==='Tierce' || role==='Septième';
    const beat=n.start/pulse;
    const strong=Math.abs(beat-Math.round(beat))<.035 &&
      (Math.round(beat)===0 || m.beats===4 && Math.round(beat)===2);
    const change=!!current?.change && n.start-current.time<=pulse*.35 &&
      (!melody[i-1] || melody[i-1].measure!==n.measure || melody[i-1].start<current.time-.015);
    const long=n.length>=pulse*.9;
    const ending=phraseEnds.has(n.id);
    const before=melody[i-1],after=melody[i+1];
    const detached=!after || after.onset-n.onset-n.length>=pulse*.45;
    const close=before && n.onset-before.onset<=pulse*1.1 && n.onset-before.onset-before.length<=pulse*.18;
    const approach=!!chord && close && Math.abs(before.name.midi-n.name.midi)===1 && !chordRole(chord,before);
    const stable=guide && (change || strong && long && (approach || detached));
    const resolution=!!role && (change && long || approach && (long || strong) && (guide || long && detached));
    if (!ending && !stable && !resolution) continue;
    const reason=[change?'Changement d’accord':'',approach?'Résolution par demi-ton':'',
      ending?'Fin de phrase choisie':detached&&long?'Arrivée avant un silence':'',long?'Note tenue':''].filter(Boolean).join(' · ');
    const score=(guide?3:0)+(change?4:0)+(approach?3:0)+(long?2:0)+(strong?1:0)+(ending?10:0);
    const group=`${n.measure}:${current?.index ?? -1}`;
    const key=ending?group+':end':group;
    if ((targets.get(key)?.score ?? -1)<score) targets.set(key,{...target,reason,score});
  }
  return [...targets.values()].sort((a,b)=>a.measure-b.measure || a.note.start-b.note.start);
}

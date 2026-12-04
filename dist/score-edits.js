import {chordFromName,bluesForm} from './music.js';
import {parseChordSymbol} from './chords.js';

export function checkChordEdits(piece,value) {
  if(!value || typeof value!=='object' || Array.isArray(value)) throw Error('Corrections d’accords invalides.');
  return Object.fromEntries(Object.entries(value).map(([index,rows])=>{
    const measure=piece.measures[Number(index)];
    if(!/^(0|[1-9]\d*)$/.test(index) || !measure || !Array.isArray(rows) || rows.length>32) throw Error('Mesure ou liste d’accords invalide.');
    const times=new Set();
    const result=rows.map(row=>{
      if(!row || typeof row.symbol!=='string' || row.symbol.length>80 || !Number.isFinite(row.time) || row.time<0 || row.time>=measure.duration) throw Error('Place chaque accord à l’intérieur de la mesure.');
      const parsed=parseChordSymbol(row.symbol);
      if(!parsed) throw Error(`Accord non reconnu : « ${row.symbol} ». Exemple : B♭7, Dm7♭5 ou G7(♯5).`);
      const time=Math.round(row.time*1000000)/1000000;
      if(times.has(time)) throw Error('Deux accords ne peuvent pas commencer au même moment.');
      times.add(time);
      return {time,symbol:parsed.symbol};
    }).sort((a,b)=>a.time-b.time);
    return [index,result];
  }));
}

export function applyChordEdits(piece,value) {
  if(value===undefined) return piece;
  const edits=checkChordEdits(piece,value);
  const measures=piece.measures.map((measure,index)=>{
    if(!Object.hasOwn(edits,index))return measure;
    const rows=edits[index];
    const chords=rows.filter(r=>!parseChordSymbol(r.symbol).none).map(r=>({...chordFromName(r.symbol,r.time),custom:true,origin:'manual'}));
    const noChordTimes=rows.filter(r=>parseChordSymbol(r.symbol).none).map(r=>r.time);
    return {...measure,chords,customChords:true,noChord:!chords.length || noChordTimes.length>0,noChordTimes,
      ...(piece.kind==='grid'?{raw:rows.map(r=>r.symbol).join(' ') || '—'}:{})};
  });
  const revised={...piece,measures};
  revised.blues=bluesForm(revised);
  return revised;
}

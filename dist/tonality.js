const mod=n=>(n%12+12)%12;
const natural={C:0,D:2,E:4,F:5,G:7,A:9,B:11};
const french={C:'Do',D:'Ré',E:'Mi',F:'Fa',G:'Sol',A:'La',B:'Si'};
const names=['C','D♭','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
const major=[0,2,4,5,7,9,11],minor=[0,2,3,5,7,8,10,11];
const noteRoot=name=>mod(natural[name[0]]+(name.match(/♯/g)??[]).length-(name.match(/♭/g)??[]).length);
export const tonalModes={major:'majeur',minor:'mineur',blues:'blues'};
export function tonalityLabel(root,mode,name=names[root]) {
  return mode==='blues'?'Blues en '+french[name[0]].toLowerCase()+name.slice(1):french[name[0]]+name.slice(1)+' '+tonalModes[mode];
}
export function checkTonality(value) {
  if (!value || !Number.isInteger(value.root) || value.root<0 || value.root>11 || !Object.hasOwn(tonalModes,value.mode)) {
    throw Error('Choisis une tonique et un mode.');
  }
  return {root:value.root,mode:value.mode};
}
export function analyzeTonality(piece) {
  const ms=piece.measures,signature=ms[0]?.key;
  const chords=ms.flatMap((m,measure)=>m.chords.map(c=>({...c,measure})));
  const first=chords[0];
  const blues=piece.blues || (piece.feel==='blues' && first?.dominant &&
    chords.some(c=>c.dominant && mod(c.root-first.root)===5) && chords.some(c=>c.dominant && mod(c.root-first.root)===7));
  if (blues && first) return {root:piece.blues?.root??first.root,mode:'blues',
    label:tonalityLabel(piece.blues?.root??first.root,'blues',piece.blues?.rootName),source:'Centre du blues repéré dans les accords',estimated:true};
  if (signature?.declared && signature.root!==null) return {...signature,estimated:false,source:'Tonalité indiquée dans le fichier'};
  const notes=ms.flatMap((m,measure)=>m.notes.filter(n=>n.name).map(n=>({...n,measure})));
  if (!notes.length && !chords.length) return {root:null,label:'Tonalité à confirmer',source:'Aucun indice tonal disponible',alternatives:[]};
  const histogram=Array(12).fill(0);
  for (const n of notes) histogram[n.name.pc]+=Math.min(n.length,4)*(n.start<.001?1.25:1);
  const total=histogram.reduce((a,b)=>a+b,0);
  const candidates=[];
  for (const mode of ['major','minor']) for (let root=0;root<12;root++) {
    const scale=(mode==='major'?major:minor).map(n=>mod(n+root));
    const matching=scale.reduce((sum,n)=>sum+histogram[n],0);
    let score=total?(matching/total)*5:0;
    const name=signature?.candidates?.find(n=>noteRoot(n)===root);
    if (name) score+=2.5;
    let tonicWeight=0,cadences=0;
    for (const [i,c] of chords.entries()) {
      const duration=Math.max(.25,(ms[c.measure].chords.find(n=>n.time>c.time)?.time??ms[c.measure].duration)-c.time);
      const tonic=c.root===root && (mode==='minor'?c.minor:c.major&&!c.dominant);
      if (tonic) tonicWeight+=duration*(c.inferred ? .35 : 1);
      const before=chords[i-1];
      if (tonic && before?.dominant && mod(before.root-root)===7 && c.measure-before.measure<=1) cadences+=(c.inferred||before.inferred) ? .5 : 1;
    }
    score+=Math.min(3,tonicWeight/Math.max(ms.length,1)*2)+3*Math.log2(1+cadences);
    const last=notes.at(-1);
    if (last?.name.pc===root) score+=1;
    const lastChord=chords.at(-1);
    if (lastChord?.root===root && (mode==='minor'?lastChord.minor:lastChord.major&&!lastChord.dominant)) score+=1;
    const settlement=chords.findLast(c=>c.minor || c.major&&!c.dominant);
    if (settlement && settlement.measure>=ms.length-3 && settlement.root===root &&
      (mode==='minor'?settlement.minor:settlement.major)) score+=1;
    candidates.push({root,mode,score,name,cadences,tonicWeight});
  }
  candidates.sort((a,b)=>b.score-a.score);
  const [best,second]=candidates;
  const alternatives=candidates.slice(0,2).map(c=>tonalityLabel(c.root,c.mode,c.name));
  const lastChord=chords.at(-1);
  const settled=chords.length>=3 && lastChord.root===best.root &&
    (best.mode==='minor'?lastChord.minor:lastChord.major&&!lastChord.dominant);
  const confident=best.score-second.score>=.65 && (total>=3 || best.cadences>0 || settled);
  if (!confident) return {root:null,label:'Tonalité à confirmer',source:'Plusieurs centres tonals restent possibles',alternatives};
  return {root:best.root,mode:best.mode,label:tonalityLabel(best.root,best.mode,best.name),estimated:true,
    source:best.cadences?'Accords et résolutions harmoniques':total?'Armure et répartition des notes':'Accords et retours sur la tonique',alternatives};
}

export function applyTonality(piece,custom) {
  piece.tonality=custom?{...checkTonality(custom),label:tonalityLabel(custom.root,custom.mode),source:'Tonalité choisie par toi',custom:true}:analyzeTonality(piece);
  for (const m of piece.measures) {
    if (m.key?.declared && !custom) continue;
    m.key=piece.tonality.root===null?m.key:{...m.key,root:piece.tonality.root,label:piece.tonality.label,mode:piece.tonality.mode};
  }
  return piece;
}

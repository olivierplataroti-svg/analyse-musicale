import test from 'node:test';
import assert from 'node:assert/strict';
import {parseGrid} from '../dist/music.js';
import {analyzeTonality,applyTonality} from '../dist/tonality.js';
import {checkMotif,definedMotifs} from '../dist/comparison.js';
import {makeBackup,readBackup} from '../dist/backup.js';

const note=(m,i,pitch)=>({id:`em-note-0-${m}-${i}`,start:i,length:1,name:{midi:pitch,pc:pitch%12,label:'C',octave:4},part:0,staff:1,voice:'1'});
function study() {
  const measures=Array.from({length:4},(_,m)=>{
    const notes=[60,62,64,67].map((p,i)=>note(m,i,p+(m===2?2:0)));
    return {duration:4,beats:4,beatType:4,number:String(m+1),notes,melody:notes,chords:[],repeat:[]};
  });
  return {kind:'score',title:'Étude',measures};
}
const motif=()=>({id:'motif-test',title:'Ma réponse',classification:'transposed',comment:'Décalé d’un ton.',
  left:{start:0,end:0,startNote:'em-note-0-0-1',endNote:'em-note-0-0-3'},
  right:{start:2,end:2,startNote:'em-note-0-2-1',endNote:'em-note-0-2-3'}});

test('tonality uses complete harmonic context despite a final turnaround',()=>{
  const p=parseGrid('Cm7 | F7 | Bbmaj7 | Ebmaj7 | Am7b5 | D7 | Gm | Gm | Cm7 | F7 | Bbmaj7 | Ebmaj7 | Am7b5 | D7 | Gm | G7','Étude','jazz');
  assert.equal(p.tonality.label,'Sol mineur');
  assert.equal(p.measures[0].key.root,7);
  assert.equal(parseGrid('C | F | G7 | C','Étude','jazz').tonality.label,'Do majeur');
  assert.equal(parseGrid('Am | Dm | E7 | Am','Étude','jazz').tonality.label,'La mineur');
  assert.equal(parseGrid('Dm7 | G7','Fragment','jazz').tonality.root,null);
  assert.equal(parseGrid('C7 | C7 | C7 | C7 | F7 | F7 | C7 | C7 | G7 | F7 | C7 | G7','Blues','blues').tonality.mode,'blues');
});

test('written and personally selected tonalities have explicit provenance',()=>{
  const p=study();
  p.measures[0].key={root:0,mode:'major',label:'Do majeur',declared:true};
  assert.equal(analyzeTonality(p).estimated,false);
  applyTonality(p,{root:9,mode:'minor'});
  assert.equal(p.tonality.label,'La mineur');
  assert.equal(p.tonality.custom,true);
  assert.equal(p.measures[0].key.root,9);
});

test('personal motifs support exact note limits, solo motifs and comparison overrides',()=>{
  const piece=study(),definition=checkMotif(piece,motif());
  const result=definedMotifs(piece,[],[definition])[0];
  assert.equal(result.left.notes.length,3);
  assert.equal(result.right.notes.length,3);
  assert.equal(result.delta,2);
  assert.equal(result.comment,'Décalé d’un ton.');
  const solo={...definition,id:'motif-solo',right:undefined};
  assert.equal(definedMotifs(piece,[],[solo])[0].right,undefined);
  assert.equal(definedMotifs(piece,[{id:'automatic'}],[{...definition,replaces:'automatic'}]).length,1);
  assert.throws(()=>checkMotif(piece,{...definition,left:{start:0,end:0,startNote:'em-note-0-0-3',endNote:'em-note-0-0-1'}}),/attaque/);
  assert.throws(()=>checkMotif(piece,{...definition,right:{start:3,end:9}}),/mesures/);
});

test('notebooks for all tabs, motifs and selected tonality survive JSON restoration',()=>{
  const piece=study();
  const notebooks=Object.fromEntries(['form','phrases','motifs','harmony','targets','rhythm'].map(k=>[k,'Notes '+k]));
  const data={pieces:[{id:'piece-test',type:'grid',title:'Test',feel:'jazz',input:'C | F | G | C'}],
    markers:{'piece-test':{notebooks,motifs:[motif()],tonality:{root:9,mode:'minor'}}}};
  const restored=readBackup(makeBackup(data),[],()=>piece);
  assert.deepEqual(restored.markers['piece-test'].notebooks,notebooks);
  assert.deepEqual(restored.markers['piece-test'].motifs,[motif()]);
  assert.deepEqual(restored.markers['piece-test'].tonality,{root:9,mode:'minor'});
  data.markers['piece-test'].notebooks.unknown='Texte';
  assert.throws(()=>readBackup(makeBackup(data),[],()=>piece),/carnet/);
});

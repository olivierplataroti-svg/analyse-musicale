import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeForm,checkForm,customForm} from '../dist/form.js';
import {analyzeHarmony,parseGrid,pickupOffset,rhythmData,updatePhrase} from '../dist/music.js';
import {proposePhrases} from '../dist/phrasing.js';
import {analyzeMotifs,targetNotes} from '../dist/comparison.js';
import {makeBackup,readBackup,mergeBackup} from '../dist/backup.js';

let nextNote=0;
function note(midi,start,length=1,extra={}) {
  return {id:'em-note-0-0-'+nextNote++,name:{midi,pc:midi%12,label:'C',octave:4},start,length,
    staff:1,voice:'1',part:0,tie:false,...extra};
}
function bar(notes,extra={}) {
  return {number:'1',beats:4,beatType:4,duration:4,notes,melody:notes,chords:[],repeat:[],...extra};
}
function scale(base) {
  return bar([0,2,4,5].map((step,i)=>note(base+step,i)));
}
const score=(measures,title='Partition de test')=>({kind:'score',title,measures});
const grid=(rows,title='Grille de test')=>parseGrid(rows,title,'jazz');
const chord=symbol=>grid(symbol).measures[0].chords[0];
const theme=base=>Array.from({length:8},(_,index)=>scale(base+index%4));
const spans=form=>form.sections.map(({label,start,end})=>[label,start+1,end+1]);

test('form of 32 bars, anacrusis in a complete bar and a varied ending',()=>{
  const lead=bar([note(60,1),note(62,2),note(64,3)]);
  const a=theme(60),aPrime=theme(60),b=theme(73),c=theme(48);
  aPrime.splice(5,3,scale(68),scale(69),scale(67));
  const piece=score([lead,...a,...aPrime,...b,...c]);
  const form=analyzeForm(piece);
  assert.equal(form.label,'AA′BC');
  assert.deepEqual(spans(form),[['Anacrouse',1,1],['A',2,9],['A′',10,17],['B',18,25],['C',26,33]]);
  assert.equal(form.sections[1].group,form.sections[2].group);
});

test('theme repetitions, written marks and an uncertain form',()=>{
  assert.equal(analyzeForm(score([...theme(60),...theme(60),...theme(73),...theme(60)])).label,'AABA');
  const varied=theme(60);
  varied[7]=scale(69);
  assert.equal(analyzeForm(score([...theme(60),...varied,...theme(73),...theme(60)])).label,'AA′BA');
  const modules=Array.from({length:12},(_,i)=>({...scale(48+i),rehearsal:{0:'A1',4:'A2',8:'B'}[i]}));
  const written=analyzeForm(score(modules));
  assert.equal(written.label,'A1 – A2 – B');
  assert.deepEqual(spans(written),[['A1',1,4],['A2',5,8],['B',9,12]]);
  assert.equal(analyzeForm(score(Array.from({length:16},(_,i)=>scale(48+i)))).label,'Forme à confirmer');
});

test('three 16-bar choruses, seven jazz blues choruses and a partial chorus',()=>{
  const pattern='F7 | F7 | F7 | F7 | Bb7 | Bb7 | F7 | F7 | C7 | Bb7 | C7 | Bb7 | C7 | Bb7 | F7 | C7';
  const full=analyzeForm(grid(Array(3).fill(pattern).join(' | '),'Blues en 16 mesures en Fa'));
  assert.equal(full.label,'Blues en 16 mesures');
  assert.equal(full.choruses,3);
  assert.deepEqual(spans(full),[['Chorus 1',1,16],['Chorus 2',17,32],['Chorus 3',33,48]]);
  assert.equal(analyzeForm(grid(pattern+' | '+pattern+' | F7 | F7','Blues en 16 mesures')).partial,true);
  const jazz='F7 | F7 | F7 | F7 | Bb7 | Bdim7 | F/C | D7 | Gm7 | C7 | F7 D7 | Gm7 C7';
  assert.equal(analyzeForm(grid(Array(7).fill(jazz).join(' | '),'Étude de Blues en Fa')).choruses,7);
  const sparse=score(Array.from({length:48},()=>scale(60)),'Blues 16 mesures');
  assert.equal(analyzeForm(sparse).choruses,3);
});

test('regular double bars identify old OCR blues even with missing chord symbols',()=>{
  const measures=Array.from({length:84},(_,i)=>bar(scale(36+i).notes,{
    doubleBar:[11,23,35,47,59,83].includes(i),
    chords:i%12===0 && i!==12?[chord('F7')]:i%12===9?[chord('C7')]:[]
  }));
  const blues=analyzeForm(score(measures,'Étude de Blues - 84 mesures'));
  assert.equal(blues.label,'Blues en 12 mesures');
  assert.equal(blues.choruses,7);
  assert.deepEqual(spans(blues).at(-1),['Chorus 7',73,84]);
  assert.equal(analyzeForm(score(measures)).label,'Sections repérées');
});

test('phrases recognise silence, held notes and a pickup inside the same bar',()=>{
  const start=bar([note(69,2.5,.5),note(65,3,.5),note(64,3.5,.5)]);
  const held=bar([note(65,0,3,{type:'half'}),note(60,3,.5),note(60,3.5,.5)]);
  const gap=bar([note(64,0),note(65,1),note(67,3)]);
  const piece=score([start,held,gap,scale(64),scale(66)]);
  const phrases=proposePhrases(piece);
  assert.equal(phrases[0].endNote,held.melody[0].id);
  assert.equal(phrases[1].startNote,held.melody[1].id);
  assert(phrases[0].cues.includes('Relance en fin de mesure'));
  assert(phrases[1].cues.some(cue=>cue.includes('Silence')));
  assert.equal(proposePhrases(score(Array.from({length:6},()=>bar([note(60,0,2),note(62,2,2)])))).length,1);
});

test('editing exact phrase boundaries moves the neighboring phrase',()=>{
  const m=scale(60), next=scale(62);
  const phrases=[{id:'p0',label:'1',title:'Phrase 1',start:0,end:0,endNote:m.melody[1].id},
    {id:'p1',label:'2',title:'Phrase 2',start:0,end:1,startNote:m.melody[2].id}];
  const adjusted=updatePhrase(score([m,next]),phrases,0,{start:0,end:0,endNote:m.melody[2].id});
  assert.equal(adjusted[1].startNote,m.melody[3].id);
  assert.equal(adjusted[0].proposal,false);
});

test('major and minor ii–V–I have distinct tones and a rest interrupts the chain',()=>{
  const piece=grid('Dm7 | G7 | Cmaj7 | Am7b5 | D7 | Gm');
  const detected=analyzeHarmony(piece,[]);
  assert.deepEqual(detected.map(e=>[e.name,e.tone]),[['II–V–I majeur','major'],['II–V–I mineur','minor']]);
  assert.equal(analyzeHarmony(grid('Dm7 | G7 N.C. | Cmaj7'),[]).length,0);
  assert.equal(analyzeHarmony({...grid('C7 | C7 | C7 | C7 | F7 | F7 | C7 | C7 | G7 | F7 | C7 | G7'),feel:'blues'},[]).filter(e=>e.tag==='IV7').length,2);
});

test('target notes use the actual chord, strong beats and only new attacks',()=>{
  const c7=chord('C7'),aFlat=chord('Ab7'),c6=chord('C6');
  const p=score([
    bar([note(60,0),note(67,1),note(64,2),note(70,3)],{chords:[c7]}),
    bar([note(67,0),note(66,2),note(68,3)],{chords:[{...aFlat,time:2}]}),
    bar([note(68,0),note(72,1),note(75,2)],{beats:3,duration:3,chords:[aFlat]}),
    bar([note(69,0),note(64,2)],{chords:[c6],noChord:true,noChordTimes:[2]}),
    bar([note(60,0,1,{tie:true}),note(64,2)])
  ]);
  assert.deepEqual(targetNotes(p,[]).map(t=>[t.measure,t.note.start,t.role]),[
    [0,0,'Fondamentale'],[0,2,'Tierce'],[1,0,'Quinte'],[1,2,'Septième'],[2,0,'Fondamentale']
  ]);
});

test('motifs compare whole measures and detect a variation in accompaniment',()=>{
  const a=scale(60),b={...scale(60),chords:[chord('Am')]};
  a.chords=[chord('C')];
  const pairs=analyzeMotifs(score([a,scale(73),b]),[]);
  const match=pairs.find(m=>m.left.start===0 && m.right.start===2);
  assert.equal(match.type,'measureVariation');
  assert.equal(match.differences[0].harmony,'C → Am');
  assert.equal(analyzeMotifs(score([scale(60),scale(60)]),[])[0].type,'measure');
});

test('rhythm displays triplets and sixteenths together and aligns anacrusis',()=>{
  const mixed=bar([note(60,0,.25),note(62,.25,.25),note(64,1/3,1/3),note(63,1.5,1.5)]);
  const rhythm=rhythmData(mixed);
  assert.equal(rhythm.divisions,12);
  for (const n of mixed.notes) assert(rhythm.cells.some(cell=>Math.abs(cell.time-n.start)<.003));
  assert.deepEqual(rhythm.sync,[1.5]);
  const short=bar([note(60,0,.5)],{duration:1});
  assert.equal(rhythmData(short,pickupOffset(short,0)).cells[0].label,'4');
});

test('custom form and notes survive a JSON export and restore',()=>{
  const record={id:'piece-test',type:'grid',title:'Forme',feel:'jazz',input:'C | F | G | C'};
  const form=checkForm({label:'ABA',sections:[
    {label:'A',start:0,end:0},{label:'B',start:1,end:2},{label:'A',start:3,end:3}]},4);
  const p0={id:'p0',label:'1',title:'Phrase 1',start:0,end:3,cues:['Silence']};
  const library={pieces:[record],markers:{[record.id]:{form,formColors:{0:'#914089'},phrases:[p0],colors:{p0:'#223344'},notes:{p0:'Repère'}}}};
  const restored=readBackup(makeBackup(library),[],r=>parseGrid(r.input,r.title,r.feel));
  assert.deepEqual(restored.markers[record.id].form,form);
  assert.deepEqual(restored.markers[record.id].formColors,{0:'#914089'});
  assert.deepEqual(restored.markers[record.id].phrases[0].cues,['Silence']);
  assert.equal(restored.markers[record.id].notes.p0,'Repère');
  assert.equal(restored.markers[record.id].colors.p0,'#223344');
  assert.equal(customForm(form,4).source,'Forme personnalisée');
  assert.deepEqual(mergeBackup({pieces:[],markers:{}},restored).pieces,[record]);
  assert.throws(()=>checkForm({label:'ABA',sections:[{label:'A',start:0,end:2},{label:'B',start:2,end:3}]},4),/dans l’ordre/);
  assert.throws(()=>readBackup('{',[],()=>null),/JSON est illisible/);
});

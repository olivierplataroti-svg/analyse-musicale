import test from 'node:test';
import assert from 'node:assert/strict';
import {parseGrid,completeScoreTitle} from '../dist/music.js';
import {checkChordEdits,applyChordEdits} from '../dist/score-edits.js';
import {targetNotes} from '../dist/comparison.js';
import {makeBackup,readBackup} from '../dist/backup.js';
import {textLift,overlaps} from '../dist/score-text.js';

test('printed truncated titles recover the complete filename without inventing missing text',()=>{
  assert.equal(completeScoreTitle('Relevé Clark Te...','','Relevé Clark Terry — Blues.musicxml'),'Relevé Clark Terry — Blues');
  assert.equal(completeScoreTitle('Relevé Clark Te…','Relevé Clark Terry — chorus','score.xml'),'Relevé Clark Terry — chorus');
  assert.equal(completeScoreTitle('Autumn Leaves','','Autumn Leaves version corrigée.xml'),'Autumn Leaves');
  assert.equal(completeScoreTitle('Titre…','','inconnu.xml'),'Titre…');
});

test('manual chords preserve altered pitches and bass notes, and drive target-note analysis',()=>{
  const raw=parseGrid('C | F','Étude','jazz');raw.kind='score';
  const notes=[{id:'em-note-0-0-0',start:0,length:1,name:{midi:61,pc:1,label:'D♭',octave:4},part:0,staff:1,voice:'1'},
    {id:'em-note-0-0-1',start:2,length:1,name:{midi:66,pc:6,label:'F♯',octave:4},part:0,staff:1,voice:'1'}];
  raw.measures[0].notes=raw.measures[0].melody=notes;
  const edits=checkChordEdits(raw,{0:[{time:2,symbol:'D7/F#'},{time:0,symbol:'Dbmaj7'}],1:[]});
  const revised=applyChordEdits(raw,edits);
  assert.deepEqual(revised.measures[0].chords.map(c=>[c.time,c.label,c.root]),[[0,'D♭maj7',1],[2,'D7/F♯',2]]);
  assert.equal(revised.measures[0].notes,notes);
  assert.equal(raw.measures[0].chords[0].label,'C');
  assert.equal(revised.measures[1].chords.length,0);
  assert.equal(revised.measures[1].customChords,true);
  assert.deepEqual(targetNotes(revised,[]).map(t=>t.note.id),notes.map(n=>n.id));
  assert.throws(()=>checkChordEdits(raw,{0:[{time:4,symbol:'G7'}]}),/intérieur/);
  assert.throws(()=>checkChordEdits(raw,{0:[{time:0,symbol:'Cm7'},{time:0,symbol:'F7'}]}),/même moment/);
  assert.throws(()=>checkChordEdits(raw,{0:[{time:0,symbol:'accord inconnu'}]}),/non reconnu/);
});

test('empty corrections, N.C., chord positions and a complete personal title survive JSON',()=>{
  const record={id:'my-score',type:'grid',input:'C | F | G',title:'Étude',feel:'jazz'};
  const settings={title:'Mon étude complète — premier chorus',chords:{0:[{time:0,symbol:'Cm7b5'},{time:2,symbol:'F7#9'}],1:[],2:[{time:0,symbol:'N.C.'}]},notebooks:{harmony:'Ma correction'}};
  const restored=readBackup(makeBackup({pieces:[record],markers:{'my-score':settings},removedExamples:[]}),[],r=>parseGrid(r.input,r.title,r.feel));
  assert.deepEqual(restored.markers['my-score'].chords,settings.chords);
  assert.equal(restored.markers['my-score'].title,settings.title);
  const p=applyChordEdits(parseGrid(record.input,record.title,record.feel),restored.markers['my-score'].chords);
  assert.deepEqual(p.measures[2].noChordTimes,[0]);
});

test('measure numbers and printed directions occupy separate rows above chord symbols',()=>{
  const chord={x:100,y:100,width:240,height:160},number={x:90,y:120,width:100,height:90};
  const dy=textLift(number,[chord],{number:true});
  assert(!overlaps({...number,y:number.y+dy},chord,60));
  assert.equal(textLift({x:900,y:100,width:100,height:100},[chord]),0);
  const text={x:120,y:140,width:300,height:130};
  assert(!overlaps({...text,y:text.y+textLift(text,[chord])},chord,60));
});

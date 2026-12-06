import test from 'node:test';
import assert from 'node:assert/strict';
import {parseChordSymbol} from '../dist/chords.js';
import {tokens} from '../dist/recognition/annotate.js';
import {chordRegions} from '../dist/recognition/ocr.js';
import {parseGrid} from '../dist/music.js';

test('printed chord symbols preserve flats, extensions, altered degrees and bass notes',()=>{
  for (const [symbol,kind] of [
    ['Cm7','minor-seventh'],['F7','dominant'],['B♭maj7','major-seventh'],['E♭maj7','major-seventh'],
    ['Am7(b5)','half-diminished'],['Aø7','half-diminished'],['D7(#5)','dominant'],
    ['G7(b9,#11)','dominant'],['C6/9','major-sixth'],['Cm69','minor-sixth'],
    ['CmMaj7','major-minor'],['F#°7','diminished-seventh'],['CΔ7/E','major-seventh'],['C7sus4','suspended-fourth']
  ]) assert.equal(parseChordSymbol(symbol)?.kind,kind,symbol);
  assert.deepEqual(parseChordSymbol('D7(#5)').degrees,[{value:5,alter:1,type:'alter'}]);
  assert.equal(parseChordSymbol('B♭maj7').alter,-1);
  assert.equal(parseChordSymbol('CΔ7/E♭').bassAlter,-1);
  for (const text of ['Allegro','Der','Fine','Am7)5','Am75']) assert.equal(parseChordSymbol(text),null,text);
  for (const text of ['Am7)5','Am75','Am7(55)']) assert.equal(parseChordSymbol(text,{ocr:true}).kind,'half-diminished',text);
  assert.deepEqual(parseChordSymbol('D7(%5)',{ocr:true}).degrees,[{value:5,alter:1,type:'alter'}]);
});

test('superscript PDF chord fragments join while adjacent chords stay independent',()=>{
  const item=(str,x,y,h,w)=>({str,x,y,h,w});
  const source=[item('E',10,40,20,12),item('\uE260',22,37,12,6),item('maj7',29,32,12,25),
    item('Am7',100,40,20,34),item('(b5)',137,33,12,26),item('D7',210,40,20,24)];
  assert.deepEqual(tokens(source).map(t=>t.str),['Ebmaj7','Am7(b5)','D7']);
});

test('chord crops exclude the staff and the lower staff of a piano system',()=>{
  const regions=chordRegions([[30,100,900,140,0],[30,210,900,250,0],[30,400,900,440,1]],1000,800);
  assert.equal(regions.length,2);
  assert(regions[0].y+regions[0].height<100);
  assert(regions[1].y>250);
  assert(regions[1].y+regions[1].height<400);
});

test('grid analysis keeps the altered fifth, seventh and minor-major harmony',()=>{
  const chords=parseGrid('Am7(b5) | D7(#5) | GmMaj7 | C6/9 | G7add13 | D7b9','Accords','jazz').measures.map(m=>m.chords[0]);
  assert.deepEqual(chords.map(c=>[c.third,c.fifth,c.seventh]),[[3,6,10],[4,8,10],[3,7,11],[4,7,null],[4,7,10],[4,7,10]]);
  assert(chords[5].dominant);
});

test('minor-major ninths and thirteenths keep the major seventh and their extensions',()=>{
  for (const [label,extensions] of [['Cm(maj9)',[9]],['FmMaj11',[9,11]],['Cm(maj13)',[9,11,13]]]) {
    const chord=parseChordSymbol(label);
    assert.equal(chord.kind,'major-minor');
    assert.deepEqual(chord.degrees.filter(d=>d.type==='add').map(d=>d.value).sort((a,b)=>a-b),extensions);
  }
  const piece=parseGrid('CmMaj9 | FmMaj13','Étude','jazz');
  assert.equal(piece.measures[0].chords[0].third,3);
  assert.equal(piece.measures[0].chords[0].seventh,11);
  assert.equal(piece.measures[1].chords[0].seventh,11);
});

test('chords above empty melody measures use bass anchors from the same piano system',()=>{
  const first={},second={},unrelated={};
  const anchor=(x,measure)=>({x,el:{parentNode:measure}});
  const melody=[anchor(20,first),anchor(60,first)];
  const bass=[anchor(20,first),anchor(100,second),anchor(150,second)];
  const other=[anchor(30,unrelated)];
  const byStaff=new Map([['0/0',melody],['0/1',bass],['0/2',other]]);
  const staffs=[[0,10,200,30,0],[0,50,200,70,0],[0,100,200,120,1]];
  assert.deepEqual(staffAnchors(byStaff,staffs,0,0),[...melody,...bass.slice(1)]);
  assert.deepEqual(staffAnchors(new Map([['0/1',bass]]),staffs,0,0),bass);
  assert.deepEqual(staffAnchors(byStaff,staffs,0,undefined),[]);
});
import {staffAnchors} from '../dist/recognition/annotate.js';

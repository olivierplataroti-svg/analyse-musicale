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

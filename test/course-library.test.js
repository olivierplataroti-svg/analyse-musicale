import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {courseLibrary,courseGroup,libraryRecords,originalPdf,resolveCourseRecord} from '../dist/course-library.js';
import {makeBackup,readBackup,mergeBackup} from '../dist/backup.js';
import {parseGrid} from '../dist/music.js';

const parse=record=>record.type==='pdf'
  ? {title:record.title,measures:[]}
  : parseGrid(record.input ?? 'C | F | G | C',record.title ?? 'Transcription','jazz');

test('all 40 chapters have distinct PDF assets, including five standards and the two chapter 26s',()=>{
  assert.equal(courseLibrary.length,40);
  assert.equal(new Set(courseLibrary.map(record=>record.id)).size,40);
  assert.equal(new Set(courseLibrary.map(record=>record.pdfName)).size,40);
  for (const [group,count] of [['standards',5],['tetrades',4],['chapters',25],['extras',6]]) {
    assert.equal(courseLibrary.filter(record=>courseGroup(record.id)===group).length,count);
  }
  for (const record of courseLibrary) {
    const file=new URL('../dist/scores/lbdi/'+record.pdfName,import.meta.url);
    assert(existsSync(file),record.pdfName);
    assert.match(readFileSync(file).subarray(0,1024).toString(),/%PDF-/);
    assert(record.sourcePdf && record.pages>0);
    assert.equal(record.type,'score');
    assert.equal(record.preparedCourse,true);
    assert.match(record.xml,/<score-partwise[\s>]/);
    assert.match(record.xml,/<note\b[^>]*>\s*<pitch>/);
    assert.match(record.xml,/<work-title>Chapitre /);
    assert.equal(record.filename,record.pdfName.replace(/\.pdf$/i,'.musicxml'));
  }
  const allScores=courseLibrary.map(record=>record.xml).join('');
  assert.equal((allScores.match(/<harmony\b/g)??[]).length,2085);
  assert.equal((allScores.match(/data-source-symbol="repeat"/g)??[]).length,58);
  assert.equal((allScores.match(/Variante : /g)??[]).length,3);
  assert(courseLibrary.some(record=>record.id==='lbdi-chapitre-26a'));
  assert(courseLibrary.some(record=>record.id==='lbdi-chapitre-26b'));
});

test('legacy course PDFs use the prepared analysis while personal transcriptions and deletion choices remain intact',()=>{
  const prepared=courseLibrary.find(record=>record.id==='lbdi-chapitre-16');
  const legacy={id:prepared.id,type:'pdf',title:'Mon Solar',pages:2,sourcePdf:true,pdfName:prepared.pdfName};
  const saved={pieces:[legacy],markers:{[legacy.id]:{title:'Mon titre conservé'}},removedExamples:[]};
  const records=libraryRecords(courseLibrary,saved);
  assert.equal(records.length,40);
  assert.equal(records.find(record=>record.id===legacy.id).xml,prepared.xml);
  assert.equal(records.find(record=>record.id===legacy.id).title,'Mon Solar');
  assert.equal(legacy.type,'pdf');
  const personal={...prepared,xml:'<score-partwise><work><work-title>Ma correction</work-title></work></score-partwise>'};
  assert.equal(resolveCourseRecord(personal),personal);
  const portable=makeBackup({...saved,pieces:saved.pieces.map(resolveCourseRecord)},[{id:legacy.id,base64:Buffer.from('%PDF-1.7\noriginal').toString('base64')}]);
  const restored=readBackup(portable,courseLibrary,parse);
  assert.equal(restored.pieces[0].xml,prepared.xml);
  assert.equal(restored.markers[legacy.id].title,'Mon titre conservé');
});

test('restoring an older backup preserves all chapters and annotations of pieces absent from it',()=>{
  const personal={id:'my-old-piece',type:'grid',input:'C | F | G | C',title:'Mon morceau',feel:'jazz'};
  const current={pieces:[],markers:{'lbdi-chapitre-10':{notebooks:{harmony:'Mes repères récents'}}}};
  const backup=readBackup(makeBackup({pieces:[personal],markers:{},removedExamples:[]}),courseLibrary,parse);
  const restored=mergeBackup(current,backup);
  assert.equal(libraryRecords(courseLibrary,restored).length,41);
  assert.equal(restored.markers['lbdi-chapitre-10'].notebooks.harmony,'Mes repères récents');
  assert.equal(new Set(libraryRecords(courseLibrary,restored).map(record=>record.id)).size,41);
  const removed={...restored,removedExamples:['lbdi-chapitre-10']};
  assert(!libraryRecords(courseLibrary,mergeBackup(removed,backup)).some(record=>record.id==='lbdi-chapitre-10'));
});

test('a personal transcription replaces a built-in PDF once and survives JSON with its original and notebook',async()=>{
  const builtin=courseLibrary.find(record=>record.id==='lbdi-chapitre-10');
  const transcription={id:builtin.id,type:'score',xml:'<score-partwise/>',filename:'Satin Doll.musicxml',sourcePdf:true,pdfName:builtin.pdfName};
  const settings={notebooks:{harmony:'Une cadence à retenir'},chords:{0:[{time:0,symbol:'Dm7'}]}};
  const backup=makeBackup({pieces:[transcription],markers:{[builtin.id]:settings}},[
    {id:builtin.id,base64:Buffer.from('%PDF-1.7\noriginal PDF').toString('base64')}
  ]);
  const restored=readBackup(backup,courseLibrary,parse);
  const records=libraryRecords(courseLibrary,restored);
  assert.equal(records.length,40);
  assert.equal(records.filter(record=>record.id===builtin.id).length,1);
  assert.equal(records.find(record=>record.id===builtin.id).type,'score');
  assert.equal(restored.markers[builtin.id].notebooks.harmony,settings.notebooks.harmony);
  assert.equal(await restored.pdfs[0][1].text(),'%PDF-1.7\noriginal PDF');
  const invalid={...transcription,type:'grid',input:'C | F',title:'Collision',feel:'jazz'};
  assert.throws(()=>readBackup(makeBackup({pieces:[invalid],markers:{}}),courseLibrary,parse),/identifiant/);
});

test('original PDFs load on demand, cache after opening and reuse personal originals',async()=>{
  const record=courseLibrary.find(record=>record.id==='lbdi-chapitre-33');
  const cache=new Map();let calls=0;
  const options={read:async id=>cache.get(id),write:async(id,file)=>cache.set(id,file),request:async url=>{
    calls++;
    assert.equal(url.pathname.split('/').at(-1),record.pdfName);
    return new Response(readFileSync(new URL('../dist/scores/lbdi/'+record.pdfName,import.meta.url)));
  }};
  const first=await originalPdf(record,options);
  assert.equal(first.type,'application/pdf');
  assert.equal(await originalPdf(record,options),first);
  assert.equal(calls,1);
  const personal=new Blob(['%PDF-1.7\nmy version'],{type:'application/pdf'});
  cache.set(record.id,personal);
  assert.equal(await originalPdf(record,options),personal);
  assert.equal(await originalPdf({id:'another-personal-file'},options),undefined);
  assert.equal(calls,1);
});

test('catalogue PDFs remain readable without local storage and reject failed or invalid downloads',async()=>{
  const record=courseLibrary[0];
  const unavailable=async()=>{throw Error('Storage unavailable');};
  const blob=await originalPdf(record,{read:unavailable,write:unavailable,request:async()=>new Response('%PDF-1.7\noriginal')});
  assert.match(await blob.text(),/^%PDF-/);
  await assert.rejects(originalPdf(record,{read:async()=>undefined,request:async()=>new Response('no',{status:404})}),/indisponible/);
  await assert.rejects(originalPdf(record,{read:async()=>undefined,request:async()=>new Response('<html>sign in</html>')}),/illisible/);
  await assert.rejects(originalPdf({id:'personal'},{read:unavailable}),/Storage unavailable/);
});

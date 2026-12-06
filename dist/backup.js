import {validColor} from './palette.js';
import {checkForm} from './form.js';
import {checkMotif} from './comparison.js';
import {checkTonality} from './tonality.js';
import {checkChordEdits} from './score-edits.js';

const format = 'analyse-musicale';
const version = 1;
const object = value => value !== null && typeof value==='object' && !Array.isArray(value);
const pieceId = value => typeof value==='string' && /^[a-z0-9][a-z0-9-]{0,80}$/i.test(value);
const phraseId = value => typeof value==='string' && /^p\d+$/.test(value);
const noteId = value => typeof value==='string' && /^em-note-\d+-\d+-\d+$/.test(value);
const text = value => typeof value==='string';
const between = (value,max) => Number.isInteger(value) && value>=0 && value<max;

export function makeBackup(saved,pdfs=[]) {
  return JSON.stringify({format,version,exportedAt:new Date().toISOString(),data:{
    pieces:saved.pieces, markers:saved.markers, removedExamples:saved.removedExamples ?? [], ...(pdfs.length?{pdfs}:{})
  }},null,2);
}

function checkPiece(record) {
  if (!object(record) || !pieceId(record.id)) throw Error('Un morceau de la sauvegarde a un identifiant invalide.');
  const pdf=record.sourcePdf===true && text(record.pdfName) && record.pdfName
    ? {sourcePdf:true,pdfName:record.pdfName}:{};
  if (record.type==='score' && text(record.xml) && text(record.filename) && record.filename) {
    const revision=pdf.sourcePdf && Number.isInteger(record.preparedRevision) && record.preparedRevision>0
      ? {preparedRevision:record.preparedRevision}:{};
    return {id:record.id,type:'score',xml:record.xml,filename:record.filename,...pdf,...revision};
  }
  if (record.type==='pdf' && pdf.sourcePdf && text(record.title) && record.title && Number.isInteger(record.pages) && record.pages>0) {
    return {id:record.id,type:'pdf',title:record.title,pages:record.pages,...pdf};
  }
  if (record.type==='grid' && text(record.input) && text(record.title) && ['jazz','blues','other'].includes(record.feel)) {
    return {id:record.id,type:'grid',input:record.input,title:record.title,feel:record.feel};
  }
  throw Error('Un morceau de la sauvegarde est incomplet.');
}

function phraseMarkers(data, measures) {
  const count=measures.length;
  if (!Array.isArray(data) || !data.length) throw Error('Limites de phrases invalides.');
  const ids=new Set();
  return data.map(p=>{
    if (!object(p) || !phraseId(p.id) || ids.has(p.id) || !text(p.label) || !text(p.title) ||
        !between(p.start,count) || !between(p.end,count) || p.start>p.end) {
      throw Error('Limites de phrases invalides.');
    }
    ids.add(p.id);
    const phrase={id:p.id,label:p.label,title:p.title,start:p.start,end:p.end,proposal:p.proposal===true};
    for (const field of ['description','memory','similar']) if (text(p[field])) phrase[field]=p[field];
    if (p.tentative===true) phrase.tentative=true;
    if (Array.isArray(p.cues)) phrase.cues=p.cues.filter(cue=>text(cue) && cue.length<=160).slice(0,8);
    if (between(p.change,count)) phrase.change=p.change;
    if (Number.isFinite(p.beat) && p.beat>=0 && p.beat<=measures[p.start].duration) phrase.beat=p.beat;
    for (const field of ['startNote','endNote']) {
      const index=field==='startNote'?p.start:p.end;
      const id=p[field];
      if (noteId(id) && measures[index].notes.some(note=>note.id===id)) phrase[field]=id;
    }
    return phrase;
  });
}
function phraseValues(data, valid) {
  if (data===undefined) return {};
  if (!object(data)) throw Error('Les informations des phrases sont invalides.');
  const entries=Object.entries(data);
  if (entries.some(([id,value])=>!phraseId(id) || !valid(value))) throw Error('Les informations des phrases sont invalides.');
  return Object.fromEntries(entries);
}

export function readBackup(source, examples, parsePiece) {
  let backup;
  try {backup=JSON.parse(source.trim());}
  catch {throw Error('Le fichier JSON est illisible.');}
  if (!object(backup) || backup.format!==format) throw Error('Choisis une sauvegarde créée par Analyse musicale.');
  if (backup.version!==version) throw Error('Cette version de sauvegarde est incompatible.');
  const data=backup.data;
  if (!object(data) || !Array.isArray(data.pieces) || !object(data.markers) || !Array.isArray(data.removedExamples)) {
    throw Error('La sauvegarde est incomplète.');
  }
  const exampleIds=new Set(examples.map(record=>record.id));
  const parsed=new Map();
  const pieces=data.pieces.map(raw=>{
    const record=checkPiece(raw);
    const example=examples.find(item=>item.id===record.id);
    // A built-in PDF can acquire a personal transcription and annotations.
    const pdfOverride=(example?.type==='pdf' || example?.preparedCourse===true) && record.sourcePdf && record.pdfName===example.pdfName &&
      ['pdf','score'].includes(record.type);
    if (example && !pdfOverride || parsed.has(record.id)) throw Error('Un identifiant de morceau est utilisé plusieurs fois.');
    const piece=parsePiece(record);
    parsed.set(record.id,piece);
    return {...record,title:piece.title};
  });
  const originals=new Set(pieces.filter(record=>record.sourcePdf).map(record=>record.id));
  if (data.pdfs!==undefined && !Array.isArray(data.pdfs)) throw Error('Les PDF de la sauvegarde sont illisibles.');
  const pdfs=(data.pdfs??[]).map(entry=>{
    if (!object(entry) || !originals.delete(entry.id) || !text(entry.base64)) throw Error('Un PDF de la sauvegarde est invalide.');
    const bytes=typeof Uint8Array.fromBase64==='function'
      ? Uint8Array.fromBase64(entry.base64)
      : Uint8Array.from(atob(entry.base64),value=>value.charCodeAt(0));
    if (!new TextDecoder().decode(bytes.subarray(0,1024)).includes('%PDF-')) throw Error('Un PDF de la sauvegarde est illisible.');
    return [entry.id,new Blob([bytes],{type:'application/pdf'})];
  });
  if (originals.size) throw Error('Il manque un PDF original dans la sauvegarde.');
  const markers={};
  for (const [id,settings] of Object.entries(data.markers)) {
    if (!object(settings) || !parsed.has(id) && !exampleIds.has(id)) throw Error('La sauvegarde contient des repères sans morceau associé.');
    const current={
      notes:phraseValues(settings.notes,value=>text(value) && value.length<=400),
      colors:phraseValues(settings.colors,validColor)
    };
    if (settings.notebooks!==undefined) {
      if (!object(settings.notebooks) || Object.entries(settings.notebooks).some(([layer,note])=>
        !['form','phrases','motifs','harmony','targets','rhythm'].includes(layer) || !text(note) || note.length>10000)) {
        throw Error('Le carnet de notes est invalide.');
      }
      current.notebooks={...settings.notebooks};
    }
    if (settings.tonality!==undefined) current.tonality=checkTonality(settings.tonality);
    if (settings.title!==undefined) {
      if (!text(settings.title) || !settings.title.trim() || settings.title.length>500) throw Error('Titre personnalisé invalide.');
      current.title=settings.title.trim();
    }
    if (settings.chords!==undefined) {
      const piece=parsed.get(id) ?? parsePiece(examples.find(record=>record.id===id));
      current.chords=checkChordEdits(piece,settings.chords);
    }
    if (settings.phrases!==undefined || settings.form!==undefined || settings.formColors!==undefined || settings.motifs!==undefined) {
      const piece=parsed.get(id) ?? parsePiece(examples.find(record=>record.id===id));
      if (settings.phrases!==undefined) current.phrases=phraseMarkers(settings.phrases,piece.measures);
      if (settings.form!==undefined) current.form=checkForm(settings.form,piece.measures.length);
      if (settings.motifs!==undefined) {
        if (!Array.isArray(settings.motifs)) throw Error('Les motifs sont invalides.');
        current.motifs=settings.motifs.map(m=>checkMotif(piece,m));
        if (new Set(current.motifs.map(m=>m.id)).size!==current.motifs.length) throw Error('Deux motifs ont le même identifiant.');
      }
      if (settings.formColors!==undefined) {
        if (!object(settings.formColors) || Object.entries(settings.formColors).some(([start,color])=>
          !/^(?:0|[1-9]\d*)$/.test(start) || !between(Number(start),piece.measures.length) || !validColor(color))) {
          throw Error('Les couleurs de la forme sont invalides.');
        }
        current.formColors=settings.formColors;
      }
    }
    markers[id]=current;
  }
  if (data.removedExamples.some(id=>!exampleIds.has(id))) throw Error('Un exemple de la sauvegarde est inconnu.');
  return {pieces,markers,removedExamples:[...new Set(data.removedExamples)],pdfs};
}

export function mergeBackup(current, backup) {
  const pieces=new Map([...current.pieces,...backup.pieces].map(record=>[record.id,record]));
  const markers={...current.markers};
  // Restoring an imported piece also restores the absence of custom annotations.
  for (const {id} of backup.pieces) delete markers[id];
  Object.assign(markers,backup.markers);
  return {...current,pieces:[...pieces.values()],markers,
    removedExamples:[...new Set([...(current.removedExamples ?? []),...backup.removedExamples])]};
}

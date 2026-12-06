import {demoXML,demoPhrases,jazzDemoXML} from './demo.js';
import {parseXML,parseGrid,legacyPassages,phraseAt,analyzeHarmony,beatLabel,pickupOffset,rhythmData,noteName,boundaryNotes,phraseStartNote,phraseEndNote,updatePhrase,genericGridLabel,displayTitle,completeScoreTitle} from './music.js';
import {proposePhrases} from './phrasing.js';
import {analyzeForm,checkForm,customForm} from './form.js';
import {renderScore,annotateScore} from './engrave.js';
import {defaultPhraseColors,defaultFormColors,defaultPickupColor,colorVariables,validColor} from './palette.js';
import {analyzeMotifs,targetNotes,motifClasses,checkMotif,definedMotifs} from './comparison.js';
import {applyTonality,checkTonality,tonalityLabel,tonalModes} from './tonality.js';
import {makeBackup,readBackup,mergeBackup} from './backup.js';
import {isPdf,openPdf,pdfTitle,preparedScore,preparedScoreRevision,renderPdfPage} from './recognition/pdf.js';
import {storePdf,removePdf,restorePdfs} from './pdf-store.js';
import {applyChordEdits,checkChordEdits} from './score-edits.js';
import {courseLibrary,courseGroup,libraryRecords,originalPdf,resolveCourseRecord} from './course-library.js';

await globalThis.musicRuntimeReady;

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
const icon = name => `<svg aria-hidden="true"><use href="#${name}"/></svg>`;
const key = 'en-mesure-v1';
let saved={pieces:[],markers:{}};
try {
  const stored=JSON.parse(localStorage.getItem(key));
  if (Array.isArray(stored?.pieces)) saved={...stored,markers:stored.markers ?? {}};
} catch { /* A missing or unreadable local library opens empty. */ }
const state = {layer:'phrases',selected:0,plain:false,review:false,reveal:false,phraseId:'p0',eventId:null,matchId:null,targetId:null,skeleton:false};
const demo = {id:'demo',type:'score',xml:demoXML,filename:'Petit prélude en do.musicxml'};
const examples = [
  {id:'jazz-study',type:'score',xml:jazzDemoXML,filename:'Étude jazz en do.musicxml',title:'Étude jazz en do'},
  {id:'jazz',type:'grid',title:'Deux couleurs du II–V–I',feel:'jazz',input:'Cm7 | F7 | Bbmaj7 | Ebmaj7\nAm7b5 | D7 | Gm | Gm\nBbmaj7 | Gm7 | Cm7 | F7'},
  {id:'blues',type:'grid',title:'Blues en do',feel:'blues',input:'C7 | C7 | C7 | C7\nF7 | F7 | C7 | C7\nG7 | F7 | C7 | G7'}
];
let piece,structure,phrases,events,matches,targets,hasMelody,engraved=false;
let noticeTimer,openSequence=0,pendingBackup,scanSession,pdfSource;
function notice(message) {
  clearTimeout(noticeTimer);
  $('status').textContent=message;
  noticeTimer=setTimeout(()=>$('status').textContent='',4950);
}
function save(data=saved) {
  try {localStorage.setItem(key,JSON.stringify(data));return true;} catch {notice('L’espace de stockage de ce navigateur est plein ou indisponible.');return false;}
}
function setMarkers(changes) {
  const markers={...saved.markers,[piece.id]:{...saved.markers[piece.id],...changes}};
  const next={...saved,markers};
  if (!save(next)) throw Error('Les modifications n’ont pas pu être enregistrées dans ce navigateur.');
  saved=next;
}
const names = {form:'Forme',phrases:'Phrases',motifs:'Motifs',harmony:'Harmonie',targets:'Notes cibles',rhythm:'Rythme'};
const kindName = {jazz:'Grille de jazz',blues:'Grille de blues'};
const spanLabel = (start,end) => start===end ? `Mesure ${piece.measures[start].number}` : `Mesures ${piece.measures[start].number} à ${piece.measures[end].number}`;
const m = () => piece.measures[state.selected];
const currentPhrase = () => phraseAt(phrases,state.selected,state.phraseId) ?? phrases[0];
const currentSection = () => structure.sections.find(s=>s.start<=state.selected && state.selected<=s.end);
const sectionTone = section => section.group<0 ? 'form-pickup' : 'form-'+section.group%3;
const phraseColors = () => saved.markers[piece.id]?.colors ?? {};
const formColors = () => saved.markers[piece.id]?.formColors ?? {};
const sectionColor = section => formColors()[section.start];
const matchSelection = () => matches.find(match=>match.id===state.matchId) ??
  matches.find(({type,left,right})=>type.startsWith('measure') && [left.start,right.start].includes(state.selected)) ??
  matches.find(({left,right})=>[left,right].some(span=>span && span.start<=state.selected && state.selected<=span.end)) ?? matches[0];
const targetSelection = () => targets.find(t=>t.note.id===state.targetId) ??
  targets.find(t=>t.measure>=state.selected) ?? targets.at(-1);
function refreshAnalysis() {
  structure=analyzeForm(piece);
  hasMelody=piece.measures.some(m=>m.melody.length);
  const savedMarkers=saved.markers[piece.id];
  applyTonality(piece,savedMarkers?.tonality);
  if (savedMarkers?.form) {
    try {structure=customForm(savedMarkers.form,piece.measures.length);} catch { /* A previous score can have a different bar count. */ }
  }
  const legacyNotes=Object.keys(savedMarkers?.notes ?? {}).length || Object.keys(savedMarkers?.colors ?? {}).length;
  phrases=(savedMarkers?.phrases ?? (piece.id==='demo' ? demoPhrases :
    legacyNotes ? legacyPassages(piece) : proposePhrases(piece))).map(p=>({...p}));
  events=analyzeHarmony(piece,phrases);
  matches=hasMelody ? definedMotifs(piece,analyzeMotifs(piece,phrases),savedMarkers?.motifs) : [];
  targets=hasMelody ? targetNotes(piece,phrases) : [];
}
function availableLayer(layer) {
  if (!Object.hasOwn(names,layer)) return false;
  if (['phrases','motifs','targets'].includes(layer)) return hasMelody;
  return layer!=='rhythm' || piece.kind==='score';
}
const builtIns=[{...demo,title:'Petit prélude en do'},...examples,...courseLibrary];
const records=()=>libraryRecords(builtIns,saved);
const setEmpty=empty=>{
  $('empty').hidden=!empty;
  document.querySelector('.work-head').hidden=empty;
  document.querySelector('.work-area').hidden=empty;
};
function parseRecord(record) {
  record=resolveCourseRecord(record);
  if (record.type==='pdf') return {title:record.title,measures:[]};
  return record.type==='grid'?parseGrid(record.input,record.title,record.feel):parseXML(record.xml,record.filename);
}
function titleDialog() {
  dialog('Modifier le titre',`<form class="dialog-form" id="title-form"><label>Titre complet<input name="title" required maxlength="500" value="${esc(piece.title)}"></label><p class="dialog-error" role="alert"></p><button class="button primary" type="submit">Enregistrer</button></form>`);
}
function chordRows(measure,rows) {
  const offset=pickupOffset(measure,state.selected),unit=measure.beatType/4;
  return rows.map(({time=0,symbol=''})=>`<div class="chord-edit-row"><label>Temps<input name="chordBeat" type="number" step="any" min="${1+offset*unit}" max="${1+(offset+measure.duration)*unit}" required value="${Math.round((1+(time+offset)*unit)*1000000)/1000000}"></label><label>Accord<input name="chordSymbol" required maxlength="80" autocomplete="off" placeholder="B♭7" value="${esc(symbol)}"></label><button class="button icon-button" type="button" data-remove-chord aria-label="Retirer cet accord">${icon('trash')}</button></div>`).join('');
}
function chordDialog(index=state.selected) {
  if(state.review) return;
  state.selected=index;
  render();
  const measure=m(),custom=saved.markers[piece.id]?.chords?.[index];
  const rows=custom ?? [...measure.chords.map(c=>({time:c.time,symbol:c.label})),...(measure.noChordTimes??[]).map(time=>({time,symbol:'N.C.'}))].sort((a,b)=>a.time-b.time);
  dialog(measure.chords.length?'Modifier les accords':'Ajouter un accord',`<form class="dialog-form" id="chord-form"><p><strong>Mesure ${esc(measure.number)}</strong> · ${measure.beats}/${measure.beatType}</p><p class="hint">Indique le temps de départ de chaque accord. Exemples : C, F7, B♭maj7, Dm7♭5, G7(♯5), C/E, N.C.</p><div class="chord-edit-list" id="chord-rows">${chordRows(measure,rows.length?rows:[{time:0,symbol:''}])}</div><button type="button" class="button outline" data-dialog="add-chord">Ajouter un accord</button><p class="hint">Retire toutes les lignes pour laisser la mesure sans chiffrage. Les notes et le rythme sont conservés.</p><p class="dialog-error" role="alert"></p><div class="dialog-actions"><button class="button outline" type="submit" name="original" ${custom===undefined?'disabled':''}>Chiffrage d’origine</button><button class="button primary" type="submit">Enregistrer</button></div></form>`);
}
function revisedBoundaries(phrases,previous,incoming) {
  return phrases.map(phrase=>{
    const revised={...phrase};
    for (const [field,index] of [['startNote',phrase.start],['endNote',phrase.end]]) {
      if (!revised[field]) continue;
      const note=previous.measures[index]?.notes.find(n=>n.id===revised[field] && n.name);
      const candidates=note && incoming.measures[index]?.notes.filter(n=>n.name && n.part===note.part &&
        n.staff===note.staff && n.tie===note.tie && Math.abs(n.start-note.start)<.015);
      const match=candidates?.length===1 ? candidates[0] : candidates?.find(n=>n.name.midi===note?.name.midi);
      if (match) revised[field]=match.id;
      else delete revised[field];
    }
    return revised;
  });
}
async function loadPiece(record,{preserveView=false}={}) {
  if (record) record=resolveCourseRecord(record);
  const previousView=preserveView?{...state}:null;
  const previousScroll=preserveView?$('score-scroll').scrollTop:0;
  const serial=++openSequence;
  if (record?.type==='pdf') {
    if (!piece) setEmpty(true);
    await openStoredPdf(record,{isCurrent:()=>serial===openSequence});
    return;
  }
  if (!record) {
    piece=null;
    setEmpty(true);
    return;
  }
  let incoming;
  if (record.sourcePdf && !record.preparedCourse && (record.preparedRevision ?? 0)<preparedScoreRevision) {
    try {
      const file=await originalPdf(record);
      if (serial!==openSequence) return;
      const xml=file && await preparedScore(file,new AbortController().signal);
      if (serial!==openSequence) return;
      if (xml && saved.pieces.some(item=>item.id===record.id)) {
        const updated={...record,xml,preparedRevision:preparedScoreRevision};
        incoming=parseRecord(updated);
        const marker=saved.markers[record.id];
        let markers=saved.markers;
        if (marker?.phrases || marker?.motifs) {
          const previous=parseRecord(record);
          const revised={...marker};
          if (marker.phrases) revised.phrases=revisedBoundaries(marker.phrases,previous,incoming);
          if (marker.motifs) revised.motifs=marker.motifs.map(motif=>({...motif,
            left:revisedBoundaries([motif.left],previous,incoming)[0],
            ...(motif.right?{right:revisedBoundaries([motif.right],previous,incoming)[0]}:{})}));
          markers={...saved.markers,[record.id]:revised};
        }
        const next={...saved,markers,pieces:saved.pieces.map(item=>item.id===record.id?updated:item)};
        if (save(next)) {
          saved=next;
          record=updated;
        } else incoming=undefined;
      }
    } catch { /* The saved transcription remains available if the update cannot be loaded. */ }
  }
  if (serial!==openSequence) return;
  incoming ??=parseRecord(record);
  const preferences=saved.markers[record.id];
  piece={...applyChordEdits(incoming,preferences?.chords),id:record.id};
  if(preferences?.title) piece.title=preferences.title;
  delete $('notebook-text').dataset.context;
  pdfSource=record.sourcePdf?record:undefined;
  $('pdf-source').hidden=!pdfSource;
  setEmpty(false);
  refreshAnalysis();
  Object.assign(state,{layer:hasMelody?'phrases':'harmony',selected:0,phraseId:phrases[0].id,eventId:null,matchId:null,targetId:null,plain:false,review:false,reveal:false,skeleton:false});
  if(previousView) Object.assign(state,previousView,{eventId:null,targetId:null,matchId:null});
  engraved=false;
  $('score').setAttribute('aria-busy','true');
  $('score').innerHTML=piece.kind==='score'?'<p class="loading">Préparation de la partition…</p>':'';
  $('score-scroll').scrollTop=0;
  $('score-scroll').scrollLeft=0;
  render();
  if (piece.kind==='score') {
    try {
      const target=document.createElement('div');
      target.id='score';
      target.setAttribute('aria-label','Partition');
      await renderScore(piece,target,{isCurrent:()=>serial===openSequence,onPage:async (page)=>{
        if (serial!==openSequence) return;
        if (page===1) $('score').replaceWith(target);
        if (document.fonts) {
          target.getBoundingClientRect();
          await document.fonts.ready;
        }
        if (serial!==openSequence) return;
        engraved=true;
        target.setAttribute('aria-busy','false');
        renderAnnotations(page>1);
      }});
      if (serial!==openSequence) return;
    } catch (error) {
      if (serial!==openSequence) return;
      $('score').innerHTML=`<p class="loading">${esc(error.message)} Les repères disponibles sont affichés par mesure.</p><div id="fallback-grid"></div>`;
    }
  }
  $('score').setAttribute('aria-busy','false');
  render();
  if(preserveView) $('score-scroll').scrollTop=previousScroll;
}
function render() {
  if (!piece) return;
  if (!availableLayer(state.layer)) state.layer='form';
  $('title').textContent=displayTitle(piece.title);
  $('title').title=piece.title;
  $('score-edit-tools').hidden=state.review;
  $('edit-chords').textContent=(m().chords.length?'Modifier les accords':'Ajouter un accord')+' · mesure '+m().number;
  $('edit-chords').classList.toggle('primary',!m().chords.length);
  $('edit-chords').classList.toggle('outline',!!m().chords.length);
  $('chord-edit-hint').textContent=m().chords.length
    ? piece.kind==='score'?'Touche un accord sur la portée pour le modifier.':'Sélectionne une mesure pour modifier ses accords.'
    :'Cette mesure n’a pas d’accord. Tu peux ajouter ton propre chiffrage.';
  $('kind').textContent=['demo','jazz-study'].includes(piece.id)?'Partition de démonstration':piece.kind==='grid'?kindName[piece.feel] || '':'Partition importée';
  $('kind').hidden=!$('kind').textContent;
  const first=piece.measures[0];
  const fields=[piece.author,genericGridLabel(piece.instrument ?? '')?'':piece.instrument,piece.kind==='score' ? first.beats+'/'+first.beatType : '',first.directions[0]].filter(Boolean);
  if (!fields.length) fields.push(piece.feel==='blues'?'Blues':'Accords');
  $('meta').innerHTML=fields.map(esc).join(' <span>·</span> ');
  $('tonality').textContent='Tonalité · '+piece.tonality.label+(piece.tonality.custom?' · personnalisée':piece.tonality.estimated?' · estimée':'');
  $('tonality').title=piece.tonality.source;
  const measureCount=piece.measures.length;
  $('measure-count').textContent=`${measureCount} mesure${measureCount>1?'s':''}`;
  const chorusSummary=structure.choruses ? structure.choruses+' chorus'+(structure.partial?' complets':'') : '';
  $('form-summary').innerHTML=esc(structure.label)+(chorusSummary || structure.proposed
    ? ` <small>${esc(chorusSummary || 'Proposée')}</small>` : '');
  const range = ({start,end})=>[...new Set([piece.measures[start].number,piece.measures[end].number])].join('–');
  $('form').innerHTML=structure.sections.map(s=>`<button type="button" class="tone-${sectionTone(s)}" data-section="${s.id}" style="flex:${s.end-s.start+1} 0 56px;${colorVariables(sectionColor(s))}" aria-current="${s===currentSection()}" title="${esc(spanLabel(s.start,s.end))}" ${state.review?'disabled':''}><strong>${esc(s.label)}</strong><span>${esc(range(s))}</span></button>`).join('');
  $('form-colors').hidden=state.review || state.layer!=='form';
  const showPhrases=state.review || state.layer==='phrases';
  $('phrase-area').hidden=!showPhrases;
  $('phrase-heading').textContent=hasMelody?'Phrases mélodiques':'Passages de révision';
  if (showPhrases) $('phrase-strip').innerHTML=phrases.map((p,i)=>`<button type="button" class="tone-${i%3}" data-phrase="${p.id}" style="flex:${p.end-p.start+1} 0 50px;${colorVariables(phraseColors()[p.id])}" aria-current="${p.id===state.phraseId}" title="${esc(p.title)}"><strong>${esc(hasMelody?'Phrase '+p.label:p.label)}</strong><span>${esc(range(p))}</span></button>`).join('');
  for (const button of $('layers').querySelectorAll('button')) {
    button.setAttribute('aria-pressed',String(button.dataset.layer===state.layer));
    const requiresMelody=['phrases','motifs','targets'].includes(button.dataset.layer);
    const unavailable=!availableLayer(button.dataset.layer);
    button.disabled=state.review || unavailable;
    if (unavailable) button.title=requiresMelody?'Disponible avec une partition qui contient des notes de mélodie':'Disponible avec une partition qui contient les rythmes';
    else button.removeAttribute('title');
  }
  $('plain').disabled=state.review;
  $('phrase-colors').disabled=state.review;
  $('plain').setAttribute('aria-pressed',String(state.plain));
  $('plain').setAttribute('aria-label',state.plain?'Afficher les annotations':'Masquer les annotations');
  $('plain').title=$('plain').getAttribute('aria-label');
  $('plain').innerHTML=icon(state.plain?'eye-off':'eye');
  $('review').innerHTML=icon(state.review?'close-icon':'eye')+`<span>${state.review?'Quitter la révision':'Réviser'}</span>`;
  if (engraved) renderAnnotations();
  if (piece.kind==='grid' || $('fallback-grid')) renderGrid($('fallback-grid')??$('score'));
  renderLegend();
  renderDetail();
  renderNotebook();
  fitSidebar();
}
function fitSidebar() {
  const sidebar=document.querySelector('.analysis-sidebar');
  if (matchMedia('(max-width: 640px)').matches) {sidebar.style.removeProperty('max-height');return;}
  const top=Math.max(16,sidebar.getBoundingClientRect().top);
  sidebar.style.maxHeight=Math.max(240,innerHeight-top-16)+'px';
}
window.addEventListener('scroll',()=>requestAnimationFrame(fitSidebar),{passive:true});
window.addEventListener('resize',()=>requestAnimationFrame(fitSidebar),{passive:true});
function renderNotebook() {
  const textarea=$('notebook-text');
  const context=piece.id+':'+state.layer;
  $('notebook-layer').textContent=names[state.layer];
  if (textarea.dataset.context===context) return;
  textarea.value=saved.markers[piece.id]?.notebooks?.[state.layer]??'';
  textarea.dataset.context=context;
  $('notebook-status').textContent=textarea.value?'Enregistré sur cet appareil':'';
}
function renderAnnotations(latestPageOnly=false) {
  const sections=structure.sections.map(s=>({...s,tone:sectionTone(s),style:colorVariables(sectionColor(s)),active:s===currentSection()}));
  annotateScore($('score'),piece,phrases,events,{...state,sections,colors:phraseColors(),match:matchSelection(),targets,target:targetSelection()},
    {measure:selectMeasure,section:selectSection,phrase:selectPhrase,event:selectEvent,target:selectTarget,chord:chordDialog},latestPageOnly);
}
function renderGrid(node) {
  const list=[];
  const p=currentPhrase();
  const activeSection=currentSection();
  for (let offset=0;offset<piece.measures.length;offset+=4) {
    const cells=piece.measures.slice(offset,offset+4).map((measure,j)=>{
      const i=offset+j;
      const hidden=state.review&&!state.reveal&&p.start<=i&&i<=p.end;
      const e=events.find(event=>event.id===state.eventId&&event.start<=i&&event.end>=i) ?? events.find(event=>event.start<=i&&event.end>=i);
      const section=phrases.findIndex(item=>item.start<=i&&item.end>=i);
      let tone='',style='';
      if (!state.plain && !state.review) {
        if (state.layer==='harmony' && e) tone='tone-'+e.tone;
        if (state.layer==='phrases') {
          tone='tone-'+(section%3);
          style=colorVariables(phraseColors()[phrases[section]?.id]);
        }
        if (state.layer==='form' && activeSection && i>=activeSection.start && i<=activeSection.end) {
          tone='tone-'+sectionTone(activeSection);
          style=colorVariables(sectionColor(activeSection));
        }
      }
      const text=measure.raw ?? (measure.chords.map(c=>c.label).join(' ') || '—');
      return `<button type="button" class="grid-measure ${tone} ${state.selected===i?'selected':''}" style="${style}" data-index="${i}" ${hidden?'disabled':''}><small>Mesure ${esc(measure.number)}</small><strong>${hidden?'Masquée':esc(text)}</strong></button>`;
    }).join('');
    list.push(`<div class="grid-row">${cells}</div>`);
  }
  node.innerHTML=`<div class="grid-view" aria-label="Grille d’accords">${list.join('')}</div>`;
}
function renderLegend() {
  let values=[];
  if (state.review) values=[state.reveal?'Rejoue le passage en vérifiant la partition.':'Retrouve le départ, puis joue le passage de mémoire.'];
  else if (state.plain) values=['Annotations masquées'];
  else if (state.layer==='form') values=['Crochets des grandes sections'];
  else if (state.layer==='phrases') values=[piece.kind==='grid'?'Sections de la grille':'Crochets de phrase','Sélectionne un passage pour afficher son repère.'];
  else if (state.layer==='motifs') values=[matches.length?'Repères bleus · passages comparés. Orange · ce qui varie.':'Motifs et phrases comparés à partir de la mélodie.'];
  else if (state.layer==='targets') values=[targets.length?'Cercles rouges · notes cibles proposées.':'Aucune note cible repérée.'];
  else if (state.layer==='rhythm') values=['◆ Attaques simultanées','Sélectionne une mesure pour voir ses subdivisions.'];
  const inferred=piece.kind==='score' && !state.review ? piece.measures.flatMap(m=>m.chords.filter(c=>c.inferred)) : [];
  const estimatedLabel=inferred.length ? `<span class="estimated-harmony">Chiffrage ajouté · ${inferred.every(c=>c.origin==='chorus')?'accords du premier chorus':'accords estimés'}</span>` : '';
  if (state.layer==='harmony' && !state.plain && !state.review) {
    const unique=[...new Map(events.map(e=>[e.name,e])).values()];
    $('legend').innerHTML=(unique.length?unique.map(e=>`<span class="legend-item tone-${e.tone}">${esc(e.chorus?e.tag+' · '+e.name:e.name)}</span>`).join(''):'<span>Sélectionne une mesure pour voir ses accords.</span>')+estimatedLabel;
    return;
  }
  $('legend').innerHTML=values.map(value=>`<span>${esc(value)}</span>`).join('')+estimatedLabel;
}
function panel({tag,tone=0,color,title,location,description='',facts=[],extra=''}) {
  return `<div class="detail-eyebrow">${state.review?'Mémorisation':names[state.layer]}</div>
  ${tag?`<span class="pill tone-${tone}" style="${colorVariables(color)}">${esc(tag)}</span>`:''}
  <h2>${esc(title)}</h2><p class="location">${esc(location)}</p>${description?`<p>${esc(description)}</p>`:''}
  ${facts.length?`<dl class="facts">${facts.map(([name,value])=>`<div><dt>${esc(name)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`:''}${extra}`;
}
function memoryBox(p,tip,allowEdit=true) {
  const content=saved.markers[piece.id]?.notes?.[p.id] ?? p.memory ?? tip;
  return `<div class="memory"><div class="memory-head"><span>Repère de mémoire</span>${allowEdit?`<button class="button icon-button" data-action="memory" aria-label="Modifier le repère" title="Modifier le repère">${icon('edit')}</button>`:''}</div><p>${esc(content)}</p></div>`;
}
function renderDetail() {
  const p=currentPhrase(), tone=phrases.indexOf(p)%3;
  const start=piece.measures[p.start],end=piece.measures[p.end];
  const first=phraseStartNote(piece,p), last=phraseEndNote(piece,p);
  const tip=piece.kind==='grid'?'Retrouve le premier accord et rejoue les fondamentales dans l’ordre.':'Entends intérieurement la première note, puis retrouve le mouvement jusqu’à l’arrivée.';
  let html;
  const color=phraseColors()[p.id];
  if (state.review) {
    const prev=phrases[phrases.indexOf(p)-1],next=phrases[phrases.indexOf(p)+1];
    html=panel({tag:piece.kind==='score'?'Phrase '+p.label:'Section '+p.label,tone,color,title:p.title,location:spanLabel(p.start,p.end),
      description:state.reveal?'Vérifie ton départ, ton placement et la fin du passage.':'Entends le départ intérieurement, puis rejoue ce passage de mémoire.',
      extra:memoryBox(p,tip,false)+`<div class="detail-actions"><button class="button primary small" data-action="reveal">${state.reveal?'Masquer':'Révéler le passage'}</button>${prev?`<button class="button outline small" data-review-phrase="${prev.id}">Précédent</button>`:''}${next?`<button class="button outline small" data-review-phrase="${next.id}">Suivant</button>`:''}</div>`});
  } else if (state.layer==='form') {
    const section=currentSection() ?? structure.sections[0];
    const formFacts=[];
    if (structure.source) formFacts.push(['Repérage',structure.source]);
    if (section.partial) formFacts.push(['Chorus','Dernier chorus incomplet']);
    html=panel({tag:section.label,tone:sectionTone(section),color:sectionColor(section),title:structure.label,
      location:spanLabel(section.start,section.end),facts:formFacts,
      extra:'<div class="detail-actions"><button type="button" class="button outline small" data-action="edit-form">Ajuster la forme</button></div>',
      description:structure.source ? '' : 'La partition donne trop peu d’indices concordants pour proposer une forme globale.'});
  } else if (state.layer==='phrases') {
    const cadence=events.find(e=>e.end===p.end && /cadence/i.test(e.name)) ?? events.find(e=>e.end===p.end && /^II–V–I/.test(e.name));
    const description=p.description ?? (p.tentative ? 'La mélodie donne peu d’indices pour poser une limite intermédiaire.' :
      p.similar ? `Le début rappelle le motif de ${p.similar}.${p.change!==undefined?` La suite change dans la mesure ${piece.measures[p.change].number}.`:''}` : '');
    const facts=[];
    if (first) {
      const pickup=pickupOffset(start,p.start);
      const position=beatLabel(start,first.start+pickup);
      facts.push(['Départ',`${noteName(first)} · ${position.startsWith('et')?position:'temps '+position}${pickup > .001?' · anacrouse':''}`]);
    }
    if (last) facts.push(['Arrivée',p.endNote ? `${noteName(last)} (${pitchCode(last)}) · ${notePosition(end,last,p.end)}` : noteName(last)+(cadence?' · '+cadence.name.toLowerCase():'')]);
    if (p.cues?.length) facts.push(['Indices de fin',p.cues.join(' · ')]);
    if (piece.kind==='grid' && start.chords.length) facts.push(['Départ',start.chords[0].label]);
    if (piece.kind==='grid' && end.chords.length) facts.push(['Dernier accord',end.chords.at(-1).label]);
    if (p.change===6 && p.id==='p1' && piece.id==='demo') facts.push(['Variante','Mesure 7 · la basse passe par sol']);
    if (start.repeat.length||end.repeat.length) facts.push(['Reprise',[...new Set([...start.repeat,...end.repeat])].join(' · ')]);
    const skeletonButton = piece.kind==='score' ? `<button class="button outline small" data-action="skeleton" aria-expanded="${state.skeleton}">${state.skeleton?'Masquer l’ossature':'Voir l’ossature'}</button>` : '';
    const skeleton = state.skeleton && piece.kind==='score' ? skeletonTable(p) : '';
    html=panel({tag:p.proposal?'Découpe proposée':(piece.kind==='grid'?'Section ':'Phrase ')+p.label,tone,color,title:p.title,location:spanLabel(p.start,p.end),description,facts,
      extra:memoryBox(p,tip)+`<div class="detail-actions"><button class="button outline small" data-action="edit-phrase">${icon('edit')}Ajuster les limites</button>${skeletonButton}</div>${skeleton}`});
  } else if (state.layer==='motifs') {
    html=motifsPanel();
  } else if (state.layer==='targets') {
    html=targetsPanel();
  } else if (state.layer==='harmony') {
    const e=events.find(item=>item.id===state.eventId)||events.find(item=>item.start<=state.selected&&item.end>=state.selected);
    const alternatives=events.filter(item=>item.id!==e?.id && item.start<=state.selected && item.end>=state.selected);
    const extra=(alternatives.length?`<div class="event-list">${alternatives.map(item=>`<button class="button outline small" data-event="${item.id}">${esc(item.name)}</button>`).join('')}</div>`:'')+
      `<div class="detail-actions"><button class="button outline small" data-action="edit-chords">${icon('edit')}${m().chords.length?'Modifier les accords':'Ajouter un accord'} · mesure ${esc(m().number)}</button></div>`;
    if (e) html=panel({tag:e.tag,tone:e.tone,title:e.name,location:spanLabel(e.start,e.end),description:e.description,
      facts:[...(e.chorus?[['Accord',e.sequence],['Forme',`${e.center} · chorus ${e.chorus} de ${e.chorusLength} mesures`]]:
        [['Accords',e.sequence],[e.name==='Anatole'?'Dominante':'Arrivée',e.arrival],...(e.center?[['Centre tonal',e.center]]:[])]),
        ...(e.inferred?[['Source',e.origin==='chorus'?'Chiffrage complété d’après le premier chorus':'Accords estimés à partir des notes']]:[])],extra});
    else {
      const facts=m().chords.map(c=>['Temps '+beatLabel(m(),c.time),c.label+(c.inferred?' · estimé':'')]);
      if (m().key) facts.unshift(['Tonalité',m().key.label]);
      if (m().repeat.length) facts.push(['Reprise',m().repeat.join(' · ')]);
      html=panel({title:'Accords de la mesure',location:spanLabel(state.selected,state.selected),description:m().chords.length?'Explore les mesures colorées pour suivre les enchaînements.':'Aucun accord n’est indiqué pour cette mesure. Ajoute le chiffrage de ton choix.',facts,extra});
    }
  } else if (state.layer==='rhythm') {
    const measure=m(),offset=pickupOffset(measure,state.selected),r=rhythmData(measure,offset);
    const rail=(label,notes)=>`<div><strong>${label}</strong></div><div>${r.cells.map(cell=>`<span class="${notes.some(n=>Math.abs(n.start-cell.time)<.008)?'hit':''}">${esc(cell.label)}</span>`).join('')}</div>`;
    const facts=[['Mesure',measure.beats+'/'+measure.beatType]];
    if (r.sync.length) facts.push(['Syncopes',r.sync.map(t=>beatLabel(measure,t+offset)).join(', ')]);
    if (r.simultaneous.length) facts.push(['Ensemble',r.simultaneous.map(t=>beatLabel(measure,t+offset)).join(', ')]);
    const extra=`<div class="rhythm-rail">${rail(r.left.length?'Portée supérieure':'Attaques',r.right)}${r.left.length?rail('Portée inférieure',r.left):''}</div>`;
    html=panel({tag:'Subdivision',title:'Les temps sous la portée',location:spanLabel(state.selected,state.selected),description:'Les cases colorées signalent les attaques. Compte aussi les subdivisions silencieuses.',facts,extra});
  }
  $('detail').innerHTML=html ?? '';
}
function motifsPanel() {
  const match=matchSelection();
  const add='<button type="button" class="button primary small" data-action="add-motif">Ajouter un motif</button>';
  if (!match) return panel({title:'Motifs et phrases',location:'',description:'Aucune reprise assez proche n’a été repérée dans cette mélodie.',extra:'<div class="detail-actions">'+add+'</div>'});
  const short = span => spanLabel(span.start,span.end);
  const position=matches.indexOf(match);
  const options=matches.map((item,i)=>`<option value="${i}" ${item.id===match.id?'selected':''}>${esc(item.title+' · '+piece.measures[item.left.start].number+(item.right?' et '+piece.measures[item.right.start].number:''))}</option>`).join('');
  const diffs=match.differences.map(d=>{
    const notes=d.reasons.join(' et ')+(d.example?' · '+d.example:'');
    const changes=[notes,d.harmony?'Accords '+d.harmony:'',d.bass?'Basse '+d.bass:''].filter(Boolean).join(' · ');
    const number=piece.measures[d.right].number;
    return `<li><button type="button" class="button outline small" data-jump="${d.right}">Mesure ${esc(number)}</button><span>${esc(changes)}</span></li>`;
  }).join('');
  const reference=match.delta ? ` · transposition de ${match.delta>0?'+':''}${match.delta} demi-ton${Math.abs(match.delta)>1?'s':''}` : '';
  return panel({tag:match.custom?motifClasses[match.classification]:match.title,tone:'repeat',title:match.custom?match.title:'Comparer les passages',location:short(match.left)+(match.right?' et '+short(match.right):''),
    description:match.custom?'Motif défini par toi.':match.type.startsWith('measure') ? `${match.common} notes identiques, aux mêmes temps et de même durée.` : `${match.common} notes communes au départ${reference}.`,
    extra:`<label class="analysis-choice">Correspondance ${position+1}/${matches.length}<select id="match-choice">${options}</select></label>
    <div class="detail-actions"><button class="button outline small" data-jump="${match.left.start}">${esc(short(match.left))}</button>${match.right?`<button class="button outline small" data-jump="${match.right.start}">${esc(short(match.right))}</button>`:''}</div>
    <div class="detail-actions">${add}<button type="button" class="button outline small" data-action="edit-motif">Modifier et commenter</button>${match.custom?'<button type="button" class="button outline small" data-action="remove-motif">Retirer ce motif</button>':''}</div>
    ${match.comment?`<p class="motif-comment">${esc(match.comment)}</p>`:''}
    ${diffs?`<ul class="motif-changes">${diffs}</ul>`:match.custom||match.type==='measure'?'':'<p class="analysis-summary">Même contour et même rythme dans les deux passages.</p>'}`});
}
function targetsPanel() {
  const target=targetSelection();
  if (!target) return panel({title:'Notes cibles',location:'',description:'Aucune note ne correspond aux temps et aux accords retenus.'});
  const {note,measure}=target;
  const i=targets.indexOf(target);
  const facts=[['Position',notePosition(piece.measures[measure],note,measure)]];
  if (target.chord) facts.push(['Accord',target.chord+(target.inferred?' · estimé':'')]);
  if (target.reason) facts.push(['Indice',target.reason]);
  return panel({tag:target.role,tone:'target',title:`${noteName(note)} (${pitchCode(note)})`,location:spanLabel(measure,measure),
    description:target.chord && target.role!=='Arrivée mélodique' ? `${target.role} de ${target.chord} dans la mélodie.` : 'Arrivée mélodique choisie dans la phrase.',
    facts,extra:`<div class="detail-actions target-navigation">${i>0?`<button class="button outline small" data-target-index="${i-1}">Précédente</button>`:''}<span>${i+1}/${targets.length}</span>${i+1<targets.length?`<button class="button outline small" data-target-index="${i+1}">Suivante</button>`:''}</div>`});
}
function skeletonTable(phrase) {
  const rows=piece.measures.slice(phrase.start,phrase.end+1).map((measure,rowsOffset)=>{
    const candidates=measure.notes.filter(note=>note.name && (note.staff>1 || note.part>0));
    const onsets=[...new Set(candidates.map(note=>note.start))].sort((a,b)=>a-b);
    const bass=onsets.map(time=>candidates.filter(note=>note.start===time).reduce((a,b)=>a.name.midi<=b.name.midi?a:b));
    const i=phrase.start+rowsOffset;
    const min=i===phrase.start ? phraseStartNote(piece,phrase)?.start ?? 0 : 0;
    const max=i===phrase.end && phrase.endNote ? phraseEndNote(piece,phrase).start : Infinity;
    const melody=measure.melody.filter(note=>!note.tie && note.start>=min-.0001 && note.start<=max+.0001).map(noteName);
    return `<tr><th scope="row">${esc(measure.number)}</th><td>${esc(melody.join(' · ') || '—')}</td><td>${esc(bass.map(noteName).join(' · ') || '—')}</td></tr>`;
  });
  return `<table class="skeleton"><thead><tr><th scope="col">Mes.</th><th scope="col">Mélodie</th><th scope="col">Basse</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}
function showMeasure(i) {
  const target=$('score').querySelector(`[data-index="${i}"]`);
  if (!target) return;
  const scroller=$('score-scroll');
  const box=target.getBoundingClientRect();
  const viewport=scroller.getBoundingClientRect();
  if (box.top<viewport.top+2 || box.bottom>viewport.bottom-2) scroller.scrollTop+=box.top-viewport.top-34;
  if (box.left<viewport.left || box.right>viewport.right) scroller.scrollLeft+=box.left-viewport.left-14;
  if (matchMedia('(max-width: 860px)').matches && box.top>innerHeight-60 && scroller.scrollHeight<=scroller.clientHeight+1) target.scrollIntoView({block:'nearest',inline:'nearest'});
}
function selectMeasure(i,preferred=state.phraseId) {
  state.selected=i;
  state.phraseId=phraseAt(phrases,i,preferred)?.id;
  state.eventId=null;
  state.targetId=null;
  render();
}
function selectPhrase(id) {
  const p=phrases.find(p=>p.id===id);
  if (!p) return;
  state.reveal=false;
  selectMeasure(p.start,p.id);
  showMeasure(p.start);
}
function selectSection(id) {
  const section=structure.sections.find(s=>s.id===id);
  if (!section || state.review) return;
  state.layer='form';
  state.plain=false;
  selectMeasure(section.start);
  showMeasure(section.start);
}
function selectEvent(id) {
  const e=events.find(e=>e.id===id);
  if (!e) return;
  state.selected=e.end;
  state.phraseId=phraseAt(phrases,e.end)?.id;
  state.eventId=id;
  render();
  showMeasure(e.start);
}
function selectTarget(index) {
  const t=targets[index];
  if (!t) return;
  state.selected=t.measure;
  state.phraseId=phraseAt(phrases,t.measure,state.phraseId)?.id;
  state.targetId=t.note.id;
  render();
  showMeasure(t.measure);
}
function colorsDialog(scope,id) {
  const isForm=scope==='form';
  const items=isForm?structure.sections:phrases;
  const item=items.find(entry=>entry.id===id) ?? (isForm?currentSection():currentPhrase()) ?? items[0];
  const tone=isForm?sectionTone(item):items.indexOf(item)%3;
  const stored=isForm?sectionColor(item):phraseColors()[item.id];
  const original=isForm?(item.group<0?defaultPickupColor:defaultFormColors[item.group%3]):defaultPhraseColors[tone];
  const base=validColor(stored)?stored:original;
  const choices=items.map(entry=>`<option value="${entry.id}" ${entry===item?'selected':''}>${esc(entry.label+' · '+spanLabel(entry.start,entry.end))}</option>`).join('');
  dialog(isForm?'Couleurs de la forme':'Couleurs des phrases',`<form class="dialog-form" id="annotation-color-form">
    <input type="hidden" name="scope" value="${scope}">
    <label>${isForm?'Section':'Phrase'}<select name="item">${choices}</select></label>
    <div class="color-preview-row"><label>Couleur<input type="color" name="color" value="${base}"></label>
    <span class="pill tone-${tone}" id="annotation-color-preview" style="${colorVariables(stored)}">${esc(item.label)} · Aperçu</span></div>
    <div class="dialog-actions"><button class="button outline" type="submit" name="reset" ${validColor(stored)?'':'disabled'}>Couleur d’origine</button><button class="button primary" type="submit">Enregistrer</button></div>
  </form>`);
}
function dialog(title,html,wide=false) {
  $('dialog').classList.toggle('scan-dialog',wide);
  $('dialog-title').textContent=title;
  $('dialog-body').innerHTML=html;
  if (!$('dialog').open) $('dialog').showModal();
}
function importDialog() {
  dialog('Importer un morceau',`<div class="import-options"><button class="button primary" data-dialog="choose-file">${icon('upload')}Choisir un fichier MusicXML</button><button class="button outline" data-dialog="choose-scan">${icon('upload')}Importer un PDF ou une photo</button><button class="button outline" data-dialog="paste">Coller une grille d’accords</button><button class="button outline" data-dialog="choose-backup">${icon('upload')}Restaurer une sauvegarde JSON</button><p class="hint">Les formats .musicxml, .xml et .mxl sont acceptés.</p></div>`);
}
function endScan() {
  const active=scanSession;
  if (!active) return;
  scanSession=undefined;
  active.controller.abort();
  for (const page of active.result?.pages ?? []) URL.revokeObjectURL(page.url);
  $('scan-score')?.replaceChildren();
  $('pdf-page-view')?.replaceChildren();
}
async function showPdfPage(active,index) {
  if (active.drawing || index<1 || index>active.doc.numPages) return;
  active.drawing=true;
  const view=$('pdf-page-view');
  const before=$('pdf-previous'), after=$('pdf-next'), label=$('pdf-page-count');
  before.disabled=after.disabled=true;
  view.setAttribute('aria-busy','true');
  try {
    const canvas=await renderPdfPage(active.doc,index,active.controller.signal);
    if (scanSession!==active) return;
    view.replaceChildren(canvas);
    view.scrollTop=0;
    active.index=index;
    label.textContent=`Page ${index} sur ${active.doc.numPages}`;
  } catch(error) {
    if (scanSession===active) $('pdf-import-status').textContent='Impossible d’afficher cette page.';
  } finally {
    if (scanSession===active) {
      before.disabled=active.index<=1;
      after.disabled=active.index>=active.doc.numPages;
      view.setAttribute('aria-busy','false');
    }
    active.drawing=false;
  }
}
async function previewPdf(file,{record,message=''}={}) {
  endScan();
  const active={controller:new AbortController(),file,record,index:1};
  const {signal}=active.controller;
  scanSession=active;
  dialog('Ouvrir le PDF','<p class="loading" role="status">Ouverture du document…</p>');
  try {
    if (!file.size) throw Error('Le PDF sélectionné est vide.');
    const lookup=record?.type==='score'?Promise.resolve(null):preparedScore(file,signal).catch(()=>null);
    const {doc}=await openPdf(file,signal);
    if (scanSession!==active) return;
    active.doc=doc;
    const xml=await lookup;
    if (scanSession!==active) return;
    const filename=file.name.replace(/\.pdf$/i,'')+'.musicxml';
    let parsed;
    if (xml) {
      try {parsed=parseXML(xml,filename);} catch {}
    }
    if (parsed) active.prepared={type:'score',xml:parsed.xml,title:parsed.title,filename,preparedRevision:preparedScoreRevision};
    const title=record?.title??parsed?.title??pdfTitle(file);
    const readOnly=record?.type==='score';
    const summary=parsed?`Transcription préparée · ${parsed.measures.length} mesures`:'Le PDF d’origine est prêt à être enregistré.';
    dialog(title,`<form id="pdf-confirm" class="dialog-form">
      <p class="hint" id="pdf-import-status" role="status">${esc(message || (readOnly || record ? '' : summary))}</p>
      <div class="scan-pane-head pdf-navigation">
        <button type="button" class="button outline" id="pdf-previous" data-dialog="pdf-previous" disabled>Page précédente</button>
        <span id="pdf-page-count" aria-live="polite">Page 1 sur ${doc.numPages}</span>
        <button type="button" class="button outline" id="pdf-next" data-dialog="pdf-next" disabled>Page suivante</button>
      </div>
      <div class="scan-scroll pdf-page-view" id="pdf-page-view"><p class="loading">Préparation de la page…</p></div>
      ${readOnly?'':`<div class="dialog-actions">
        ${parsed?'':`<button type="button" class="button outline" data-dialog="pdf-recognize">Lire les notes</button>`}
        ${parsed || !record?`<button type="submit" class="button primary">${parsed?'Ajouter et analyser':'Ajouter le PDF'}</button>`:''}
      </div>`}
    </form>`,true);
    await showPdfPage(active,1);
  } catch(error) {
    if (scanSession!==active) return;
    endScan();
    dialog('Ouvrir le PDF',`<div class="import-options"><p class="dialog-error" role="alert">${esc(error.message)}</p>
      <button type="button" class="button outline" data-dialog="choose-scan">Choisir un fichier</button></div>`);
  }
}
async function openStoredPdf(record,{isCurrent=()=>true}={}) {
  const original=await originalPdf(record);
  if (!isCurrent()) return;
  if (!original) throw Error('Le PDF original est indisponible sur cet appareil.');
  await previewPdf(new File([original],record.pdfName,{type:'application/pdf'}),{record});
}
function pdfRecord(active,transcription) {
  return {...(transcription ?? {type:'pdf',title:pdfTitle(active.file),pages:active.doc.numPages}),
    id:active.record?.id??crypto.randomUUID(),sourcePdf:true,pdfName:active.file.name};
}
async function savePdfRecord(record,file) {
  const existing=saved.pieces.find(item=>item.id===record.id);
  if (file && !existing?.sourcePdf) await storePdf(record.id,file);
  const pieces=existing
    ? saved.pieces.map(item=>item.id===record.id?record:item)
    : [record,...saved.pieces];
  const next={...saved,pieces};
  if (!save(next)) {
    if (file && !existing?.sourcePdf) await removePdf(record.id).catch(()=>{});
    return false;
  }
  saved=next;
  return true;
}
async function recognizePdf(active) {
  if (!active?.file || active.saving) return;
  active.saving=true;
  try {
    const record=active.record ?? pdfRecord(active);
    if (!active.record && !await savePdfRecord(record,active.file)) return;
    if (scanSession!==active) return;
    scanFiles([active.file],{pdfFile:active.file,pdfRecord:record});
  } catch(error) {
    if (scanSession===active) $('pdf-import-status').textContent=error.message;
  } finally {active.saving=false;}
}
async function scanFiles(files,{pdfFile,pdfRecord}={}) {
  endScan();
  const active={controller:new AbortController(),pdfFile,pdfRecord};
  scanSession=active;
  dialog('Reconnaissance de la partition',`<div class="scan-status">
    <p id="scan-progress-text" role="status">Préparation du document…</p>
    <progress id="scan-progress" aria-label="Progression de la reconnaissance"></progress>
    <p class="hint">La première lecture des notes télécharge le moteur de reconnaissance. Le document est traité sur cet appareil.</p>
    <div class="dialog-actions"><button type="button" class="button outline" data-dialog="cancel-scan" autofocus>Annuler</button></div>
  </div>`);
  const progress=(message,done,total)=>{
    if (scanSession!==active) return;
    $('scan-progress-text').textContent=message;
    const bar=$('scan-progress');
    if (total>0) {bar.max=total;bar.value=Math.min(done,total);}
    else bar.removeAttribute('value');
  };
  try {
    const {scanScore}=await import('./recognition/importer.js');
    const result=await scanScore(files,{progress,signal:active.controller.signal});
    if (scanSession!==active) {
      for (const page of result.pages) URL.revokeObjectURL(page.url);
      return;
    }
    active.result=result;
    const filename=files[0].name.replace(/\.[^.]+$/,'')+'.musicxml';
    const parsed=parseXML(result.xml,filename);
    active.record={id:pdfRecord?.id??crypto.randomUUID(),type:'score',xml:parsed.xml,filename,title:parsed.title,
      ...(pdfFile?{sourcePdf:true,pdfName:pdfFile.name}:{})};
    const options=result.pages.map((_,i)=>`<option value="${i}">Page ${i+1}</option>`).join('');
    const skipped=result.skipped.length?`<p class="scan-warning">Pages sans portée reconnue · ${result.skipped.join(', ')}.</p>`:'';
    const chordCount=parsed.measures.reduce((count,m)=>count+m.chords.filter(chord=>!chord.inferred).length,0);
    const warning=(result.warnings??[]).map(message=>`<p class="scan-warning" role="status">${esc(message)}</p>`).join('');
    dialog('Vérifier la partition reconnue',`<form id="scan-confirm" class="dialog-form">
      <p class="hint">${esc(parsed.title)} · ${parsed.measures.length} mesures. Compare les notes, les rythmes et les accords avec l’original.</p>
      <p class="hint">${chordCount} symbole${chordCount===1?'':'s'} d’accords lu${chordCount===1?'':'s'}.</p>
      ${skipped}
      ${warning}
      <div class="scan-panes">
        <section aria-label="Document original"><div class="scan-pane-head"><strong>Original</strong>
          ${result.pages.length>1?`<select id="scan-page" aria-label="Page de l’original">${options}</select>`:''}</div>
          <div class="scan-scroll"><img id="scan-original" alt="Page originale" src="${esc(result.pages[0].url)}"></div></section>
        <section aria-label="Partition reconnue"><div class="scan-pane-head"><strong>Partition reconnue</strong></div>
          <div class="scan-scroll" id="scan-score"><p class="loading">Préparation de l’aperçu…</p></div></section>
      </div>
      <div class="dialog-actions"><button type="button" class="button outline" data-dialog="cancel-scan">Annuler</button>
        <button type="submit" class="button primary" id="scan-add" disabled>Ajouter et analyser</button></div>
    </form>`,true);
    await renderScore(parsed,$('scan-score'),{isCurrent:()=>scanSession===active,onPage:()=>{
      if (scanSession===active) $('scan-add').disabled=false;
    }});
  } catch(error) {
    if (scanSession!==active) return;
    if (pdfFile) {
      await previewPdf(pdfFile,{record:pdfRecord,
        message:'La lecture des notes s’est arrêtée. Le PDF reste disponible.'});
      return;
    }
    endScan();
    dialog('Importer un PDF ou une photo',`<div class="import-options"><p class="dialog-error" role="alert">${esc(error.message)}</p>
      ${error.stage ? `<p class="hint">Étape · ${esc(error.stage)}</p>` : ''}
      <button type="button" class="button primary" data-dialog="choose-scan">Choisir un autre document</button>
      <button type="button" class="button outline" data-dialog="cancel-scan">Revenir à l’import</button>
    </div>`);
  }
}
function gridDialog() {
  dialog('Coller une grille',`<form class="dialog-form" id="grid-form"><label>Titre<input name="title" placeholder="Nom du morceau" maxlength="160"></label>
  <label>Répertoire<select name="feel"><option value="jazz">Jazz</option><option value="blues">Blues</option><option value="other">Autre</option></select></label>
  <label>Accords<textarea name="chords" required maxlength="25000" placeholder="Cm7 | F7 | B♭maj7 | E♭maj7"></textarea></label>
  <p class="hint">Sépare les mesures avec une barre verticale. Plusieurs accords dans une mesure se séparent par un espace.</p><p class="dialog-error" role="alert"></p>
  <button class="button primary" type="submit">Analyser la grille</button></form>`);
}
function recordTitle(entry) {return displayTitle(saved.markers[entry.id]?.title || completeScoreTitle(entry.title,'',entry.filename));}
function libraryDialog() {
  const entries=records();
  const row=entry=>{
    const title=recordTitle(entry);
    return `<div class="piece-row"><button class="button outline piece-open" data-piece="${esc(entry.id)}">${icon(entry.type==='grid'?'harmony':'phrase')}<span>${esc(title)}${entry.type==='pdf'?' · PDF':''}${entry.id===piece?.id?' · ouvert':''}</span></button><button type="button" class="button icon-button delete-piece" data-delete="${esc(entry.id)}" aria-label="Supprimer ${esc(title)}" title="Supprimer">${icon('trash')}</button></div>`;
  };
  const exampleIds=new Set([demo,...examples].map(entry=>entry.id));
  const groups=[
    ['Mes partitions',entries.filter(entry=>!courseGroup(entry.id) && !exampleIds.has(entry.id))],
    ['Les Bases de l’improvisation · Standards',entries.filter(entry=>courseGroup(entry.id)==='standards')],
    ['Les Bases de l’improvisation · Tétrades',entries.filter(entry=>courseGroup(entry.id)==='tetrades')],
    ['Les Bases de l’improvisation · Autres chapitres',entries.filter(entry=>courseGroup(entry.id)==='chapters')],
    ['Les Bases de l’improvisation · Exercices complémentaires',entries.filter(entry=>courseGroup(entry.id)==='extras')],
    ['Exemples',entries.filter(entry=>exampleIds.has(entry.id))]
  ];
  const list=groups.filter(([,items])=>items.length).map(([title,items])=>`<section class="library-group"><h3>${esc(title)} <span>(${items.length})</span></h3><div class="piece-list">${items.map(row).join('')}</div></section>`).join('');
  dialog('Mes morceaux',`${list || '<p class="hint">Aucun morceau enregistré.</p>'}
    <section class="library-backup" aria-label="Sauvegarde">
      <button class="button outline" type="button" data-dialog="export-backup">${icon('download')}Sauvegarder en JSON</button>
      <button class="button outline" type="button" data-dialog="choose-backup">${icon('upload')}Restaurer un JSON</button>
    </section>`);
}
async function downloadBackup() {
  const data={...saved,pieces:saved.pieces.map(resolveCourseRecord)};
  const pdfs=await Promise.all(data.pieces.filter(record=>record.sourcePdf).map(async record=>{
    const file=await originalPdf(record);
    if (!file) throw Error(`Le PDF original de « ${recordTitle(record)} » est introuvable.`);
    const bytes=new Uint8Array(await file.arrayBuffer());
    if (typeof bytes.toBase64==='function') return {id:record.id,base64:bytes.toBase64()};
    let binary='';
    for (let offset=0;offset<bytes.length;offset+=8192) {
      binary+=String.fromCharCode(...bytes.subarray(offset,offset+8192));
    }
    return {id:record.id,base64:btoa(binary)};
  }));
  const now=new Date();
  const date=[now.getFullYear(),now.getMonth()+1,now.getDate()].map(part=>String(part).padStart(2,'0')).join('-');
  const blob=new Blob([makeBackup(data,pdfs)],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;
  a.download=`analyse-musicale_${date}.json`;
  a.hidden=true;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function confirmBackup(file, backup) {
  pendingBackup=backup;
  const count=backup.pieces.length;
  dialog('Restaurer la sauvegarde',`<form class="dialog-form" id="backup-form">
    <p class="hint">${esc(file.name)} · ${count} morceau${count===1?'':'x'} importé${count===1?'':'s'}.</p>
    <p class="hint">Les morceaux et réglages présents dans le fichier reprendront l’état de la sauvegarde. Les autres morceaux seront conservés.</p>
    <div class="dialog-actions"><button type="button" class="button outline" data-dialog="library" autofocus>Annuler</button><button class="button primary" type="submit">Restaurer</button></div>
  </form>`);
}
function deleteDialog(id) {
  const entry=records().find(item=>item.id===id);
  if (!entry) return;
  dialog('Supprimer ce morceau ?',`<form class="dialog-form" id="delete-form"><input type="hidden" name="pieceId" value="${esc(id)}"><p class="hint">« ${esc(recordTitle(entry))} » et ses repères seront retirés de ce navigateur.</p><div class="dialog-actions"><button type="button" class="button outline" data-dialog="library" autofocus>Annuler</button><button class="button danger" type="submit">Supprimer</button></div></form>`);
}
function formDialog(rows=structure.sections,label=saved.markers[piece.id]?.form?.label ?? '') {
  const lastMeasure=piece.measures.length-1;
  const list=rows.map((row,index)=>`<div class="form-edit-row">
    <label>Section ${index+1}<input name="sectionLabel" required maxlength="40" value="${esc(row.label)}"></label>
    <label>Dernière mesure<select name="sectionEnd" aria-label="Dernière mesure de la section ${index+1}" ${index===rows.length-1?'disabled':''}>${options(0,lastMeasure,row.end)}</select></label>
    <button type="button" class="button icon-button" data-remove-section="${index}" aria-label="Retirer la section ${index+1}" ${rows.length===1?'disabled':''}>${icon('close-icon')}</button>
  </div>`).join('');
  dialog('Ajuster la forme',`<form class="dialog-form" id="form-editor">
    <label>Nom de la forme<input name="formLabel" maxlength="120" value="${esc(label)}" placeholder="Par exemple AA′BA"></label>
    <div class="form-edit-list">${list}</div>
    <p class="dialog-error" role="alert"></p>
    <button type="button" class="button outline small" data-dialog="add-section" ${rows.length>lastMeasure?'disabled':''}>Ajouter une section</button>
    <div class="dialog-actions">
      ${saved.markers[piece.id]?.form?'<button class="button outline" type="submit" name="automatic" formnovalidate>Analyse automatique</button>':''}
      <button class="button primary" type="submit">Enregistrer</button>
    </div>
  </form>`);
}
function formRows(form) {
  let start=0;
  return [...form.querySelectorAll('.form-edit-row')].map(row=>{
    const end=Number(row.querySelector('[name="sectionEnd"]').value);
    const section={label:row.querySelector('[name="sectionLabel"]').value,start,end};
    start=end+1;
    return section;
  });
}
function changeFormRows(button) {
  const form=$('form-editor');
  const rows=formRows(form),label=form.elements.formLabel.value;
  if (rows.some(s=>s.end<s.start)) {
    form.querySelector('.dialog-error').textContent='Choisis des fins de section dans l’ordre des mesures.';
    return;
  }
  if (button.dataset.removeSection!==undefined) {
    const index=Number(button.dataset.removeSection);
    if (rows.length<2) return;
    if (index===rows.length-1) rows[index-1].end=rows[index].end;
    rows.splice(index,1);
  } else {
    let longest=0;
    for (let i=1;i<rows.length;i++) if (rows[i].end-rows[i].start>rows[longest].end-rows[longest].start) longest=i;
    const section=rows[longest];
    if (section.start===section.end) return;
    const end=section.end;
    section.end=Math.floor((section.start+end)/2);
    rows.splice(longest+1,0,{label:'',end});
  }
  formDialog(rows,label);
  $('form-editor').querySelector('[name="sectionLabel"][value=""]')?.focus();
}
function memoryDialog() {
  const p=currentPhrase();
  dialog('Modifier le repère',`<form class="dialog-form" id="memory-form"><label>Repère pour ${esc(p.label)}<textarea name="memory" maxlength="400" placeholder="Le départ, le changement ou le geste à retrouver">${esc(saved.markers[piece.id]?.notes?.[p.id] ?? p.memory ?? '')}</textarea></label><button class="button primary">Enregistrer</button></form>`);
}
function tonalityDialog() {
  const tone=piece.tonality;
  const root=tone.root??0,mode=tone.mode??'major';
  const roots=Array.from({length:12},(_,i)=>`<option value="${i}" ${i===root?'selected':''}>${esc(tonalityLabel(i,'major').replace(/ majeur$/,''))}</option>`).join('');
  dialog('Tonalité du morceau',`<form class="dialog-form" id="tonality-form">
    <p>${esc(tone.label)}</p><p class="hint">${esc(tone.source)}</p>
    ${tone.root===null && tone.alternatives?.length?`<p class="hint">Hypothèses · ${esc(tone.alternatives.join(' ou '))}</p>`:''}
    <div class="boundary-group"><label>Tonique<select name="root">${roots}</select></label>
    <label>Mode<select name="mode">${Object.entries(tonalModes).map(([key,label])=>`<option value="${key}" ${key===mode?'selected':''}>${esc(label)}</option>`).join('')}</select></label></div>
    <p class="dialog-error" role="alert"></p><div class="dialog-actions"><button class="button outline" type="submit" name="automatic">Analyse automatique</button><button class="button primary" type="submit">Choisir cette tonalité</button></div>
  </form>`);
}
function motifNoteOptions(index,id,end=false) {
  const measure=piece.measures[index];
  return `<option value="">${end?'Dernière attaque de la mesure':'Première attaque de la mesure'}</option>`+
    measure.melody.filter(n=>!n.tie).map(n=>`<option value="${n.id}" ${id===n.id?'selected':''}>${esc(noteName(n)+' ('+pitchCode(n)+') · '+notePosition(measure,n,index))}</option>`).join('');
}
function motifDialog(match) {
  const selected=match?.left??{start:state.selected,end:state.selected};
  const compared=match?.right??{start:state.selected,end:state.selected};
  const defaultClass=match?.delta?'transposed':match?.differences.length?'melodic':'identical';
  const classification=match?.classification??defaultClass;
  const span=(prefix,label,value)=>`<fieldset class="motif-span"><legend>${label}</legend>
    <div class="boundary-group"><label>Première mesure<select name="${prefix}Start">${options(0,piece.measures.length-1,value.start)}</select></label>
    <label>Note de départ<select name="${prefix}StartNote">${motifNoteOptions(value.start,value.startNote)}</select></label></div>
    <div class="boundary-group"><label>Dernière mesure<select name="${prefix}End">${options(0,piece.measures.length-1,value.end)}</select></label>
    <label>Note d’arrivée<select name="${prefix}EndNote">${motifNoteOptions(value.end,value.endNote,true)}</select></label></div></fieldset>`;
  dialog(match?'Modifier le motif':'Ajouter un motif',`<form class="dialog-form" id="motif-form">
    <input type="hidden" name="motifId" value="${esc(match?.custom?match.id:'motif-'+crypto.randomUUID())}">
    <input type="hidden" name="replaces" value="${esc(match?.custom?match.replaces??'':match?.id??'')}">
    <label>Nom du motif<input name="title" maxlength="100" required value="${esc(match?.title??'Mon motif')}"></label>
    <label>Type de motif ou de variation<select name="classification">${Object.entries(motifClasses).map(([key,label])=>`<option value="${key}" ${key===classification?'selected':''}>${esc(label)}</option>`).join('')}</select></label>
    ${span('left','Motif de référence',selected)}
    <label class="checkbox-label"><input type="checkbox" name="compare" ${match?.right?'checked':''}>Comparer avec un autre passage</label>
    <div id="motif-compared" ${match?.right?'':'hidden'}>${span('right','Passage comparé',compared)}</div>
    <label>Commentaire<textarea name="comment" maxlength="4000" placeholder="Ce que tu retrouves, ce qui varie, ton repère…">${esc(match?.comment??'')}</textarea></label>
    <p class="dialog-error" role="alert"></p><button class="button primary" type="submit">Enregistrer le motif</button>
  </form>`,true);
}
function pitchCode(note) {return note.name.label+note.name.octave;}
function notePosition(measure,note,index) {
  const unit=4/measure.beatType;
  const offset=pickupOffset(measure,index);
  const pulse=measure.beats>=6 && measure.beats%3===0 ? unit*3 : unit;
  const at=(note.start+offset)/pulse, whole=Math.floor(at+.00001), sub=at-whole;
  if (Math.abs(sub)<.0001) return 'temps '+(whole+1);
  if (pulse===unit*3 && Math.abs(sub*3-Math.round(sub*3))<.0001) return `temps ${whole+1}, ${Math.round(sub*3)+1}ᵉ croche`;
  return beatLabel(measure,note.start+offset);
}
function phraseNoteOptions(measureIndex,selected,automatic) {
  const measure=piece.measures[measureIndex], groups=new Map();
  for (const note of boundaryNotes(measure)) {
    const group=(note.part>0 ? `Partie ${note.part+1} · ` : '')+`Portée ${note.staff}`;
    if (!groups.has(group)) groups.set(group,[]);
    const label=`${noteName(note)} (${pitchCode(note)}) · ${notePosition(measure,note,measureIndex)}${note.tie?' · liée':''}`;
    groups.get(group).push(`<option value="${note.id}" ${note.id===selected?'selected':''}>${esc(label)}</option>`);
  }
  return `<option value="">${groups.size?automatic:'Aucune note dans cette mesure'}</option>`+[...groups].map(([group,items])=>`<optgroup label="${esc(group)}">${items.join('')}</optgroup>`).join('');
}
function phraseDialog() {
  const p=currentPhrase(), index=phrases.indexOf(p);
  const prev=phrases[index-1],next=phrases[index+1], hasNotes=piece.kind==='score';
  const startNote=p.startNote ?? (p.beat!==undefined?phraseStartNote(piece,p)?.id:undefined);
  dialog('Ajuster les limites',`<form class="dialog-form" id="phrase-form">
  <div class="boundary-group"><label>Première mesure<select name="start" ${prev?'':'disabled'}>${options(prev?.start ?? p.start,next?.end ?? p.end,p.start)}</select></label>
  ${hasNotes?`<label>Note de départ<select name="startNote">${phraseNoteOptions(p.start,startNote,'Première attaque détectée')}</select></label>`:''}</div>
  <div class="boundary-group"><label>Dernière mesure<select name="end" ${next?'':'disabled'}>${options(prev?.start ?? p.start,next?.end ?? p.end,p.end)}</select></label>
  ${hasNotes?`<label>Note d’arrivée<select name="endNote">${phraseNoteOptions(p.end,p.endNote,'Dernière note détectée')}</select></label>`:''}</div>
  <p class="hint">Les phrases voisines suivent le déplacement de la limite.</p><p class="dialog-error" role="alert"></p><button class="button primary">Enregistrer</button></form>`);
}
function options(min,max,current) {
  return Array.from({length:Math.max(0,max-min+1)},(_,i)=>`<option value="${min+i}" ${min+i===current?'selected':''}>${esc(piece.measures[min+i].number)}</option>`).join('');
}
function readMxl(bytes) {
  let total=0;
  const entries=globalThis.fflate.unzipSync(bytes,{filter(info){
    if (!/\.(musicxml|xml)$/i.test(info.name) || info.name.startsWith('__MACOSX/')) return false;
    total+=info.originalSize;
    if (total>20*1024*1024) throw Error('Le fichier MusicXML décompressé est trop volumineux.');
    return true;
  }});
  const decode=bytes=>new TextDecoder().decode(bytes);
  const container=entries['META-INF/container.xml'];
  const manifest=container ? new DOMParser().parseFromString(decode(container),'application/xml') : null;
  const path=manifest?.querySelector('rootfile')?.getAttribute('full-path');
  const raw=(path&&entries[path]) || Object.entries(entries).find(([name])=>!name.startsWith('META-INF/'))?.[1];
  if (!raw) throw Error('Aucune partition MusicXML trouvée dans cette archive.');
  return decode(raw);
}
async function receiveFile(file) {
  if (file.size>10*1024*1024) throw Error('Choisis un fichier de moins de 10 Mo.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  const xml=(bytes[0]===80&&bytes[1]===75) ? readMxl(bytes) : new TextDecoder(bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8').decode(bytes);
  const parsed=parseXML(xml,file.name);
  return {id:crypto.randomUUID(),type:'score',xml:parsed.xml,filename:file.name,title:parsed.title};
}
async function addPiece(record) {
  const next={...saved,pieces:[record,...saved.pieces]};
  if (!save(next)) return;
  saved=next;
  await loadPiece(record);
  notice('Morceau ajouté à ta bibliothèque.');
}
$('import').addEventListener('click',importDialog);
$('empty-import').addEventListener('click',importDialog);
$('library').addEventListener('click',libraryDialog);
$('edit-title').addEventListener('click',titleDialog);
$('edit-chords').addEventListener('click',()=>chordDialog());
$('pdf-source').addEventListener('click',()=>{if(pdfSource) openStoredPdf(pdfSource).catch(error=>notice(error.message));});
$('close').addEventListener('click',()=>$('dialog').close());
$('dialog').addEventListener('close',()=>{pendingBackup=undefined;endScan();});
$('phrase-colors').addEventListener('click',()=>colorsDialog('phrases'));
$('tonality').addEventListener('click',tonalityDialog);
$('notebook-text').addEventListener('input',e=>{
  try {
    setMarkers({notebooks:{...saved.markers[piece.id]?.notebooks,[state.layer]:e.target.value}});
    $('notebook-status').textContent='Enregistré sur cet appareil';
  } catch(error) {$('notebook-status').textContent=error.message;}
});
$('form-colors').addEventListener('click',()=>colorsDialog('form'));
$('form').addEventListener('click',e=>{const btn=e.target.closest('[data-section]');if(btn)selectSection(btn.dataset.section);});
$('phrase-strip').addEventListener('click',e=>{const btn=e.target.closest('[data-phrase]');if(btn)selectPhrase(btn.dataset.phrase);});
$('layers').addEventListener('click',e=>{
  const button=e.target.closest('button');
  if (!button||button.disabled||!availableLayer(button.dataset.layer)) return;
  state.layer=button.dataset.layer;
  state.plain=false;
  state.eventId=null;
  render();
});
$('plain').addEventListener('click',()=>{state.plain=!state.plain;render();});
$('review').addEventListener('click',()=>{state.review=!state.review;state.reveal=false;render();if(state.review&&matchMedia('(max-width: 860px)').matches)$('detail').scrollIntoView({block:'nearest'});});
$('score-scroll').addEventListener('click',e=>{const cell=e.target.closest('.grid-measure');if(cell&&!cell.disabled)selectMeasure(Number(cell.dataset.index));});
$('detail').addEventListener('click',e=>{
  const btn=e.target.closest('button');
  if (!btn) return;
  if (btn.dataset.targetIndex!==undefined) {selectTarget(Number(btn.dataset.targetIndex));return;}
  if (btn.dataset.jump!==undefined) {showMeasure(Number(btn.dataset.jump));return;}
  if (btn.dataset.reviewPhrase) {selectPhrase(btn.dataset.reviewPhrase);return;}
  if (btn.dataset.event) {selectEvent(btn.dataset.event);return;}
  if (btn.dataset.action==='edit-form') formDialog();
  if (btn.dataset.action==='edit-chords') chordDialog();
  if (btn.dataset.action==='add-motif') motifDialog();
  if (btn.dataset.action==='edit-motif') motifDialog(matchSelection());
  if (btn.dataset.action==='remove-motif') {
    const match=matchSelection();
    dialog('Retirer le motif',`<form class="dialog-form" id="remove-motif-form"><input type="hidden" name="motifId" value="${esc(match.id)}"><p>${esc(match.title)}</p><p class="hint">La suggestion automatique réapparaîtra si ce motif la remplaçait.</p><button type="submit" class="button danger">Retirer le motif</button></form>`);
  }
  if (btn.dataset.action==='memory') memoryDialog();
  if (btn.dataset.action==='edit-phrase') phraseDialog();
  if (btn.dataset.action==='skeleton') {state.skeleton=!state.skeleton;renderDetail();$('detail').querySelector('[data-action=skeleton]')?.focus();}
  if (btn.dataset.action==='reveal') {state.reveal=!state.reveal;render();}
});
$('detail').addEventListener('change',e=>{
  if (e.target.id!=='match-choice') return;
  const match=matches[Number(e.target.value)];
  if (!match) return;
  state.matchId=match.id;
  render();
  showMeasure(match.left.start);
  $('match-choice')?.focus({preventScroll:true});
});
$('dialog-body').addEventListener('input',e=>{
  if (e.target.form?.id==='annotation-color-form' && e.target.name==='color') {
    $('annotation-color-preview').style.cssText=colorVariables(e.target.value);
  }
});
$('dialog-body').addEventListener('click',e=>{
  const btn=e.target.closest('button');
  if (!btn) return;
  if(btn.hasAttribute('data-remove-chord')) {btn.closest('.chord-edit-row').remove();return;}
  if(btn.dataset.dialog==='add-chord') {
    if($('chord-rows').children.length>=32)return;
    const offset=pickupOffset(m(),state.selected),unit=m().beatType/4;
    const used=[...$('chord-rows').querySelectorAll('[name="chordBeat"]')].map(e=>Number(e.value));
    const beats=m().beats===4?[1,3,2,4]:Array.from({length:m().beats},(_,i)=>i+1);
    const beat=beats.find(b=>b>=1+offset*unit && b<1+(offset+m().duration)*unit && !used.includes(b));
    const time=beat===undefined?0:(beat-1)/unit-offset;
    $('chord-rows').insertAdjacentHTML('beforeend',chordRows(m(),[{time,symbol:''}]));
    $('chord-rows').lastElementChild.querySelector('[name="chordSymbol"]').focus();return;
  }
  if (btn.dataset.dialog==='add-section' || btn.dataset.removeSection!==undefined) {changeFormRows(btn);return;}
  if(btn.dataset.dialog==='choose-file') {$('file').click();return;}
  if(btn.dataset.dialog==='choose-scan') {$('scan-file').click();return;}
  if(btn.dataset.dialog==='cancel-scan') {
    const active=scanSession;
    if (active?.pdfFile) previewPdf(active.pdfFile,{record:active.pdfRecord});
    else {endScan();importDialog();}
    return;
  }
  if(btn.dataset.dialog==='pdf-previous' || btn.dataset.dialog==='pdf-next') {
    if (scanSession?.doc) showPdfPage(scanSession,scanSession.index+(btn.dataset.dialog==='pdf-next'?1:-1));
    return;
  }
  if(btn.dataset.dialog==='pdf-recognize') {
    recognizePdf(scanSession);
    return;
  }
  if(btn.dataset.dialog==='choose-backup') {$('backup-file').click();return;}
  if(btn.dataset.dialog==='export-backup') {downloadBackup().catch(error=>notice(error.message));return;}
  if(btn.dataset.dialog==='paste') {gridDialog();return;}
  if(btn.dataset.dialog==='library') {pendingBackup=undefined;libraryDialog();return;}
  if(btn.dataset.delete) {deleteDialog(btn.dataset.delete);return;}
  if(btn.dataset.piece) {
    const item=records().find(p=>p.id===btn.dataset.piece);
    if(item) {
      if (item.type!=='pdf') $('dialog').close();
      loadPiece(item).catch(error=>notice(error.message));
    }
  }
});
$('dialog-body').addEventListener('change',e=>{
  const field=e.target;
  if (field.form?.id==='motif-form') {
    if (field.name==='compare') {$('motif-compared').hidden=!field.checked;return;}
    const boundary=/^(left|right)(Start|End)$/.exec(field.name);
    if (boundary) field.form.elements[field.name+'Note'].innerHTML=motifNoteOptions(Number(field.value),null,boundary[2]==='End');
    return;
  }
  if (field.id==='scan-page' && scanSession?.result) {
    const page=scanSession.result.pages[Number(field.value)];
    if (page) $('scan-original').src=page.url;
    return;
  }
  if (field.form?.id==='annotation-color-form' && field.name==='item') {
    colorsDialog(field.form.elements.scope.value,field.value);
    $('annotation-color-form').elements.item.focus();
    return;
  }
  const form=field.closest('#phrase-form');
  if (!form || !['start','end'].includes(field.name)) return;
  const isEnd=field.name==='end';
  const notes=form.elements[isEnd?'endNote':'startNote'];
  if (notes) notes.innerHTML=phraseNoteOptions(Number(field.value),null,isEnd?'Dernière note détectée':'Première attaque détectée');
});
$('dialog-body').addEventListener('submit',async e=>{
  e.preventDefault();
  const form=e.target,data=new FormData(form), p=piece?currentPhrase():null;
  try {
    if (form.id==='chord-form') {
      const chords={...saved.markers[piece.id]?.chords};
      if(e.submitter?.name==='original') delete chords[state.selected];
      else {
        const offset=pickupOffset(m(),state.selected);
        const rows=[...form.querySelectorAll('.chord-edit-row')].map(row=>({
          time:(Number(row.querySelector('[name="chordBeat"]').value)-1)*4/m().beatType-offset,
          symbol:row.querySelector('[name="chordSymbol"]').value.trim()
        }));
        chords[state.selected]=checkChordEdits(piece,{[state.selected]:rows})[state.selected];
      }
      setMarkers({chords});
      $('dialog').close();
      await loadPiece(records().find(record=>record.id===piece.id),{preserveView:true});
      notice('Chiffrage enregistré. Analyse actualisée.');
    } else if (form.id==='title-form') {
      const title=String(data.get('title')).trim();
      if(!title)throw Error('Indique le titre du morceau.');
      setMarkers({title});piece.title=title;
      $('dialog').close();render();
    } else if (form.id==='tonality-form') {
      const tone=e.submitter?.name==='automatic'?undefined:checkTonality({root:Number(data.get('root')),mode:data.get('mode')});
      setMarkers({tonality:tone});
      const record=records().find(record=>record.id===piece.id);
      await loadPiece(record);
      $('dialog').close();
    } else if (form.id==='motif-form') {
      const readSpan=prefix=>({start:Number(data.get(prefix+'Start')),end:Number(data.get(prefix+'End')),
        startNote:data.get(prefix+'StartNote')||undefined,endNote:data.get(prefix+'EndNote')||undefined});
      const definition=checkMotif(piece,{id:data.get('motifId'),title:data.get('title'),classification:data.get('classification'),
        comment:data.get('comment'),replaces:data.get('replaces')||undefined,left:readSpan('left'),
        ...(data.has('compare')?{right:readSpan('right')}:{} )});
      setMarkers({motifs:[...(saved.markers[piece.id]?.motifs??[]).filter(m=>m.id!==definition.id),definition]});
      refreshAnalysis();
      state.matchId=definition.id;
      state.selected=definition.left.start;
      $('dialog').close();
      render();
      showMeasure(definition.left.start);
    } else if (form.id==='remove-motif-form') {
      setMarkers({motifs:(saved.markers[piece.id]?.motifs??[]).filter(m=>m.id!==data.get('motifId'))});
      state.matchId=null;
      refreshAnalysis();
      $('dialog').close();
      render();
    } else if (form.id==='pdf-confirm') {
      const active=scanSession;
      if (!active?.file || active.saving) return;
      active.saving=true;
      const record=pdfRecord(active,active.prepared);
      try {
        if (!await savePdfRecord(record,active.file) || scanSession!==active) return;
        if (record.type==='score') {
          endScan();
          $('dialog').close();
          await loadPiece(record);
        } else {
          active.record=record;
          form.querySelector('button[type="submit"]').remove();
          $('pdf-import-status').textContent='PDF ajouté à Mes morceaux.';
        }
        notice('Morceau ajouté à ta bibliothèque.');
      } finally {active.saving=false;}
    } else if (form.id==='scan-confirm') {
      const active=scanSession;
      if (!active?.record || active.saving) return;
      active.saving=true;
      try {
        if (!await savePdfRecord(active.record,active.pdfFile) || scanSession!==active) return;
        endScan();
        $('dialog').close();
        await loadPiece(active.record);
        notice('Morceau ajouté à ta bibliothèque.');
      } finally {active.saving=false;}
    } else if (form.id==='backup-form') {
      if (!pendingBackup) return;
      const next=mergeBackup(saved,pendingBackup);
      if (!save(next)) return;
      try {await restorePdfs(pendingBackup.pdfs);}
      catch(error) {save();throw error;}
      pendingBackup=undefined;
      const active=piece?.id;
      saved=next;
      const available=records();
      libraryDialog();
      notice('Sauvegarde restaurée.');
      await loadPiece(available.find(record=>record.id===active) ?? available[0]);
    } else if (form.id==='form-editor') {
      const custom=e.submitter?.name==='automatic' ? undefined :
        checkForm({label:String(data.get('formLabel')),sections:formRows(form)},piece.measures.length);
      setMarkers({form:custom});
      refreshAnalysis();
      $('dialog').close();
      render();
    } else if (form.id==='annotation-color-form') {
      const isForm=data.get('scope')==='form';
      const item=(isForm?structure.sections:phrases).find(entry=>entry.id===data.get('item'));
      const color=data.get('color');
      if (!item || !validColor(color)) return;
      const colors={...(isForm?formColors():phraseColors())};
      const index=isForm?item.start:item.id;
      if (e.submitter?.name==='reset') delete colors[index];
      else colors[index]=color;
      setMarkers(isForm?{formColors:colors}:{colors,phrases});
      $('dialog').close();
      render();
    } else if (form.id==='delete-form') {
      const id=data.get('pieceId');
      const entry=records().find(item=>item.id===id);
      if (!entry) return;
      const next={...saved,pieces:saved.pieces.filter(item=>item.id!==id),markers:{...saved.markers}};
      delete next.markers[id];
      if (builtIns.some(item=>item.id===id)) next.removedExamples=[...(saved.removedExamples ?? []),id];
      if (!save(next)) return;
      saved=next;
      libraryDialog();
      notice('Morceau supprimé.');
      if (entry.sourcePdf) removePdf(id).catch(()=>{});
      if (piece?.id===id) await loadPiece(records().find(item=>item.type!=='pdf'));
    } else if (form.id==='grid-form') {
      const record={id:crypto.randomUUID(),type:'grid',title:data.get('title'),input:data.get('chords'),feel:data.get('feel')};
      record.title=parseGrid(record.input,record.title,record.feel).title;
      $('dialog').close();
      await addPiece(record);
    } else if (form.id==='memory-form') {
      const current=saved.markers[piece.id];
      setMarkers({phrases:current?.phrases ?? phrases,notes:{...current?.notes,[p.id]:String(data.get('memory')).trim()}});
      $('dialog').close();
      renderDetail();
    } else if (form.id==='phrase-form') {
      const i=phrases.indexOf(p),start=Number(data.get('start')??p.start),end=Number(data.get('end')??p.end);
      if(start>end) throw Error('La fin doit se situer après le début.');
      const adjusted=updatePhrase(piece,phrases,i,{start,end,startNote:data.get('startNote')||undefined,endNote:data.get('endNote')||undefined});
      setMarkers({phrases:adjusted});
      refreshAnalysis();
      $('dialog').close();
      selectPhrase(p.id);
    }
  } catch(error) {
    const err=form.querySelector('.dialog-error');
    if(err && $('dialog').open) err.textContent=error.message;
    else notice(error.message);
  }
});
$('file').addEventListener('change',async e=>{
  const file=e.target.files[0];
  e.target.value='';
  if (!file) return;
  try {
    const record=await receiveFile(file);
    $('dialog').close();
    await addPiece(record);
  } catch(error) {notice(error.message);}
});
$('scan-file').addEventListener('change',e=>{
  const files=[...e.target.files];
  e.target.value='';
  if (files.length===1 && isPdf(files[0])) previewPdf(files[0]);
  else if (files.length) scanFiles(files);
});
$('backup-file').addEventListener('change',async e=>{
  const file=e.target.files[0];
  e.target.value='';
  if (!file) return;
  try {
    const backup=readBackup(await file.text(),builtIns,parseRecord);
    confirmBackup(file,backup);
  } catch(error) {
    pendingBackup=undefined;
    notice(error.message);
  }
});
loadPiece(records()[0]).catch(error=>notice(error.message));

const release=document.querySelector('meta[name="app-release"]')?.content;
if (release) {
  let availableVersion,lastCheck=0;
  async function checkForUpdate() {
    if (availableVersion || document.hidden || Date.now()-lastCheck<15000) return;
    lastCheck=Date.now();
    try {
      const response=await fetch(new URL('../../version.json',import.meta.url),{cache:'no-store'});
      if (!response.ok) return;
      const {version}=await response.json();
      if (/^[0-9a-f]{20}$/.test(version) && version!==release) {
        availableVersion=version;
        $('version-update').hidden=false;
      }
    } catch { /* The current version can continue to be used offline. */ }
  }
  addEventListener('pageshow',checkForUpdate);
  document.addEventListener('visibilitychange',checkForUpdate);
  $('refresh-version').addEventListener('click',()=>{
    const url=new URL(location.href);
    url.searchParams.set('v',availableVersion);
    location.assign(url);
  });
}

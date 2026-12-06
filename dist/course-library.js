import {getPdf,storePdf} from './pdf-store.js';
import {preparedScores} from './scores/lbdi/prepared-scores.js';

// Stable identities let a prepared score replace its PDF without creating a duplicate.
const sourceLibrary = [
  {
    "id": "lbdi-chapitre-01",
    "type": "pdf",
    "title": "Chapitre 01 · Valeur de la croche",
    "pages": 1,
    "sourcePdf": true,
    "pdfName": "Chapitre_01_Valeur_de_la_croche.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-02",
    "type": "pdf",
    "title": "Chapitre 02 · Révision des tétrades en majeur",
    "pages": 12,
    "sourcePdf": true,
    "pdfName": "Chapitre_02_Revision_des_tetrades_en_majeur.pdf",
    "courseGroup": "tetrades"
  },
  {
    "id": "lbdi-chapitre-03",
    "type": "pdf",
    "title": "Chapitre 03 · Révision des tétrades en mineur",
    "pages": 8,
    "sourcePdf": true,
    "pdfName": "Chapitre_03_Revision_des_tetrades_en_mineur.pdf",
    "courseGroup": "tetrades"
  },
  {
    "id": "lbdi-chapitre-04",
    "type": "pdf",
    "title": "Chapitre 04 · Mélange de tétrades, mouvement ascendant et variantes",
    "pages": 8,
    "sourcePdf": true,
    "pdfName": "Chapitre_04_Melange_de_tetrades.pdf",
    "courseGroup": "tetrades"
  },
  {
    "id": "lbdi-chapitre-05",
    "type": "pdf",
    "title": "Chapitre 05 · Deux notes en main gauche, enchaînement 1-7 / 7-3",
    "pages": 2,
    "sourcePdf": true,
    "pdfName": "Chapitre_05_Deux_notes_en_main_gauche.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-06",
    "type": "pdf",
    "title": "Chapitre 06 · Ajout de la 9e en majeur",
    "pages": 4,
    "sourcePdf": true,
    "pdfName": "Chapitre_06_Ajout_de_la_9e_en_majeur.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-07",
    "type": "pdf",
    "title": "Chapitre 07 · Ajout de la 9e en mineur",
    "pages": 4,
    "sourcePdf": true,
    "pdfName": "Chapitre_07_Ajout_de_la_9e_en_mineur.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-08",
    "type": "pdf",
    "title": "Chapitre 08 · Décalage rythmique en majeur et en mineur",
    "pages": 3,
    "sourcePdf": true,
    "pdfName": "Chapitre_08_Decalage_rythmique.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-09",
    "type": "pdf",
    "title": "Chapitre 09 · Triolet et mélange majeur/mineur",
    "pages": 4,
    "sourcePdf": true,
    "pdfName": "Chapitre_09_Triolet_et_melange_majeur_mineur.pdf",
    "courseGroup": "tetrades"
  },
  {
    "id": "lbdi-chapitre-10",
    "type": "pdf",
    "title": "Chapitre 10 · Satin Doll",
    "pages": 4,
    "sourcePdf": true,
    "pdfName": "Chapitre_10_Satin_Doll.pdf",
    "courseGroup": "standards"
  },
  {
    "id": "lbdi-chapitre-11",
    "type": "pdf",
    "title": "Chapitre 11 · Autre position main gauche, enchaînement 3-7 / 7-3",
    "pages": 8,
    "sourcePdf": true,
    "pdfName": "Chapitre_11_Autre_position_main_gauche.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-12",
    "type": "pdf",
    "title": "Chapitre 12 · Enchaînement 7-3 / 3-7 avec fondamentale",
    "pages": 5,
    "sourcePdf": true,
    "pdfName": "Chapitre_12_Enchainement_avec_fondamentale.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-13",
    "type": "pdf",
    "title": "Chapitre 13 · Easy to Love",
    "pages": 3,
    "sourcePdf": true,
    "pdfName": "Chapitre_13_Easy_to_Love.pdf",
    "courseGroup": "standards"
  },
  {
    "id": "lbdi-chapitre-14",
    "type": "pdf",
    "title": "Chapitre 14 · Accords de 3 sons en majeur et en mineur",
    "pages": 3,
    "sourcePdf": true,
    "pdfName": "Chapitre_14_Accords_de_3_sons.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-15",
    "type": "pdf",
    "title": "Chapitre 15 · Accords de 3 sons en quartes",
    "pages": 6,
    "sourcePdf": true,
    "pdfName": "Chapitre_15_Accords_de_3_sons_en_quartes.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-16",
    "type": "pdf",
    "title": "Chapitre 16 · Solar",
    "pages": 2,
    "sourcePdf": true,
    "pdfName": "Chapitre_16_Solar.pdf",
    "courseGroup": "standards"
  },
  {
    "id": "lbdi-chapitre-17",
    "type": "pdf",
    "title": "Chapitre 17 · Positions 3-5-7-9 et 7-9-3-5 en majeur",
    "pages": 3,
    "sourcePdf": true,
    "pdfName": "Chapitre_17_Positions_3579_et_7935_en_majeur.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-18",
    "type": "pdf",
    "title": "Chapitre 18 · Positions 3-5-7-9 et 7-9-3-5 en mineur",
    "pages": 5,
    "sourcePdf": true,
    "pdfName": "Chapitre_18_Positions_3579_et_7935_en_mineur.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-19",
    "type": "pdf",
    "title": "Chapitre 19 · Limite de tessitures des positions 3-5-7-9 et 7-9-3-5",
    "pages": 1,
    "sourcePdf": true,
    "pdfName": "Chapitre_19_Limite_de_tessitures.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-20",
    "type": "pdf",
    "title": "Chapitre 20 · Alternance des positions 3-5-7-9 et 7-9-3-5",
    "pages": 6,
    "sourcePdf": true,
    "pdfName": "Chapitre_20_Alternance_des_positions.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-21",
    "type": "pdf",
    "title": "Chapitre 21 · Principales approches chromatiques",
    "pages": 1,
    "sourcePdf": true,
    "pdfName": "Chapitre_21_Principales_approches_chromatiques.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-22",
    "type": "pdf",
    "title": "Chapitre 22 · Simple approche",
    "pages": 2,
    "sourcePdf": true,
    "pdfName": "Chapitre_22_Simple_approche.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-23",
    "type": "pdf",
    "title": "Chapitre 23 · Double approche",
    "pages": 2,
    "sourcePdf": true,
    "pdfName": "Chapitre_23_Double_approche.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-24",
    "type": "pdf",
    "title": "Chapitre 24 · Triple approche",
    "pages": 2,
    "sourcePdf": true,
    "pdfName": "Chapitre_24_Triple_approche.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-25",
    "type": "pdf",
    "title": "Chapitre 25 · Quadruple approche",
    "pages": 1,
    "sourcePdf": true,
    "pdfName": "Chapitre_25_Quadruple_approche.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-26a",
    "type": "pdf",
    "title": "Chapitre 26A · Fly Me to the Moon",
    "pages": 5,
    "sourcePdf": true,
    "pdfName": "Chapitre_26A_Fly_Me_to_the_Moon.pdf",
    "courseGroup": "standards"
  },
  {
    "id": "lbdi-chapitre-26b",
    "type": "pdf",
    "title": "Chapitre 26B · Chromatismes sur les temps forts",
    "pages": 2,
    "sourcePdf": true,
    "pdfName": "Chapitre_26B_Chromatismes_sur_les_temps_forts.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-27",
    "type": "pdf",
    "title": "Chapitre 27 · Jonctions diatoniques ascendantes et chromatismes",
    "pages": 3,
    "sourcePdf": true,
    "pdfName": "Chapitre_27_Jonctions_diatoniques_ascendantes.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-28",
    "type": "pdf",
    "title": "Chapitre 28 · Jonctions diatoniques descendantes et chromatismes",
    "pages": 3,
    "sourcePdf": true,
    "pdfName": "Chapitre_28_Jonctions_diatoniques_descendantes.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-29",
    "type": "pdf",
    "title": "Chapitre 29 · Jonctions diatoniques sur la dominante et chromatismes",
    "pages": 3,
    "sourcePdf": true,
    "pdfName": "Chapitre_29_Jonctions_sur_la_dominante.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-30",
    "type": "pdf",
    "title": "Chapitre 30 · Jonctions diatoniques descendantes sur la dominante et chromatismes",
    "pages": 3,
    "sourcePdf": true,
    "pdfName": "Chapitre_30_Jonctions_descendantes_sur_la_dominante.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-31",
    "type": "pdf",
    "title": "Chapitre 31 · Jonctions diatoniques sur la tonique et chromatismes",
    "pages": 3,
    "sourcePdf": true,
    "pdfName": "Chapitre_31_Jonctions_sur_la_tonique.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-32",
    "type": "pdf",
    "title": "Chapitre 32 · Jonctions diatoniques descendantes sur la tonique et chromatismes",
    "pages": 2,
    "sourcePdf": true,
    "pdfName": "Chapitre_32_Jonctions_descendantes_sur_la_tonique.pdf",
    "courseGroup": "chapters"
  },
  {
    "id": "lbdi-chapitre-33",
    "type": "pdf",
    "title": "Chapitre 33 · Blue Moon",
    "pages": 4,
    "sourcePdf": true,
    "pdfName": "Chapitre_33_Blue_Moon.pdf",
    "courseGroup": "standards"
  },
  {
    "id": "lbdi-chapitre-c1",
    "type": "pdf",
    "title": "Chapitre C1 · Doubles croches en majeur",
    "pages": 2,
    "sourcePdf": true,
    "pdfName": "Chapitre_C1_Doubles_croches_en_majeur.pdf",
    "courseGroup": "extras"
  },
  {
    "id": "lbdi-chapitre-c2",
    "type": "pdf",
    "title": "Chapitre C2 · Anticipation",
    "pages": 1,
    "sourcePdf": true,
    "pdfName": "Chapitre_C2_Anticipation.pdf",
    "courseGroup": "extras"
  },
  {
    "id": "lbdi-chapitre-c3",
    "type": "pdf",
    "title": "Chapitre C3 · Tétrades diminuées",
    "pages": 2,
    "sourcePdf": true,
    "pdfName": "Chapitre_C3_Tetrades_diminuees.pdf",
    "courseGroup": "extras"
  },
  {
    "id": "lbdi-chapitre-c4",
    "type": "pdf",
    "title": "Chapitre C4 · Ajout de la 11e en majeur",
    "pages": 1,
    "sourcePdf": true,
    "pdfName": "Chapitre_C4_Ajout_de_la_11e_en_majeur.pdf",
    "courseGroup": "extras"
  },
  {
    "id": "lbdi-chapitre-c5",
    "type": "pdf",
    "title": "Chapitre C5 · Ajout de la 11e et des paires de triades en mineur",
    "pages": 1,
    "sourcePdf": true,
    "pdfName": "Chapitre_C5_Ajout_de_la_11e_et_paires_de_triades_en_mineur.pdf",
    "courseGroup": "extras"
  },
  {
    "id": "lbdi-chapitre-c6",
    "type": "pdf",
    "title": "Chapitre C6 · Deux accords par mesure",
    "pages": 2,
    "sourcePdf": true,
    "pdfName": "Chapitre_C6_Deux_accords_par_mesure.pdf",
    "courseGroup": "extras"
  }
];
export const courseLibrary=sourceLibrary.map(record=>({...record,type:'score',
  xml:preparedScores[record.id],filename:record.pdfName.replace(/\.pdf$/i,'.musicxml'),preparedCourse:true}));
const catalogue = new Map(courseLibrary.map(record=>[record.id,record]));
export const courseGroup = id => catalogue.get(id)?.courseGroup;

export function resolveCourseRecord(record) {
  const prepared=catalogue.get(record.id);
  return record.type==='pdf' && prepared?.xml && record.pdfName===prepared.pdfName
    ? {...prepared,title:record.title || prepared.title} : record;
}

export function libraryRecords(builtIns,saved) {
  const overrides=new Set(saved.pieces.map(record=>record.id));
  const removed=new Set(saved.removedExamples ?? []);
  return [...builtIns.filter(record=>!overrides.has(record.id) && !removed.has(record.id)),...saved.pieces.map(resolveCourseRecord)];
}

export async function originalPdf(record,{read=getPdf,write=storePdf,request=fetch}={}) {
  const prepared=catalogue.get(record.id);
  let original;
  try {original=await read(record.id);}
  catch(error) {if (!prepared) throw error;}
  if (original) return original;
  if (!prepared) return undefined;
  const response=await request(new URL('./scores/lbdi/'+prepared.pdfName,import.meta.url));
  if (!response.ok) throw Error('Cette partition est momentanément indisponible. Réessaie avec une connexion.');
  const bytes=await response.arrayBuffer();
  if (!new TextDecoder().decode(bytes.slice(0,1024)).includes('%PDF-')) {
    throw Error('La partition reçue est illisible. Réessaie avec une connexion.');
  }
  original=new Blob([bytes],{type:'application/pdf'});
  // PDF reading remains possible when local caching is full or unavailable.
  try {await write(record.id,original);} catch {}
  return original;
}

const bars = [
  [['E4','G4','C5','B4'], ['C3','E3','G3']],
  [['A4','C5','B4','A4'], ['A2','C3','E3']],
  [['F4','A4','G4/2'], ['F2','A2','C3']],
  [['D4','G4/2','r'], ['G2','B2','D3']],
  [['E4','G4','C5','B4'], ['C3','E3','G3']],
  [['A4','C5','B4','A4'], ['A2','C3','E3']],
  [['F4','A4','G4/2'], ['G2','B2','D3','F3']],
  [['E4','D4','C4/2'], ['C3','E3','G3']],
  [['F4','A4/.5','B4/.5','C5','A4'], ['F2','A2','C3']],
  [['G4','E4','G4','E4'], ['E3','G3','C4']],
  [['F4','A4','G4','F4'], ['F2','A2','C3']],
  [['E4','D4','C4/2'], ['C3','E3','G3']]
];
const durations = {'.5': 'eighth', 1: 'quarter', 2: 'half', 4: 'whole'};
function note(value, voice, staff, stacked = false) {
  const [pitch, duration = '1', beam] = value.split('/');
  return `<note>${stacked ? '<chord/>' : ''}${pitch === 'r' ? '<rest/>' : `<pitch><step>${pitch[0]}</step><octave>${pitch.slice(1)}</octave></pitch>`}<duration>${Number(duration)*4}</duration><voice>${voice}</voice><type>${durations[duration]}</type><staff>${staff}</staff>${beam ? `<beam number="1">${beam}</beam>` : ''}</note>`;
}
const settings = '<attributes><divisions>4</divisions><key><fifths>0</fifths><mode>major</mode></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>';
export const demoXML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><work><work-title>Petit prélude en do</work-title></work><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">
${bars.map(([melody, bass], i) => `<measure number="${i+1}">${i%4 === 0 && i > 0 ? '<print new-system="yes"/>' : ''}${i === 0 ? settings : ''}${melody.map(value => note(value, 1, 1)).join('')}<backup><duration>16</duration></backup>${bass.map((value, j) => note(value+'/4', 2, 2, j > 0)).join('')}${i === 11 ? '<barline location="right"><bar-style>light-heavy</bar-style></barline>' : ''}</measure>`).join('')}
</part></score-partwise>`;

export const demoPhrases = [
  {id:'p0', start:0, end:3, label:'A', title:'La question', description:'Le premier motif monte jusqu’au do, puis la phrase s’arrête sur la dominante. La fin laisse la suite en suspens.', memory:'Pense « mi–sol–do » au départ, puis écoute l’arrêt sur sol.'},
  {id:'p1', start:4, end:7, change:6, label:'A′', title:'La réponse', description:'Les deux premières mesures reprennent le motif de A. La basse change de trajet à la mesure 7 et la mélodie se pose sur do.', memory:'Même départ que A. À la mesure 7, pense à la basse de sol avant de retrouver do.'},
  {id:'p2', start:8, end:11, label:'B', title:'Le retour au do', description:'Le motif de départ change et la phrase introduit deux croches. La basse fait entendre fa puis do dans les deux dernières mesures.', memory:'Repars sur fa. Garde les deux croches dans le deuxième temps.'}
];

const jazzBars = [
  ['D','minor-seventh',['E4/.5/begin','F4/.5/end','A4','C5','A4']],
  ['G','dominant',['C5/.5/begin','B4/.5/end','G4','F4/2']],
  ['C','major-seventh',['F4/.5/begin','E4/.5/end','G4','B4','G4']],
  ['C','major-seventh',['E4','D4','C4/2']],
  ['D','minor-seventh',['E4/.5/begin','F4/.5/end','A4','C5','A4']],
  ['G','dominant',['C5/.5/begin','B4/.5/end','G4','F4/2']],
  ['C','major-seventh',['F4/.5/begin','E4/.5/end','G4','B4','A4']],
  ['C','major-seventh',['G4','D4','C4/2']]
];
const jazzSettings = '<attributes><divisions>4</divisions><key><fifths>0</fifths><mode>major</mode></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>';
export const jazzDemoXML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><work><work-title>Étude jazz en do</work-title></work><part-list><score-part id="P1"><part-name>Mélodie</part-name></score-part></part-list><part id="P1">
${jazzBars.map(([root,kind,melody],i)=>`<measure number="${i+1}">${i===0?jazzSettings:''}<harmony><root><root-step>${root}</root-step></root><kind>${kind}</kind></harmony>${melody.map(value=>note(value,1,1)).join('')}</measure>`).join('')}
</part></score-partwise>`;

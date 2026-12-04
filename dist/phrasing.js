import {harmonyChanges,legacyPassages,pickupOffset,rhythmStep} from './music.js';

const tolerance=.0001;
const mod = n => (n%12+12)%12;
const pulses = (measure,value) => value/rhythmStep(measure);
const timeKey = value => Math.round(value*96);

function melodicAttacks(measures) {
  const attacks=[];
  let offset=0;
  let previous;
  for (const [index,m] of measures.entries()) {
    for (const note of m.melody) {
      const onset=offset+note.start;
      const end=onset+note.length;
      const continuation=note.tie && previous && Math.abs(previous.endTime-onset)<tolerance &&
        previous.note.name.midi===note.name.midi && previous.note.voice===note.voice &&
        previous.note.part===note.part && previous.note.staff===note.staff;
      if (continuation) {
        Object.assign(previous,{last:note,endMeasure:index,endTime:end,fermata:previous.fermata||note.fermata});
      } else {
        previous={note,last:note,measure:index,endMeasure:index,onset,endTime:end,fermata:note.fermata};
        attacks.push(previous);
      }
    }
    offset+=m.duration;
  }
  return {attacks,duration:offset};
}

function chordTimeline(measures) {
  const timeline=[];
  let offset=0;
  for (const m of measures) {
    for (const change of harmonyChanges(m)) timeline.push({...change,time:offset+change.time});
    offset+=m.duration;
  }
  return timeline;
}

function tonalArrival(timeline,attack,measure) {
  if (measure.key?.root==null) return false;
  const i=timeline.findLastIndex(c=>c.time<=attack.onset+tolerance);
  const current=timeline[i],previous=timeline[i-1];
  if (!current?.chord || !previous?.chord || attack.onset-current.time>rhythmStep(measure)*.55) return false;
  const chord=current.chord,degree=mod(previous.chord.root-chord.root);
  return chord.root===measure.key.root && (chord.minor||chord.major) &&
    (degree===5 || degree===7 && previous.chord.major);
}

function resemblesOpening(attacks,first,next) {
  if (next-first<4 || next+2>=attacks.length) return false;
  const a=attacks[first],b=attacks[next];
  const opening=attacks.slice(first,first+3);
  if (new Set(opening.map(x=>x.note.name.midi)).size<3) return false;
  return opening.every((x,j)=>{
    const y=attacks[next+j];
    return timeKey(x.onset-a.onset)===timeKey(y.onset-b.onset) &&
      timeKey(x.endTime-x.onset)===timeKey(y.endTime-y.onset) &&
      x.note.name.midi===y.note.name.midi;
  });
}

function endingSignals(measures,timeline,attacks,index,first,duration) {
  const attack=attacks[index],next=attacks[index+1],m=measures[attack.measure],ending=measures[attack.endMeasure];
  const pause=pulses(ending,(next?.onset??duration)-attack.endTime);
  const length=attack.endTime-attack.onset;
  const held=length>=Math.max(1.7*rhythmStep(m),1.9)-tolerance ||
    ['half','whole','breve'].includes(attack.note.type) && length>=1.45*rhythmStep(m)-tolerance;
  const previous=attacks.slice(Math.max(first,index-3),index);
  const contrast=previous.length>0 && length>=1.6*previous.reduce((sum,n)=>sum+n.endTime-n.onset,0)/previous.length-tolerance;
  const movesOn=next && next.endTime-next.onset<=.72*length+tolerance;
  const newMeasure=next && next.measure>attack.endMeasure;
  const onDownbeat=newMeasure && next.note.start+pickupOffset(measures[next.measure],next.measure)<tolerance;
  const pickupRestart=next && !newMeasure && next.note.start>=ending.duration-rhythmStep(ending)-tolerance &&
    attacks.slice(index+2,index+4).some(n=>n.measure===attack.endMeasure+1 && n.note.start<rhythmStep(measures[n.measure]));
  const registerBreak=next && length>=2.75*rhythmStep(m)-tolerance && Math.abs(next.note.name.midi-attack.note.name.midi)>=4;
  const restart=held && contrast && movesOn && (onDownbeat || pickupRestart || registerBreak);
  const newStart=next && resemblesOpening(attacks,first,index+1);
  const cadence=tonalArrival(timeline,attack,m);
  const reprise=newMeasure && (ending.repeat.includes('Fin de reprise') || measures[next.measure].repeat.includes('Début de reprise'));
  const fermata=attack.fermata || newMeasure && ending.fermata;
  const score=(pause>=1.75?3.5:pause>=.95?2.6:pause>=.49?1.05:0) +
    (held && contrast && movesOn ? 1.85 : held ? .55 : 0) +
    (onDownbeat || restart ? .65 : 0)+(cadence?1.55:0)+(reprise?2.8:0)+(fermata?4:0)+(newStart?1.25:0);
  return {score,pause,held,length,cadence,reprise,fermata,newStart,pickupRestart:restart && pickupRestart};
}

function explainEnding(signals,isLast) {
  const cues=[];
  if (signals.fermata) cues.push('Point d’orgue');
  if (signals.held) {
    const value=signals.length>=4-tolerance?'Ronde ou note liée tenue':signals.length>=2-tolerance?'Blanche ou note tenue':'Note tenue';
    cues.push(value);
  }
  if (signals.pause>=.49) {
    const count=Math.round(signals.pause*10)/10;
    cues.push(`Silence mélodique d’environ ${count.toLocaleString('fr-FR')} temps`);
  }
  if (signals.cadence) cues.push('Résolution vers la tonique');
  if (signals.pickupRestart) cues.push('Relance en fin de mesure');
  if (signals.reprise) cues.push('Barre de reprise');
  if (signals.newStart) cues.push('Retour du motif de départ');
  if (!cues.length && isLast) cues.push('Fin de la mélodie');
  return cues;
}

export function proposePhrases(piece) {
  const measures=piece.measures;
  const {attacks,duration}=melodicAttacks(measures);
  if (!attacks.length) return legacyPassages(piece);
  const timeline=chordTimeline(measures);
  const phrases=[];
  let first=0;
  for (const [i,attack] of attacks.entries()) {
    const isLast=i===attacks.length-1,begin=attacks[first];
    const signals=endingSignals(measures,timeline,attacks,i,first,duration);
    const enoughMaterial=i-first>=2 || i-first>=1 && (signals.pause>=1.75 || signals.fermata || signals.reprise);
    const followingAttacks=attacks.length-i-1;
    if (!isLast && (!enoughMaterial || signals.score<2.5 || followingAttacks<2 && !signals.fermata && !signals.reprise)) continue;
    const label=String(phrases.length+1),cues=explainEnding(signals,isLast);
    const tentative=isLast && first===0 && attack.endMeasure-begin.measure>=5;
    phrases.push({id:'p'+phrases.length,start:begin.measure,end:attack.endMeasure,startNote:begin.note.id,
      endNote:attack.last.id,label,title:'Phrase '+label,proposal:true,cues,tentative});
    first=i+1;
  }
  return phrases;
}

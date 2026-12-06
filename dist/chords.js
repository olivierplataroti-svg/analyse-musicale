const accidentals={'#':1,b:-1};
const kinds={
  '':'major',maj:'major',m:'minor',min:'minor','-':'minor',
  '5':'power','6':'major-sixth',m6:'minor-sixth','6/9':'major-sixth','m6/9':'minor-sixth',
  '7':'dominant',maj7:'major-seventh',m7:'minor-seventh',mmaj7:'major-minor',
  mmaj9:'major-minor',mmaj11:'major-minor',mmaj13:'major-minor',
  '9':'dominant-ninth',maj9:'major-ninth',m9:'minor-ninth',
  '11':'dominant-11th',maj11:'major-11th',m11:'minor-11th',
  '13':'dominant-13th',maj13:'major-13th',m13:'minor-13th',
  dim:'diminished',dim7:'diminished-seventh',aug:'augmented',aug7:'augmented-seventh',
  sus:'suspended-fourth',sus4:'suspended-fourth',sus2:'suspended-second'
};

export function normalizeChordSymbol(value,{ocr=false}={}) {
  let text=value.trim().replaceAll('♭','b').replaceAll('♯','#').replaceAll('𝄫','bb').replaceAll('𝄪','##')
    .replace(/[−–—]/g,'-').replace(/\s+/g,'').replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g,n=>'⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(n));
  if (ocr) text=text.replace(/^([A-G][#b]?m)[?T](?=7)/,'$1')
    .replace(/^([A-G][#b]?m7)\)?5\)?$/,'$1b5')
    .replace(/^([A-G][#b]?m7)\(55\)$/,'$1(b5)')
    .replace(/%((?:5|9|11|13)(?=[,)]|$))/g,'#$1');
  return text.replace(/△|Δ/g,'maj').replace(/ø7?/g,'m7b5').replace(/°|º|o(?=7|$)/g,'dim')
    .replace(/^(\w[#b]{0,2})M(?=\d|$)/,'$1maj').replace(/Maj/g,'maj').replace(/min(?=\d|$)/g,'m')
    .replace(/\+(?=\d|$)/g,'aug').replace(/^(\w[#b]{0,2})-(?=\d|$)/,'$1m')
    .replace(/^([A-G][#b]{0,2}m?)69$/,'$16/9');
}

/** Parse a complete symbol. Unknown words and incomplete qualities stay unrecognised. */
export function parseChordSymbol(value,options) {
  const symbol=normalizeChordSymbol(value,options);
  if (/^(?:N\.?C\.?|[-–—])$/i.test(symbol)) return {symbol:'N.C.',none:true};
  const match=/^([A-G])([#b]{0,2})(.*?)(?:\/([A-G])([#b]{0,2}))?$/.exec(symbol);
  if (!match) return null;
  const [,step,alter,suffix,bassStep,bassAlter]=match;
  const quality=suffix.replace(/[(),]/g,'');
  const base=/^(mmaj(?:13|11|9|7)|maj(?:13|11|9|7)?|m6\/9|m(?:13|11|9|7|6)?|dim7?|aug7?|sus[24]?|6\/9|13|11|9|7|6|5)?/.exec(quality)[0];
  const tail=quality.slice(base.length);
  if (!/^(?:(?:add|omit|no|sus|[#b])(?:13|11|[245679])|alt|aug|dim)*$/.test(tail) || !(base in kinds)) return null;
  const degrees=[...tail.matchAll(/(add|omit|no|[#b])(13|11|[245679])/g)].map(([,prefix,n])=>({
    value:Number(n),alter:accidentals[prefix]??0,type:prefix==='add'?'add':prefix==='omit'||prefix==='no'?'subtract':'alter'
  }));
  const minorMajor=/^mmaj(9|11|13)$/.exec(base);
  if (minorMajor) for (const value of [9,11,13].filter(n=>n<=Number(minorMajor[1]))) {
    if (!degrees.some(degree=>degree.value===value)) degrees.unshift({value,alter:0,type:'add'});
  }
  let kind=kinds[base];
  if (base==='m7' && tail==='b5') kind='half-diminished';
  if (tail.startsWith('sus')) kind=tail==='sus2'?'suspended-second':'suspended-fourth';
  return {symbol,step,alter:alter.split('').reduce((sum,c)=>sum+accidentals[c],0),suffix,base,quality,kind,degrees,
    bassStep,bassAlter:(bassAlter??'').split('').reduce((sum,c)=>sum+accidentals[c],0)};
}

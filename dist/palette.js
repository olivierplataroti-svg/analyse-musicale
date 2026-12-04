export const defaultPhraseColors = ['#749882','#9c87b1','#b28964'];
export const defaultFormColors = ['#6a8db6','#a76d94','#9c8955'];
export const defaultPickupColor = '#8e9a92';
export const validColor = color => typeof color==='string' && /^#[0-9a-f]{6}$/i.test(color);
export function colorVariables(color) {
  if (!validColor(color)) return '';
  const channels = color.slice(1).match(/../g).map(value=>parseInt(value,16));
  const mix = (end, amount) => '#'+channels.map(value=>Math.round(value+(end-value)*amount).toString(16).padStart(2,'0')).join('');
  return `--tone-bg:${mix(255,.75)};--tone-border:${mix(0,.15)};--tone-ink:${mix(0,.52)}`;
}

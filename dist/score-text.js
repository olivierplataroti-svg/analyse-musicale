export function overlaps(a,b,gap=65) {
  return a.x<b.x+b.width+gap && a.x+a.width+gap>b.x && a.y<b.y+b.height+gap && a.y+a.height+gap>b.y;
}
// Measure numbers always get a separate row above chord symbols. Other printed
// text only moves when it collides, preserving its horizontal musical anchor.
export function textLift(box,obstacles,{number=false,gap=85}={}) {
  if(!obstacles.length)return 0;
  let dy=0;
  if(number)return Math.min(0,Math.min(...obstacles.map(b=>b.y))-gap-box.y-box.height);
  for(let i=0;i<obstacles.length+1;i++) {
    const hits=obstacles.filter(b=>overlaps({...box,y:box.y+dy},b,gap));
    if(!hits.length)break;
    dy=Math.min(...hits.map(b=>b.y))-gap-box.y-box.height;
  }
  return Math.min(0,dy);
}

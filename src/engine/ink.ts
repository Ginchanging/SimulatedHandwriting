import { random, sheet } from './layout.ts'
import type { Mark, Page, Settings } from './layout.ts'
import { planRow, interpolate, type Letter, type Point } from './motion.ts'
import { regularRow, type RegularLetter } from './regular.ts'

export type Stroke = { outline: Point[], color: number[] }
const clamp=(v:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,v))
const mix=(a:number,b:number,t:number)=>a+(b-a)*t
const distance=(p:Point,q:Point)=>Math.hypot(q[0]-p[0],q[1]-p[1])

// Integrate pressure along distance travelled. Pen lifts become lighter,
// descents and tight corners get more pressure, and a dot is a short press.
function ribbon(path:Point[], width:number, strength:number, rng:()=>number, join:boolean) {
  const top:Point[]=[], bottom:Point[]=[], first:Point[]=[], last:Point[]=[]
  const deposits:Point[][]=[]
  const lengths=[0]
  const n=path.length-1
  for(let j=1;j<=n;j++) lengths.push(lengths[j-1]+distance(path[j],path[j-1]))
  const length=lengths[n]
  const dot=length<1.04 && !join
  const attack=0.09+rng()*0.43
  const release=0.22+rng()*0.47
  const fadeIn=Math.min(0.23*length,0.55+rng()*0.99)
  const fadeOut=Math.min(0.26*length,0.8+rng()*1.58)
  const load=(rng()-0.5)*0.155
  let flutter=0
  for (let j=0;j<=n;j++) {
    const [x,y]=path[j]
    const p=path[Math.max(0,j-1)], q=path[Math.min(n,j+1)]
    const angle=Math.atan2(q[1]-p[1],q[0]-p[0])
    const cos=Math.cos(angle), sin=Math.sin(angle)
    const at = lengths[j], left = length-at
    const corner = j>0 && j<n ?
      1-clamp(((x-p[0])*(q[0]-x)+(y-p[1])*(q[1]-y))/
        Math.max(0.001,distance(p,path[j])*distance(q,path[j])),-1,1):0
    flutter=0.64*flutter+0.043*(rng()*2-1)
    const contact=1-attack*Math.exp(-at/fadeIn)-release*Math.exp(-left/fadeOut)
    const speed=(0.98+0.16*sin + 0.255*Math.sqrt(corner)+load+flutter)
    const force = dot ? 1.16+load : join ? 0.43+0.4*Math.abs(at/length-0.5) :
      clamp(contact*speed,0.24,1.45)
    const radius=width*0.5*clamp(mix(1,force,strength),0.19,1.54)
    const r1=radius*(1+(rng()-0.5)*strength*0.066)
    const r2=radius*(1+(rng()-0.5)*strength*0.066)
    top.push([x+sin*r1,y-cos*r1])
    bottom.push([x-sin*r2,y+cos*r2])
    if (!join && strength>0 && (corner>0.35 || (j===0 && attack<0.15 && !dot))) {
      // A slower turn leaves a small, rounder, darker patch at the vertex.
      const r = radius * Math.min(1,0.55+strength*0.32)
      deposits.push(Array.from({length:10},(_,k):Point=>
        [x+r*Math.cos(k*Math.PI/5),y+r*Math.sin(k*Math.PI/5)]))
    }
    if(j===0||j===n) {
      const cap=j===0?first:last
      for(let k=1;k<6;k++) {
        const theta = angle + (j===0 ? Math.PI/2 : -Math.PI/2) + k*Math.PI/6
        cap.push([x+radius*Math.cos(theta),y+radius*Math.sin(theta)])
      }
    }
  }
  return {outline:top.concat(last,bottom.reverse(),first),deposits}
}

// Only a subset of lower-case pen exits can flow into the next letter.
// Find the receiving point on the actual, already perturbed path.
function connection(a: Letter, b: Letter, probability:number):Point[]|undefined {
  if (!probability || b.mark.wordStart) return
  const left=a.mark.char, right=b.mark.char
  const doubled=left===right
  if (a.join>probability*(doubled?1.55:1)) return
  if(doubled && (left==='t'||left==='f')){
    const from=a.strokes[1].at(-1)!, to=b.strokes[1][0]
    return [from,[(from[0]+to[0])/2,(from[1]+to[1])/2-0.07],to]
  }
  if (!'acdehiklmnotu'.includes(left) || !'acdegilmnoprtu'.includes(right)) return
  const high=left==='o'
  if(high && !'imnrtu'.includes(right)) return
  const source=a.strokes['it'.includes(left)?0:a.strokes.length-1]
  let start=source.at(-1)!
  if (high) {
    const exit=a.tip(7.55,7.4)
    start=source.reduce((best,p)=>distance(p,exit)<distance(best,exit)?p:best)
  }
  const target=b.strokes[0]
  const entry='acdgo'.includes(right)?b.tip(0.3,4.7):
    b.tip(right==='t'?2:0.2,right==='e'?5.1:high?8.5:6.6)
  const end=target.reduce((best,p)=>distance(p,entry)<distance(best,entry)?p:best)
  const dx=end[0]-start[0],dy=end[1]-start[1]
  if (dx < 0.45 || dx>6.7 || (!high&&dy>0.2)) return
  const path=[start]
  const rise=high?0.6:0.22
  interpolate(path,[start[0]+dx*0.32,start[1]+rise],
    [end[0]-dx*0.18,end[1]-dy*0.38],end)
  return path
}

// A proof can show a subset of letters without changing their original row,
// neighbors or word rhythm. The preview and exports always draw the full page.
export function* write(page:Page,style:Settings,selection?:ReadonlySet<Mark>):Generator<Stroke> {
  const rgb = [1,3,5].map(i=>parseInt(style.color.slice(i,i+2),16))
  const strength = style.pressure/65
  const links = style.style==='classic'?0:style.links/100
  const tint = (tone:number)=>rgb.map(c=>Math.round(clamp(c+tone,0,255)))
  for (const index of page.rows.keys()) {
    const letters: (Letter|RegularLetter)[] = style.style==='natural'
      ? planRow(page,index,style) : regularRow(page,index,style)
    for (const [i,letter] of letters.entries()) {
      const {tone,weight,strokes,mark}=letter
      if (selection && !selection.has(mark)) continue
      const pen = random(style.variation ? mark.seed^0x76ff : 42)
      const next=letters[i+1]
      const bridge=next && connection(letter,next,links*Math.min(1,style.variation/65))
      if ('outlines' in letter) {
        for (const [j,outline] of letter.outlines.entries())
          yield {color:tint(letter.tones?.[j]??tone),outline}
      } else for (const path of strokes) {
        const cross = path.length>1 && Math.abs(path.at(-1)![1]-path[0][1])<0.8 &&
          Math.abs(path.at(-1)![0]-path[0][0])>2
        const pressure = strength*((pen()-0.5)*0.12-(cross?0.035:0))
        const {outline,deposits} = ribbon(path,weight*(1+pressure),strength,pen,false)
        yield {color:tint(tone-pressure*60),outline}
        for (const blob of deposits) yield {color:tint(tone-8*strength),outline:blob}
      }
      if (bridge) {
        const {outline}=ribbon(bridge,(weight+next.weight)*0.42,0.55+0.45*strength,pen,true)
        yield {color:tint(tone+18),outline}
      }
    }
  }
}

export function paint(ctx:CanvasRenderingContext2D,page:Page,style:Settings,paper:HTMLImageElement,scale:number) {
  ctx.setTransform(scale,0,0,scale,0,0)
  ctx.fillStyle='white'
  ctx.fillRect(0,0,sheet.width,sheet.height)
  ctx.drawImage(paper,...sheet.image)
  for (const {color,outline} of write(page,style)) {
    ctx.beginPath()
    for (const [x,y] of outline) ctx.lineTo(x,y)
    ctx.closePath()
    ctx.fillStyle='rgb('+color.join(',')+')'
    ctx.fill()
  }
}

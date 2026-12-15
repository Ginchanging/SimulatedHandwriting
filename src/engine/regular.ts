import { alphabet } from './alphabet.ts'
import { grids, random, type Page, type Settings } from './layout.ts'
import { skeleton, type Letter, type Point } from './motion.ts'
import { shapeFor, strokeLoad } from './lively.ts'

export type RegularLetter = Letter & { outlines: Point[][], tones?:number[] }

const zeroes = [
  '5.6 17.9 C-1.2 18.9 -1.7 0.3 4.6 0 C11.1 -0.3 11.9 17.8 5.2 18',
  '4.5 18 C-1.8 17.1 -1 0.1 5.2 0 C11.4 -0.1 11.5 18.6 4.2 17.9',
]
const bound = (x:number,limit:number)=>Math.min(limit,Math.max(-limit,x))

// A separate random stream keeps the original pen placement, pagination,
// and the other letters invariant when adding a new kind of detail.
function accents(char:string, width:number, pen:number, seed:number, amount:number, echo:number) {
  const rng = random(seed ^ Math.imul(pen+1,0x275fe37))
  const noise = () => (2*rng()-1)*amount
  const round = 'aeocdpgq0O'.includes(char) && pen===0
  const hook = 'gyj'.includes(char)
  const dot = 'ij'.includes(char) && pen===1
  const bar = 'ft'.includes(char) && pen===1
  const quote = /['"‘’“”]/.test(char)
  const sweep = 0.6*noise()+0.4*echo
  const depth = noise()
  const turn = noise()
  const h = /[0O]/.test(char)?18:10
  return (x:number,y:number,t:number):Point=>{
    let dx=0, dy=0
    if(round) {
      // Vary the width most at mid-height and keep the closure near the guide.
      const side=2*x/width-1
      const v=Math.max(0,Math.min(1,y/h))
      const middle=4*v*(1-v)
      dx = middle*(0.28*side*sweep + 0.17*depth*(2*v-1))
      dy = (1-side*side)*(0.21*turn*(2*v-1))
      if('o0O'.includes(char)) dx+=0.48*turn*Math.pow(2*t-1,4)
      if(char==='e') dy+=0.42*sweep*Math.max(0,1-3*t)
    }
    if(hook && y<0) {
      const end=Math.min(1, -y/7)
      dx += end*(0.78*sweep+0.3*turn)*t
      dy += end*(0.48*depth+0.36*echo+0.42*sweep*t*t)
    }
    if(char==='l') {
      dx+=0.36*sweep*t*t*t
      dy+=0.34*turn*(1-t)
    }
    if(char==='s') {
      dx+=0.29*sweep*Math.sin(2*Math.PI*t)
      dy+=0.27*depth*Math.sin(Math.PI*t)
    }
    if('nhm'.includes(char) && pen>0) {
      dx+=0.26*sweep*Math.sin(Math.PI*t)
      dy+=0.28*turn*Math.sin(Math.PI*t)
    }
    if(char==='f' && !pen) dx+=0.37*sweep*(1-t)*(1-t)
    if(dot) { dx+=0.24*depth; dy+=0.44*turn }
    if(bar) {
      dx+=0.23*turn+0.35*depth*(t-0.5)
      dy+=0.46*sweep+0.47*turn*(t-0.5)
    }
    if(quote || char===',') {
      dx+=0.31*sweep*t+0.19*depth*Math.sin(Math.PI*t)
      dy+=0.39*turn+0.36*depth*t
    }
    return [x+dx,y+dy]
  }
}

// Original round caps and pen profile. The refined hand uses a restrained
// pressure envelope at entry and exit without roughening the outline.
function contour(path:Point[], width:number, pressure:number, phase:number, refinement?:number, detail=0) {
  const upper:Point[]=[], lower:Point[]=[], head:Point[]=[], tail:Point[]=[]
  const n=path.length-1
  for(let j=0;j<=n;j++) {
    const [x,y]=path[j]
    const [x0,y0]=path[Math.max(0,j-1)]
    const [x1,y1]=path[Math.min(n,j+1)]
    const angle=Math.atan2(y1-y0,x1-x0)
    let radius:number
    if(refinement===undefined) {
      const taper=n<3 ? 1.28 : 1-0.16*Math.exp(-j)-0.25*Math.exp(j-n)
      radius=width*0.5*taper*(1+0.057*Math.sin(angle)+pressure*Math.sin(phase+j*0.43))
    } else {
      const contact=0.067*Math.sin(angle)+0.025*Math.sin(phase+j*0.35)
      const entry=(0.15+0.04*Math.cos(phase))*Math.exp(-j*0.88)
      const exit=(0.29+0.06*Math.sin(phase))*Math.exp((j-n)*0.78)
      const profile=n<3?1.22:(1+bound(contact,0.08))*(1-entry-exit)
      radius=width*0.5*(1+refinement*(profile-1))
      if(detail && n>=3) {
        const corner=1-Math.cos(Math.atan2(y-y0,x-x0)-Math.atan2(y1-y,x1-x))
        const turn=j>0 && j<n ? Math.min(1,corner*3) : 0
        radius*=1+detail*(0.065*turn+0.028*Math.sin(angle)-0.13*Math.exp((j-n)*0.82))
      }
    }
    const dx=radius*Math.sin(angle), dy=-radius*Math.cos(angle)
    upper.push([x+dx,y+dy])
    lower.push([x-dx,y-dy])
    if(j===0 || j===n) {
      const cap=j===0?head:tail
      for(let k=1;k<6;k++) {
        const theta=angle+(j===0?Math.PI/2:-Math.PI/2)+k*Math.PI/6
        cap.push([x+radius*Math.cos(theta),y+radius*Math.sin(theta)])
      }
    }
  }
  return upper.concat(tail,lower.reverse(),head)
}

export function regularRow(page:Page,index:number,style:Settings):RegularLetter[] {
  const row=page.rows[index]
  const [top,mid,base,bottom]=grids[page.template][index]
  const amount=style.variation/65
  const refined=style.style!=='classic'
  const strength=style.style==='lively'?style.shapeStrength/60:0
  const force=refined?style.pressure/65:1
  const h=Math.min((base-mid)*0.94*style.size/100,(base-top-1.55)/1.9,(bottom-base-1.05)/0.84)
  const phase=random(row.marks[0]?.seed||0)()*Math.PI*2
  const letters:RegularLetter[]=[]
  let run=0
  for(const [i,mark] of row.marks.entries()) {
    const {char,seed}=mark
    const rng=random(seed)
    const noise=()=>(rng()*2-1)*amount
    const [width,...forms]=alphabet[char]
    const flow=mark.flow
    const curve=Math.sin((flow?.origin??mark.x)/32+phase)*amount
    const pick=rng()
    let form=pick<0.43*Math.min(1,amount)?forms.length-1:0
    const previous=letters[i-1]
    run=!mark.wordStart && previous?.mark.char===char ? run+1 : 0
    const paired=run>0 || (row.marks[i+1]?.char===char && !row.marks[i+1].wordStart)
    const echo=paired?(run%2?-1:1)*amount:0
    if(refined && amount>0) {
      if(char==='0') {
        forms.push(...zeroes)
        form=Math.floor(pick*forms.length)
      }
      if(run && forms.length>1 && previous.form===form) form=(form+1)%forms.length
    }
    const penShape=strength?shapeFor(row.marks,i,previous?.form,width,amount,strength,forms[form]):undefined
    if(penShape) form=penShape.form
    // Replace part of the isolated per-letter movement with the phrase's
    // movement. Keep all original RNG draws, even at full rhythm.
    const blend=Math.min(1,flow?.strength??0)
    const originalTilt=style.slant+curve*0.8+mark.rhythm+noise()*1.18
    const tilt=flow?style.slant+bound((originalTilt-style.slant)*(1-0.69*blend)+
      flow.lean*flow.strength,3):originalTilt
    const slope=Math.tan(tilt*Math.PI/180)
    const rise=0.021*noise()
    const height=h*(refined?1+bound(0.012*mark.rhythm+rise+0.008*curve,0.025*amount):
      1+0.012*mark.rhythm+rise+0.008*curve)
    const baseNoise=noise()*0.26
    const originalBase=refined?base-0.32+bound(curve*0.22+0.14*mark.rhythm+baseNoise,0.4*amount):
      base-0.32+curve*0.22+0.14*mark.rhythm+baseNoise
    const baseline=flow?base-0.32+bound((originalBase-base+0.32)*(1-0.6*blend)+
      flow.lift*flow.strength,0.55+0.24*Math.max(0,flow.strength-1)):originalBase
    const turn=noise()*0.019+0.009*mark.rhythm
    const wobble=refined && char==='0'?0.36:1
    const sway=noise()*0.2*wobble,stretch=noise()*0.24*wobble
    const variation=noise()*0.045
    const weight=style.weight*(row.heading?1.085:1)*(refined?
      1+force*(0.034*mark.rhythm+variation):1+0.034*mark.rhythm+variation)
    const tone=4*mark.rhythm+noise()*5
    const tip=(x:number,y:number):Point=>[mark.x+x*0.735*mark.scale+y*(height/10)*slope,baseline-y*height/10]
    const outlines:Point[][]=[]
    const tones=penShape?[] as number[]:undefined
    const strokes=skeleton(penShape?.path??forms[form]).map((path,pen)=>{
      const phi=rng()*Math.PI*2
      const xBias=noise()*0.105,yBias=noise()*0.12
      const detail=refined?accents(char,width,pen,seed,amount,echo):null
      const edge=refined?Math.max(0.86,weight*0.77):0.86
      const shape=path.map((point,j):Point=>{
        const t=j/(path.length-1)
        const adjusted=detail?detail(...point,t):point
        const [x,y]=penShape?penShape.transform(...adjusted,pen,t):adjusted
        const drift=Math.sin(j*0.43+phi)
        const u=x*0.735*mark.scale+y*(height/10)*slope+xBias+
          sway*Math.sin(y*0.37)+drift*amount*0.068
        const v=y*height/10+(x-width/2)*turn+stretch*Math.sin(x*0.58)+yBias+
          amount*0.058*Math.cos(j*0.49+phi)
        return [mark.x+u,Math.max(top+edge,Math.min(bottom-edge,baseline-v))]
      })
      const w=weight*(1+noise()*0.025*force)
      const contact=Math.min(1.5,strength*force)
      const load=contact?strokeLoad(shape,amount?phi:0,contact):0
      tones?.push(tone-75*load)
      outlines.push(contour(shape,w*(1+load),amount*0.055,amount?phi:0,refined?force:undefined,contact))
      return shape
    })
    letters.push({mark,form,tip,weight,tone,baseline,height,strokes,outlines,tones,join:random(seed^0x9249)()})
  }
  return letters
}

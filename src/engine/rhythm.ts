import type { Row, Settings } from './layout.ts'
import { random } from './random.ts'

// All coordinates are in PDF points, except lean (degrees). Keep the original
// x so changes to word spacing don't change the shape of an existing glyph.
export type FlowPosition = { origin: number, strength: number, lean: number, lift: number }
type Rng = () => number
const sample = (rng:Rng) => 2*rng()-1
const limit = (n:number,bound:number) => Math.max(-bound,Math.min(bound,n))
const ease = (p:number) => p*p*(3-2*p)

// A smooth signal with irregularly spaced knots. Called in reading order,
// independent of which page is being previewed or exported.
function signal(rng:Rng, min:number, max:number) {
  let a=0, b=sample(rng), start=0, end=0
  return (position:number)=>{
    while (position>=end) {
      a=b
      b=sample(rng)
      start=end
      end+=min+Math.floor(rng()*(max-min+1))
    }
    return a+(b-a)*ease((position-start)/(end-start))
  }
}

// Three to six anchors, with nonuniform distances between them. Short rows
// use only the beginning of the curve, so isolated words stay level.
function baseline(rng:Rng,width:number) {
  const count=3+Math.floor(rng()*4)
  const y=Array.from({length:count},()=>sample(rng))
  const x=y.map((_,i)=>width*(i+(i===0||i===count-1?0:0.25*sample(rng)))/(count-1))
  let i=0
  return (at:number)=>{
    while (i<count-2 && at>x[i+1]) i++
    const p=Math.min(1,Math.max(0,(at-x[i])/(x[i+1]-x[i])))
    return y[i]+(y[i+1]-y[i])*ease(p)
  }
}

function pairGap(pair:string) {
  if (/^(ll|tt|ff|oo|ri)$/.test(pair)) return 0.032
  if (/^(th|[TVWY][aeou]|[rvw][aoe]|[oec][.,])$/.test(pair)) return -0.035
  return 0
}

// Distribute the surplus after wrapping. On a crowded line, return the
// extra space between words first, then the positive letter adjustments.
function fit(row:Row,deltas:number[],right:number) {
  const marks=row.marks
  const last=marks[marks.length-1]
  const room=Math.max(0,right-last.x-last.advance)*(row.heading?2:1)
  let extra=deltas.reduce((sum,d)=>sum+d,0)
  for (const spaces of [true,false]) {
    if (extra<=room) break
    const added=deltas.reduce((sum,d,i)=>sum+(marks[i].wordStart===spaces?Math.max(0,d):0),0)
    if (!added) continue
    const fraction=Math.min(1,(extra-room)/added)
    for(let i=1;i<marks.length;i++) {
      if(marks[i].wordStart===spaces && deltas[i]>0) deltas[i]*=1-fraction
    }
    extra-=fraction*added
  }
  let shift=row.heading?-extra/2:0
  for(const [i,mark] of marks.entries()) {
    shift+=deltas[i]
    if(i && !mark.wordStart) marks[i-1].advance+=deltas[i]
    mark.x+=shift
  }
}

// Keep the original wrap points and glyph widths. A short word gets a
// little air when possible, and the last gap never absorbs the whole change.
export function setMargins(row:Row,settings:Settings,right:number) {
  const m=row.marks
  if(row.heading || !m.length) return
  const rng=random(m[0].seed^0x53cfe730)
  const authentic=settings.style==='authentic'
  const amount=Math.min(1.4,settings.rhythmStrength/60)*Math.min(1,settings.shapeStrength/60)
  const start=(row.indent?(authentic?1.65:0.54):(authentic?2.25:1.35))*sample(rng)*amount
  const reserve=(authentic?1.8+5.2*rng():1.2+3.7*rng())*amount
  const last=m[m.length-1]
  const room=right-last.x-last.advance
  const words=[0]
  for(let i=1;i<m.length;i++) if(m[i].wordStart) words.push(i)
  const spaces=words.slice(1).map((i,k)=>{
    const short=i-words[k]<=3 || (words[k+2]??m.length)-i<=3
    const width=m[i].x-m[i-1].x-m[i-1].advance
    const punct=authentic && /[.,;:!?]/.test(m[i-1].char) ? width*0.09*amount : 0
    const shortBonus=short?width*(authentic?0.015:0.054)*amount:0
    return {i,width,extra:shortBonus+punct}
  })
  const total=spaces.reduce((n,s)=>n+s.extra,0)
  const available=Math.max(0,room-reserve-start)
  const growth=total>0?Math.min(1,available/total):0
  const widths=spaces.reduce((n,s)=>n+s.width,0)
  const tighten=widths?Math.min((authentic?0.12:0.09)*amount,Math.max(0,start+reserve-room)/widths):0
  let offset=Math.min(start,room+widths*tighten-total*growth)
  if(authentic && !row.indent) offset=Math.max(-2.1,offset)
  let next=0
  for(let i=0;i<m.length;i++) {
    const gap=spaces[next]
    if(gap?.i===i) {
      offset+=growth*gap.extra-tighten*gap.width
      next++
    }
    m[i].x+=offset
  }
}

export function createFlow(seed:number,settings:Settings,left:number,right:number) {
  const paragraphs=random(seed^0x15ebbe)
  const lineLean=signal(random(seed^0x3c561a),2,5)
  const lineLift=signal(random(seed^0x760736),2,5)
  const lineGap=signal(random(seed^0x591e78),2,5)
  let line=0, paragraphLean=0, paragraphGap=0
  return (row:Row,first:boolean)=>{
    const {marks,heading}=row
    if(!marks.length) return
    if(first && !heading) {
      paragraphLean=sample(paragraphs)
      paragraphGap=sample(paragraphs)
    }
    const strength=settings.rhythmStrength/60*(heading?0.5:1)
    const rng=random(marks[0].seed^0x48de79)
    const wave=baseline(rng,right-left)
    const lean=signal(rng,2,4), lift=signal(rng,2,4), gap=signal(rng,2,4)
    const reset=first && !heading ? 0.65 : 1
    const tilt=reset*(0.5*paragraphLean+0.7*lineLean(line))
    const offset=reset*(0.21*lineLift(line)+0.04*sample(rng))
    const loosen=reset*(0.42*paragraphGap+0.58*lineGap(line))
    const deltas=[0]
    let word=-1, wordLean=0, wordLift=0, wordGap=0
    let totalLift=0
    for (const [i,mark] of marks.entries()) {
      if(!i || mark.wordStart) {
        word++
        wordLean=1.2*lean(word)
        wordLift=0.16*lift(word)+0.055*sample(rng)
        wordGap=gap(word)
      }
      mark.flow={origin:mark.x,strength,lean:tilt+wordLean,
        lift:offset+0.25*wave(mark.x-marks[0].x)+wordLift}
      totalLift+=mark.flow.lift
      if(!i) continue
      const prev=marks[i-1]
      if(mark.wordStart) {
        const space=mark.x-prev.x-prev.advance
        const punctuation=/[.,;:!?]/.test(prev.char)?0.065:0
        const expand=settings.style==='authentic'
          ? 0.03+0.025*loosen+0.055*wordGap+0.03*sample(rng)+punctuation
          : 0.085+0.063*loosen+0.158*wordGap+0.09*sample(rng)+punctuation
        deltas.push(space*strength*expand)
      } else {
        const bearing=(/[ilIjt]/.test(prev.char)?3.95:3.6)*0.735*prev.scale
        const delta=0.025*loosen+0.043*wordGap+pairGap(prev.char+mark.char)
        deltas.push(bearing*limit(delta*strength,0.06))
      }
    }
    // Keep the row aligned even if all local movements lean the same way.
    // Move the curve as a whole instead of flattening individual extrema.
    const mean=totalLift/marks.length
    const correction=mean-limit(mean,0.20)
    if(correction) for(const mark of marks) mark.flow!.lift-=correction
    fit(row,deltas,right)
    if(!heading) line++
  }
}

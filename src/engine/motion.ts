import { alphabet } from './alphabet.ts'
import { movements } from './forms.ts'
import { grids, random, type Mark, type Page, type Settings } from './layout.ts'

export type Point = [number, number]
export type Letter = {
  mark: Mark, form: number, tip: (x:number,y:number)=>Point,
  weight: number, tone: number, baseline: number, height: number,
  strokes: Point[][], join: number
}

type Command = { op:string, points:Point[] }
const cache = new Map<string,Command[][]>()
function parse(form:string) {
  const known = cache.get(form)
  if (known) return known
  const paths = form.split('/').map(path=>{
    const tokens = path.split(' ')
    const segments:Command[] = []
    let at=0
    while(at<tokens.length) {
      const op = at===0 ? 'M' : tokens[at][0]
      if (op!=='M') tokens[at] = tokens[at].slice(1)
      const count = op==='C'?3:op==='Q'?2:1
      const points:Point[]=[]
      for (let i=0;i<count;i++) points.push([Number(tokens[at++]),Number(tokens[at++])])
      segments.push({op,points})
    }
    return segments
  })
  cache.set(form,paths)
  return paths
}

export function interpolate(out:Point[], [a,b]:Point, [c,d]:Point, [e,f]:Point, op='C', step=op==='L'?0.74:0.51) {
  const [x,y]=out[out.length-1]
  const span = Math.hypot(x-a,y-b)+Math.hypot(a-c,b-d)+Math.hypot(c-e,d-f)
  const steps = Math.max(1,Math.ceil(span/step))
  for (let j=1;j<=steps;j++){
    const t=j/steps, s=1-t
    const value = (p:number,u:number,v:number,w:number) =>
      op==='L'?s*p+t*u:op==='Q'?s*s*p+2*t*s*u+t*t*v:s*s*s*p+3*s*s*t*u+3*s*t*t*v+t*t*t*w
    out.push([value(x,a,c,e),value(y,b,d,f)])
  }
}

// Both regular hands share the original path sampling grid. Cache only the
// skeleton, never a finished letter or the per-occurrence perturbations.
const skeletons = new Map<string,Point[][]>()
export function skeleton(form:string) {
  const cached=skeletons.get(form)
  if (cached) return cached
  const strokes=parse(form).map(path=>{
    const points=[path[0].points[0]]
    for (const {op,points:controls} of path.slice(1)) {
      const [a,b=a,c=b]=controls
      interpolate(points,a,b,c,op,op==='L'?1.8:1.05)
    }
    return points
  })
  skeletons.set(form,strokes)
  return strokes
}

const mix = (a:number,b:number,t:number)=>a+(b-a)*t
function drift(seed:number) {
  const rng = random(seed)
  const values = Array.from({length:60},()=>rng()*2-1)
  return (t:number)=>{
    const i=Math.floor(t)
    const k=t-i
    return mix(values[i],values[i+1],k*k*(3-2*k))
  }
}

function chooseForm(char:string, previous:Letter|undefined, rand:()=>number, amount:number) {
  const count = movements[char].length
  if (count===1 || rand()>amount) return 0
  // Avoid reusing the same movement across a double letter, even in numbers.
  if (previous?.mark.char===char) return (previous.form+1+Math.floor(rand()*(count-1)))%count
  return Math.floor(rand()*count)
}

// Vertical movement is coordinated across the line, word and letter. The
// ascender and descender have their own length, independent of x-height.
export function planRow(page:Page,index:number,style:Settings):Letter[] {
  const row = page.rows[index]
  if (!row.marks.length) return []
  const [top,mid,base,bottom]=grids[page.template][index]
  const lineSeed = row.marks[0].seed
  const wave = drift(lineSeed ^ 0xe46b0)
  const lean = drift(lineSeed ^ 0x83cb)
  const amount = style.variation/65
  const xh = (base-mid)*0.92*style.size/100
  const result: Letter[] = []
  let wordLift=0, wordLean=0, wordPitch=0, lastLift=0
  for (const [i,mark] of row.marks.entries()) {
    const {char,seed,rhythm} = mark
    const rng = random(seed ^ 0x347abc)
    const noise = () => (2*rng()-1)*amount
    const previous = mark.wordStart?undefined:result[i-1]
    const next = row.marks[i+1]?.wordStart?'':row.marks[i+1]?.char||''
    const form = chooseForm(char,previous,random(seed),amount)
    if (!previous) {
      wordLift=noise()*0.39
      wordLean=noise()*1.7
      wordPitch=noise()*0.039
      lastLift=0
    }
    const beat = wave(mark.x/24+17)*amount
    lastLift=0.27*lastLift+noise()*0.37
    const baseline=base-0.25 + (wave(mark.x/53)*0.68*amount + beat*0.32 + wordLift+lastLift)*style.size/100
    const repeat = previous?.mark.char===char
    const height = xh*(1+wordPitch+0.03*beat+noise()*0.063)
    const upper = Math.min(baseline-top-1.08,xh*(1.78+0.095*noise()+0.054*beat+wordPitch))
    const lower = Math.min(bottom-baseline-1.09,xh*(0.81+0.105*noise()+0.05*rhythm))
    const angle = style.slant+lean(mark.x/45)*amount*1.9+wordLean+noise()*2.65
    const slope = Math.tan(angle*Math.PI/180)
    const bend = noise()*0.43
    const twist = noise()*0.32
    const width = alphabet[char][0]
    const roll = noise()*0.071+0.029*beat
    const isQuote = /['"“”‘’]/.test(char)
    const widthScale = 0.735*mark.scale
    const shuffle = noise()*0.12 - (isQuote && previous ? 0.5*widthScale : 0)
    const tHeight = char==='t'?noise()*0.85:0
    const dot = noise()*0.75
    const force = (style.pressure/65)
    const tone = 5*rhythm+noise()*6 + beat*3
    const weight = style.weight*(row.heading?1.065:1)*(1+force*(0.065*rhythm+0.087*noise()+0.043*beat))
    const tip = (x:number,y:number):Point=>{
      const yy=y<0 ? lower*y/8 : y<=10 ? height*y/10 : mix(height,upper+tHeight,(y-10)/8)
      const lateral = bend*(y/10)*(1-y/17)*2 + twist*(x-width/2)*y/95
      const px = mark.x+shuffle + widthScale*x + slope*yy + lateral
      const py = baseline-yy + (x-width/2)*roll
      return [px,py]
    }
    const strokes = parse(movements[char][form]).map((path,pen)=>{
      const isDot = /[ij]/.test(char)&&pen===1
      const bar = /[ft]/.test(char)&&pen===1
      const strokeShiftX = noise()*0.095 + (isDot?dot*0.85:0)
      const strokeShiftY = noise()*0.145 + (bar?noise()*0.82:0) + (isDot||isQuote?dot:0)
      const lift = (next && /[aeinorstul]/.test(next) ? 0.24 : 0)*Math.min(1,amount)
      const widen = (repeat?1.18:1)*(isQuote?1.7:1)
      const out:Point[]=[]
      for (const [j,cmd] of path.entries()) {
        const coords = cmd.points.map(([x,y],k):Point=>{
          const control = k<cmd.points.length-1
          const jitter = (control ? 0.71 : 0.31)*widen
          const end = !control && j===path.length-1 && y<3 && x>width*0.62
          const u=x+noise()*jitter+strokeShiftX+(end?lift:0)
          const v=y+noise()*jitter+strokeShiftY+(end?lift:0)
          return tip(u,v)
        })
        const [a,b=a,c=b]=coords
        if(cmd.op==='M') out.push(a)
        else interpolate(out,a,b,c,cmd.op)
      }
      // Small lateral deviations of long unbroken strokes. Keep the endpoints.
      const flex = noise()*0.16, flexY=noise()*0.10
      const length = out.length-1
      let prev = out[0]
      for (let j=1;j<length;j++){
        const t=j/length
        // A pen rounds sharp vertices while reversing direction. Soften each
        // junction once, with the original neighbors to avoid a forward bias.
        const [x,y] = out[j], tail=out[j+1]
        const ease = /[wvWVM]/.test(char)?0.31:0.18
        const shift = 4*t*(1-t)
        out[j]=[x+ease*(prev[0]+tail[0]-2*x)+shift*flex,
          y+ease*(prev[1]+tail[1]-2*y)+shift*flexY]
        prev=[x,y]
      }
      return out
    })
    // Reserve space for the nib, including pressure at a corner. Compress
    // only the overhanging part, so neither a loop nor a tail gets cut flat.
    const edge = Math.max(0.7,weight*0.54*(1+0.4*force))
    let minY=baseline, maxY=baseline
    for(const stroke of strokes) for(const [,y] of stroke) {
      minY=Math.min(minY,y)
      maxY=Math.max(maxY,y)
    }
    if (minY<top+edge || maxY>bottom-edge) {
      const anchor=baseline-height*0.72
      const upperRatio=Math.min(1,(anchor-top-edge)/Math.max(0.01,anchor-minY))
      const lowerRatio=Math.min(1,(bottom-edge-baseline)/Math.max(0.01,maxY-baseline))
      for(const stroke of strokes) for(const p of stroke) {
        if(p[1]<anchor) p[1]=mix(anchor,p[1],upperRatio)
        if(p[1]>baseline) p[1]=mix(baseline,p[1],lowerRatio)
      }
    }
    result.push({mark,form,tip,strokes,weight,tone,baseline,height,join:random(seed^0x9249)()})
  }
  return result
}

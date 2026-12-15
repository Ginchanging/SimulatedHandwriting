import {random} from './random.ts'
import {livelyForms} from './livelyForms.ts'
import type {Mark} from './layout.ts'
import type {Point} from './motion.ts'

const isLetter=(char:string)=>/[a-zA-Z]/.test(char)

// The entry angle and exit length depend on the letters on either side. Use a
// separate sequence so changing one shape cannot move the rest of the page.
export function shapeFor(marks:Mark[],i:number,previousForm:number|undefined,
  width:number,amount:number,strength:number,oldPath:string) {
  const mark=marks[i], char=mark.char
  const prev=mark.wordStart?'':marks[i-1]?.char??''
  const next=marks[i+1]?.wordStart?'':marks[i+1]?.char??''
  const following=marks[i+2]?.wordStart?'':marks[i+2]?.char??''
  const pair=char+next, before=prev+char
  const rng=random(amount?mark.seed^0x2ab530d:0)
  const noise=()=>(rng()*2-1)*Math.min(1.15,amount)
  const start=!isLetter(prev), final=!isLetter(next)
  const narrow=/[ilftj]/.test(next)
  const cluster=/^(th|ti|in|ng|io|on|ll|ff|ee|oo|gg)$/.test(pair)
  const lead=pair+following
  const ending=lead==='ing'||lead==='tio'||(before==='ti' && next==='o')
  const bank=livelyForms[char]
  const context=(prev.charCodeAt(0)||0)*7+(next.charCodeAt(0)||0)*11+(final?3:0)
  let form=bank.indexOf(oldPath)
  // A stable preferred form for a letter pair, with occasional alternatives.
  if(form<0 || (amount>0 && rng()<strength)) {
    form=rng()<0.29?context%bank.length:Math.floor(rng()*bank.length)
  }
  if(amount && prev===char && form===previousForm && bank.length>1) {
    form=(form+1+Math.floor(rng()*(bank.length-1)))%bank.length
  }
  const path=bank[form]
  const s=Math.min(1.22,strength)
  const upper=char==='t'?0.49:0.33
  const rise=1-s*(upper+0.103*noise()+(cluster?0.022:0))
  const drop=1-s*(0.20+0.044*noise())
  const entry=(start?0.12:-0.08)+0.13*noise()
  const exit=(final?0.34:narrow?-0.17:0.10)+0.15*noise()
  const turn=(cluster?0.23:-0.07)+(ending?0.18:0)+0.23*noise()
  const swing=0.21*noise()
  const rounded='abcdeghmnopqrsu'.includes(char)
  const high='bdfhklt'.includes(char)
  const low='gjpqy'.includes(char)
  const flick='acdegklrstuy'.includes(char)
  const last=path.split('/').length-1
  function transform(x:number,y:number,pen:number,t:number):Point {
    if(high && y>10) y=10+(y-10)*rise
    if(low && y<0) y*=drop
    if('ij'.includes(char)&&pen===1) y-=s*0.65
    if(rounded) x+=(x-width/2)*0.029*s
    if(pen===0 && 'acegnostu'.includes(char)) {
      y+=s*entry*(1-t)**3
    }
    if(flick && pen===(char==='t'?0:last)) {
      x+=s*exit*t**4
      y+=s*turn*t**4
    }
    if(char==='e' && t<0.35) y+=s*(0.18+swing)*Math.sin(t/0.35*Math.PI)
    if(char==='g' && pen===1 && final) x+=0.33*s*Math.min(1,Math.max(0,-y/6))
    if(char==='w'||char==='v') y+=s*swing*Math.sin(x*0.55)
    return [x,y]
  }
  return {form,path,transform}
}

// Apply the same pressure adjustment to width and tone. A heavy stroke
// darkens slightly, while an independent cross stroke stays finer.
export function strokeLoad(path:Point[],phase:number,strength:number) {
  const [u,v]=path[0], [x,y]=path[path.length-1]
  const horizontal=Math.abs(y-v)<1 && Math.abs(x-u)>1.9
  const vertical=Math.abs(x-u)<1.4 && Math.abs(y-v)>4
  const dot=path.length<=2 && Math.hypot(x-u,y-v)<1.2
  return strength*((horizontal?-0.092:vertical?0.039:dot?-0.036:0)+0.025*Math.sin(phase))
}

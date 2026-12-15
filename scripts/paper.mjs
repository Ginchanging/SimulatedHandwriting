import {createCanvas} from '@napi-rs/canvas'
import {writeFile} from 'node:fs/promises'
import {grids,sheet} from '../src/engine/paper.ts'

// Only geometric primitives are used so a fresh checkout can reproduce the
// background regardless of which fonts are installed.
for(const [i,name] of ['first','continuation'].entries()) {
  const canvas=createCanvas(sheet.width*4,sheet.height*4)
  const ctx=canvas.getContext('2d')
  ctx.scale(4,4)
  ctx.fillStyle='#fffefa'
  ctx.fillRect(0,0,sheet.width,sheet.height)
  function line(x,y,end,color,weight,dashed=false) {
    ctx.strokeStyle=color
    ctx.lineWidth=weight
    ctx.setLineDash(dashed?[2.5,2.5]:[])
    ctx.beginPath()
    ctx.moveTo(x,y)
    ctx.lineTo(end,y)
    ctx.stroke()
  }
  // A small open-book motif and a blank date field.
  ctx.strokeStyle='#387566'
  ctx.lineWidth=1.2
  for (const d of [-1,1]) {
    ctx.beginPath()
    ctx.moveTo(69,57)
    ctx.quadraticCurveTo(69+4*d,54,69+10*d,55)
    ctx.lineTo(69+10*d,65)
    ctx.quadraticCurveTo(69+4*d,64,69,67)
    ctx.closePath()
    ctx.stroke()
  }
  line(89,65,212,'#94b5aa',0.65)
  for(const x of [427,469,505]) line(x,65,x+30,'#94b5aa',0.65)
  for(const [top,mid,base,bottom] of grids[i]){
    line(55,top,540,'#aac2bb',0.55)
    line(55,mid,540,'#bed1cc',0.44,true)
    line(55,base,540,'#8daea6',0.56)
    line(55,bottom,540,'#aac2bb',0.55)
  }
  line(55,804,540,'#d6e1db',0.5)
  await writeFile('src/assets/'+name+'.jpg',await canvas.encode('jpeg',93))
}

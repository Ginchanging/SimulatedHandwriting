import {createCanvas,loadImage} from '@napi-rs/canvas'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {example} from '../src/example.ts'
import {layout,sheet} from '../src/engine/layout.ts'
import {paint} from '../src/engine/ink.ts'
import {makePDF} from '../src/engine/pdf.ts'

const raw=await Promise.all(['first','continuation'].map(name=>readFile('src/assets/'+name+'.jpg')))
const {pages,missing}=layout(example)
if(missing.length) throw new Error('Unsupported characters in demo')
const canvas=createCanvas(sheet.width*2,sheet.height*2)
paint(canvas.getContext('2d'),pages[0],example.settings,await loadImage(raw[0]),2)
await mkdir('examples',{recursive:true})
await writeFile('examples/preview.png',await canvas.encode('png'))
await writeFile('examples/notebook.pdf',await makePDF(pages,example.settings,raw,true))
console.log('Generated practice pages:',pages.length)

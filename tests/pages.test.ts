import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PDFDocument} from 'pdf-lib'
import {example} from '../src/example.ts'
import {layout,styleNames,styleDefaults,presets,grids,left,right,type Style} from '../src/engine/layout.ts'
import {write} from '../src/engine/ink.ts'
import {makePDF} from '../src/engine/pdf.ts'

test('preserve a centered title, punctuation and paragraphs on all sheets',async()=>{
  const paper=await Promise.all(['first','continuation'].map(n=>readFile('src/assets/'+n+'.jpg')))
  for(const preset of Object.values(presets)){
    const settings={...example.settings,...preset}
    const {pages,missing}=layout({...example,settings})
    assert.deepEqual(missing,[])
    const rows=pages.flatMap(p=>p.rows)
    assert.equal(rows[0].text,example.title)
    const title=rows[0].marks
    assert.ok(Math.abs(title[0].x+title.at(-1)!.x+title.at(-1)!.advance-left-right)<3)
    assert.equal(rows.slice(1).map(r=>r.text).join(' '),example.body.replaceAll('\n',' '))
    assert.equal(rows.filter(r=>r.indent).length,example.body.split('\n').length)
    const pdf=await PDFDocument.load(await makePDF(pages,settings,paper,true))
    assert.equal(pdf.getPageCount(),preset.size===80?2:3)
  }
})

test('preserve intentional empty lines and report unsupported input',()=>{
  const {pages,missing}=layout({...example,title:'',body:'Words\r\n\r\n🌿'})
  assert.deepEqual(pages[0].rows.map(r=>r.text),['Words','','?'])
  assert.deepEqual(missing,['🌿'])
})

for(const style of Object.keys(styleNames) as Style[]) test(style+' respects the ruling and is reproducible',()=>{
  for(const slant of [0,15]){
    const settings={...styleDefaults(style),variation:100,size:112,slant,weight:1.65,pressure:100}
    const {pages}=layout({...example,settings})
    for(const page of pages) for (const {outline} of write(page,settings)) {
      const row=grids[page.template].find(([t,,,b])=>outline[0][1]>=t-0.25&&outline[0][1]<=b+0.25)
      assert.ok(row && outline.length>3)
      for(const [x,y] of outline) assert.ok(x>=54&&x<=526&&y>=row[0]-0.25&&y<=row[3]+0.25)
    }
    const render=(seed:number)=>[...write(layout({...example,title:'',body:'Little letters, green trees.',seed,settings}).pages[0],settings)]
    assert.deepEqual(render(12),render(12))
    assert.notDeepEqual(render(12),render(81))
  }
})

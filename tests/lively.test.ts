import {test} from 'node:test'
import assert from 'node:assert/strict'
import {example} from '../src/example.ts'
import {layout, left, right, presets, styleDefaults, type Settings} from '../src/engine/layout.ts'
import {livelyForms} from '../src/engine/livelyForms.ts'
import {regularRow, type RegularLetter} from '../src/engine/regular.ts'
import {skeleton} from '../src/engine/motion.ts'
import {write} from '../src/engine/ink.ts'

const livelyDefaults = styleDefaults('lively')

function sample(body:string, settings:Settings) {
  const {pages}=layout({title:'',body,seed:3546,settings})
  return pages.flatMap(p=>p.rows.flatMap((_,i)=>regularRow(p,i,settings)))
}

const median=(a:number[])=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)]
const extent=(g:RegularLetter)=>g.outlines.flat().map(([,y])=>y)
const height=(g:RegularLetter)=>Math.max(...extent(g))-Math.min(...extent(g))
const depth=(g:RegularLetter)=>Math.max(...extent(g))-g.baseline

test('the variant bank has distinct, drawable centerlines for every Latin letter and digit',()=>{
  for(const c of 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'){
    const paths=new Set(livelyForms[c].map(path=>JSON.stringify(skeleton(path))))
    const frequent='etaoinshrdlucmfwgybp'.includes(c)
    assert.ok(paths.size>=(frequent?4:/\d/.test(c)?2:3),c)
    if(frequent) assert.ok(paths.size<=6,c)
  }
  for(const [c,forms] of Object.entries(livelyForms)) for(const form of forms) {
    const strokes=skeleton(form)
    assert.ok(strokes.length && strokes.every(path=>path.length>=2 && path.flat().every(Number.isFinite)),c)
  }
})

test('shape at zero reproduces every v4 mark, outline, link and ink color',()=>{
  assert.equal(livelyDefaults.style,'lively')
  assert.equal(livelyDefaults.shapeStrength,60)
  for(const preset of Object.values(presets)) {
    const settings={...livelyDefaults,...preset,links:36,pressure:71,shapeStrength:0}
    const old={...settings,style:'flow' as const}
    const draft=layout({...example,settings})
    const v4=layout({...example,settings:old})
    assert.deepEqual(draft,v4)
    for(const [i,page] of draft.pages.entries())
      assert.deepEqual([...write(page,settings)],[...write(v4.pages[i],old)])
  }
})

test('visible ascenders and descenders are in proportion to the body of the word',()=>{
  const text='the to go yellow '.repeat(56)
  for(const preset of Object.values(presets)) {
    const settings={...livelyDefaults,...preset}
    const letters=sample(text,settings)
    const v4=sample(text,{...settings,style:'flow'})
    const ratios=(pair:string)=>letters.flatMap((g,i)=>g.mark.char+letters[i+1]?.mark.char===pair &&
      !letters[i+1].mark.wordStart?[height(g)/height(letters[i+1])]:[])
    for(const [pair,lo,hi] of [['he',1.35,1.55],['to',1.15,1.35],['lo',1.35,1.55]] as const) {
      const values=ratios(pair)
      assert.equal(values.length,56)
      const typical=median(values)
      assert.ok(typical>=lo && typical<=hi,pair+' '+typical)
    }
    for(const c of 'gy') {
      const typical=(row:RegularLetter[])=>median(row.filter(g=>g.mark.char===c).map(depth))
      const reduction=1-typical(letters)/typical(v4)
      assert.ok(reduction>=0.15 && reduction<=0.25,c+' '+reduction)
    }
  }
})

test('doubled glyphs alternate and the crossbar receives less ink than the stem',()=>{
  const letters=sample('ll oo ee gg ff ss 0000 '.repeat(12),livelyDefaults)
  let pairs=0
  for(const [i,g] of letters.entries()) if(i && !g.mark.wordStart) {
    assert.notEqual(g.form,letters[i-1].form)
    pairs++
  }
  assert.equal(pairs,108)
  const bars=sample('t '.repeat(48),livelyDefaults)
  const difference=bars.map(g=>g.tones![1]-g.tones![0])
  assert.ok(median(difference)>4)
  assert.ok(sample('t t t',{...livelyDefaults,pressure:0}).every(g=>g.tones![1]===g.tones![0]))
})

test('extra room on a short line goes to gaps beside short words',()=>{
  const spaces=(settings:Settings)=>{
    const row=sample('in a sunny garden',settings)
    return row.flatMap(({mark},i)=>{
      if(!i || !mark.wordStart) return []
      const prev=row[i-1].mark
      return [mark.x-prev.x-prev.advance]
    })
  }
  const old=spaces({...livelyDefaults,style:'flow'}), current=spaces(livelyDefaults)
  assert.equal(current.length,3)
  assert.ok(current[0]>old[0] && current[1]>old[1])
  assert.ok(Math.abs(current[2]-old[2])<1e-7)
})

test('variable starts and short-word spacing preserve line breaks and margins',()=>{
  const body='In a moment we will go. '.repeat(90)+'\n'+'midnight'.repeat(150)
  for(const size of [76,112]) for(const seed of [42,1056]) {
    const base={...livelyDefaults,size,indent:0,variation:100}
    const draft={title:'A stroll',body,seed}
    const old=layout({...draft,settings:{...base,style:'flow'}})
    for(const strength of [1,60,100]) {
      const settings={...base,shapeStrength:strength,rhythmStrength:strength}
      const {pages}=layout({...draft,settings})
      assert.deepEqual(pages.map(p=>p.rows.map(r=>r.text)),old.pages.map(p=>p.rows.map(r=>r.text)))
      const starts=new Set<number>()
      for(const page of pages) for(const row of page.rows) {
        const m=row.marks
        if(row.heading||!m.length)continue
        starts.add(m[0].x)
        assert.ok(m[0].x>=left-2)
        assert.ok(m.at(-1)!.x+m.at(-1)!.advance<=right+1e-7)
        for(let i=1;i<m.length;i++) {
          assert.ok(m[i].x>m[i-1].x)
          if(m[i].wordStart) assert.ok(m[i].x-m[i-1].x-m[i-1].advance>2)
        }
      }
      assert.ok(starts.size>10)
    }
  }
})

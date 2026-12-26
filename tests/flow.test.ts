import { test } from 'node:test'
import assert from 'node:assert/strict'
import { example } from '../src/example.ts'
import { defaults, grids, layout, presets, restoreDraft, right, styleDefaults, switchStyle, type Page } from '../src/engine/layout.ts'
import { regularRow } from '../src/engine/regular.ts'
import { write } from '../src/engine/ink.ts'

const mean=(values:number[])=>values.reduce((a,b)=>a+b,0)/values.length
function deviation(values:number[]) {
  const center=mean(values)
  return Math.sqrt(mean(values.map(x=>(x-center)**2)))
}
const lines=(pages:Page[])=>pages.map(page=>page.rows.map(row=>row.text))

test('a zero rhythm setting exactly reproduces v3, including custom pen settings',()=>{
  for(const preset of Object.values(presets)){
    const settings={...styleDefaults('flow'),...preset,rhythmStrength:0,links:23,pressure:48}
    const refined={...settings,style:'refined' as const}
    const flow=layout({...example,settings})
    const old=layout({...example,settings:refined})
    assert.deepEqual(flow,old)
    for(const [i,page] of flow.pages.entries())
      assert.deepEqual([...write(page,settings)],[...write(old.pages[i],refined)])
  }
})

test('default rhythm groups nearby letters and varies spacing without changing glyphs or pagination',()=>{
  assert.equal(defaults.style,'authentic')
  assert.equal(styleDefaults('flow').rhythmStrength,60)
  for(const preset of Object.values(presets)) {
    const settings={...styleDefaults('flow'),...preset}
    const oldSettings={...styleDefaults('refined'),...preset}
    const old=layout({...example,settings:oldSettings}).pages
    const {pages}=layout({...example,settings})
    assert.deepEqual(lines(pages),lines(old))
    const spaces:number[]=[], oldSpaces:number[]=[], slopes:number[]=[], changes:number[]=[], offsets:number[]=[]
    for(const [p,page] of pages.entries()) for(const [i,row] of page.rows.entries()) {
      const original=regularRow(old[p],i,oldSettings)
      const letters=regularRow(page,i,settings)
      const baseline=grids[page.template][i][2]-0.32
      const lifts=letters.map(g=>g.baseline-baseline)
      assert.ok(lifts.every(y=>Math.abs(y)<=0.550001))
      if (!row.heading) offsets.push(mean(lifts))
      for(const [k,g] of letters.entries()){
        assert.equal(g.form,original[k].form)
        assert.equal(g.height,original[k].height)
        assert.equal(g.weight,original[k].weight)
        assert.equal(g.tone,original[k].tone)
        assert.equal(g.mark.flow?.strength,row.heading?0.5:1)
        if(row.heading) continue
        const angle=Math.atan((g.tip(0,10)[0]-g.mark.x)/g.height)*180/Math.PI
        assert.ok(angle>=2.99999 && angle<=9.00001)
        if(k && g.mark.wordStart) {
          const prev=letters[k-1].mark, before=original[k-1].mark
          spaces.push(g.mark.x-prev.x-prev.advance)
          oldSpaces.push(original[k].mark.x-before.x-before.advance)
        } else if(k) {
          changes.push(Math.abs(angle-slopes[slopes.length-1]))
          assert.equal(g.mark.flow?.lean,letters[k-1].mark.flow?.lean)
        }
        slopes.push(angle)
      }
    }
    assert.ok(Math.abs(mean(slopes)-6)<0.5 && mean(changes)<0.45)
    assert.ok(deviation(offsets)>0.08 && offsets.every(x=>Math.abs(x)<=0.25))
    assert.ok(Math.abs(mean(spaces)/mean(oldSpaces)-1.08)<0.025)
    const cv=deviation(spaces)/mean(spaces)
    assert.ok(cv>1.5*deviation(oldSpaces)/mean(oldSpaces) && cv<=0.13)
  }
})

test('tight lines, individual words and long tokens stay inside the right margin at all strengths',()=>{
  const body='A.\n\n'+'little letters, in tight groups. '.repeat(32)+'\n'+'thread'.repeat(120)
  for(const seed of [1,72,37292]) for(const size of [76,112]) {
    const draft={...example,seed,body}
    const settings={...styleDefaults('flow'),size,indent:0,variation:100}
    const old=layout({...draft,settings:{...settings,style:'refined'}})
    for(const rhythmStrength of [0,30,60,100]) {
      const {pages}=layout({...draft,settings:{...settings,rhythmStrength}})
      assert.deepEqual(lines(pages),lines(old.pages))
      for(const page of pages) for(const row of page.rows) {
        const last=row.marks.at(-1)
        if(!last) continue
        assert.ok(last.x+last.advance<=right+1e-7)
        for(const [i,m] of row.marks.entries()) if(i) {
          const prev=row.marks[i-1]
          assert.ok(m.x>prev.x)
          if(m.wordStart) assert.ok(m.x-prev.x-prev.advance>2)
        }
      }
    }
  }
})

test('versioned drafts retain their hand and keep a separate rhythm when switching styles',()=>{
  for(const style of ['refined','natural','classic','flow'] as const) {
    const old={...example,settings:{...styleDefaults(style),size:82,pressure:55,variation:73}}
    const saved=JSON.parse(JSON.stringify(old))
    delete saved.settings.shapeStrength
    if(style!=='flow') delete saved.settings.rhythmStrength
    const restored=restoreDraft(saved)
    assert.deepEqual(restored,old)
    const next=switchStyle(restored,'lively')
    assert.equal(next.settings.rhythmStrength,60)
    next.settings.rhythmStrength=35
    const back=switchStyle(next,style)
    assert.deepEqual(back.settings,old.settings)
    const again=switchStyle(restoreDraft(JSON.parse(JSON.stringify(back))),'lively')
    assert.equal(again.settings.rhythmStrength,35)
    assert.equal(again.seed,old.seed)
  }
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { Window } from 'happy-dom'
import { Image, createCanvas } from '@napi-rs/canvas'
import { PDFDocument } from 'pdf-lib'
import { unzipSync } from 'fflate'
import { example } from '../src/example.ts'

async function until(check) {
  for (let i=0;i<1200;i++) {
    if (check()) return
    await delay(20)
  }
  assert.fail('Timed out: '+check)
}

for (const legacy of [true,false]) test(legacy?'offline editor preserves existing drafts':
  'packaged offline document: rhythm control, editor, pagination, history, TXT, PDF and PNG downloads', async t=>{
  const html = await readFile('dist/index.html','utf8')
  assert.ok(!/<script [^>]*src=|<link [^>]*stylesheet/.test(html))
  const js = html.match(/<script type="module"[^>]*>([\s\S]*?)<\/script>/)[1]
  const win = new Window()
  t.after(()=>win.close())
  const {document} = win
  document.body.innerHTML='<div id="root"></div>'
  const images = new WeakMap()
  const downloads = []
  const blobs = new Map()
  const raf = fn=>setTimeout(fn,0)
  const fakeURL = {
    createObjectURL(blob) { const url = 'blob:local/'+blobs.size; blobs.set(url,blob); return url },
    revokeObjectURL(url) {blobs.delete(url)}
  }
  win.HTMLAnchorElement.prototype.click = function(){
    downloads.push({ name:this.download, data:blobs.get(this.getAttribute('href')) })
  }
  class DecodedImage extends Image {
    set src(url) {this.uri=url; super.src=Buffer.from(url.split(',')[1],'base64')}
    get src() {return this.uri}
  }
  win.HTMLCanvasElement.prototype.getContext=function(){
    if(!images.has(this)) images.set(this,createCanvas(this.width,this.height))
    return images.get(this).getContext('2d')
  }
  win.HTMLCanvasElement.prototype.toBlob=async function(cb){
    cb(new Blob([await images.get(this).encode('png')],{type:'image/png'}))
  }
  const globals = {
    window:win, document, localStorage:win.localStorage, navigator:win.navigator,
    Image:DecodedImage, ResizeObserver:win.ResizeObserver, URL:fakeURL,requestAnimationFrame:raf,
    setTimeout:(fn,ms,...args)=>setTimeout(fn,ms,...args).unref(),
  }
  // Drafts from the first release lack the style and pressure fields.
  const oldSettings={...example.settings}
  delete oldSettings.style
  delete oldSettings.pressure
  delete oldSettings.links
  delete oldSettings.rhythmStrength
  delete oldSettings.shapeStrength
  delete oldSettings.paperTexture
  if(legacy) win.localStorage.setItem('mojian.public.v1',JSON.stringify({...example,settings:oldSettings}))
  // Execute only the local build in an isolated DOM. No external pages, network or browser.
  Function(...Object.keys(globals),js)(...Object.values(globals))
  const el = selector => document.querySelector(selector)
  const byLabel = label => el('[aria-label="'+label+'"]')
  await until(()=>el('canvas') && images.has(el('canvas')))
  assert.equal(el('#title').value,example.title)
  assert.equal(el('#body').value,example.body)
  assert.equal(byLabel('笔压变化').value,legacy?'65':'72')
  assert.equal(byLabel('牵丝频率').value,legacy?'0':'22')
  const activeHand=()=>el('.style-switch button[aria-pressed=true]').textContent
  assert.equal(activeHand(),legacy?'精致衡水体':'拟真衡水体')
  assert.ok(byLabel('手写稿第 1 页'))
  if(legacy) {
    assert.equal(byLabel('书写节奏'),null)
    await until(()=>JSON.parse(win.localStorage.getItem('mojian.public.v1')).settings.style==='refined')
    return
  }
  assert.equal(byLabel('书写节奏').value,'65')
  assert.equal(byLabel('字形变化').value,'70')
  const textureButtons=Array.from(byLabel('纸张质感').querySelectorAll('button'))
  assert.equal(textureButtons.length,2)
  assert.equal(textureButtons[0].getAttribute('aria-pressed'),'true')
  const snapshot=()=>images.get(el('canvas')).toBuffer('image/png')
  const scannedSnap=snapshot()
  textureButtons[1].click()
  await until(()=>textureButtons[1].getAttribute('aria-pressed')==='true')
  const cleanSnap=snapshot()
  assert.ok(!cleanSnap.equals(scannedSnap))
  textureButtons[0].click()
  await until(()=>textureButtons[0].getAttribute('aria-pressed')==='true')
  assert.ok(snapshot().equals(scannedSnap))
  el('.preset-row .presets button:last-child').click()
  await until(()=>el('.pager span').textContent==='1/2')
  assert.equal(byLabel('字母大小').value,'80')
  assert.equal(byLabel('笔画粗细').value,'1.05')
  const hands=Array.from(el('.style-switch').querySelectorAll('button'))
  assert.equal(hands.length,6)
  const choose=name=>hands.find(h=>h.textContent===name).click()
  function changeRhythm(value,label='书写节奏') {
    const input=byLabel(label)
    Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype,'value').set.call(input,String(value))
    input.dispatchEvent(new win.Event('input',{bubbles:true}))
  }
  choose('灵动衡水体')
  await until(()=>activeHand()==='灵动衡水体')
  assert.equal(byLabel('字形变化').value,'60')
  const lively=snapshot()
  changeRhythm(0,'字形变化')
  await until(()=>byLabel('字形变化').getAttribute('aria-valuetext')==='0%')
  const flow=snapshot()
  assert.ok(!flow.equals(lively))
  choose('舒展衡水体')
  await until(()=>activeHand()==='舒展衡水体')
  assert.equal(byLabel('字形变化'),null)
  assert.ok(snapshot().equals(flow))
  changeRhythm(0)
  await until(()=>byLabel('书写节奏').getAttribute('aria-valuetext')==='0%')
  const refined=snapshot()
  assert.ok(!refined.equals(flow))
  choose('经典衡水体')
  await until(()=>activeHand()==='经典衡水体')
  assert.equal(byLabel('书写节奏'),null)
  assert.equal(byLabel('牵丝频率'),null)
  assert.equal(byLabel('笔压变化'),null)
  assert.ok(!snapshot().equals(refined))
  choose('自然手写体')
  await until(()=>activeHand()==='自然手写体')
  assert.equal(byLabel('牵丝频率').value,'32')
  byLabel('撤销').click()
  await until(()=>activeHand()==='经典衡水体')
  byLabel('重做').click()
  await until(()=>activeHand()==='自然手写体')
  choose('精致衡水体')
  await until(()=>activeHand()==='精致衡水体')
  assert.equal(byLabel('字母大小').value,'80')
  assert.equal(byLabel('牵丝频率').value,'0')
  assert.ok(snapshot().equals(refined))
  choose('舒展衡水体')
  await until(()=>activeHand()==='舒展衡水体')
  assert.equal(byLabel('书写节奏').value,'0')
  changeRhythm(60)
  await until(()=>byLabel('书写节奏').getAttribute('aria-valuetext')==='60%')
  assert.ok(snapshot().equals(flow))
  choose('灵动衡水体')
  await until(()=>activeHand()==='灵动衡水体')
  assert.equal(byLabel('字形变化').value,'0')
  changeRhythm(60,'字形变化')
  await until(()=>byLabel('字形变化').getAttribute('aria-valuetext')==='60%')
  assert.ok(snapshot().equals(lively))
  choose('拟真衡水体')
  await until(()=>activeHand()==='拟真衡水体')
  assert.equal(el('#body').value,example.body)
  el('.preset-row .presets button:first-child').click()
  await until(()=>el('.pager span').textContent==='1/3')
  byLabel('下一页').click()
  await until(()=>byLabel('手写稿第 2 页'))
  byLabel('上一页').click()
  await until(()=>byLabel('手写稿第 1 页'))
  el('.secondary').click()
  await until(()=>!byLabel('撤销').disabled)
  byLabel('撤销').click()
  await until(()=>!byLabel('重做').disabled)
  el('.actions .primary').click()
  await until(()=>el('dialog').open)
  el('.confirm').click()
  await until(()=>downloads.length===1)
  const first = downloads[0]
  assert.equal(first.name,example.title+'.pdf')
  const pdf = await PDFDocument.load(await first.data.arrayBuffer())
  assert.equal(pdf.getPageCount(),3)
  await until(()=>!el('dialog').open)
  el('.actions .primary').click()
  await until(()=>el('dialog').open)
  el('.formats button:last-child').click()
  await until(()=>el('.confirm').textContent.includes('ZIP'))
  el('.confirm').click()
  await until(()=>downloads.length===2)
  const files = unzipSync(new Uint8Array(await downloads[1].data.arrayBuffer()))
  assert.equal(Object.keys(files).length,3)
  for(const bytes of Object.values(files)){
    const data = Buffer.from(bytes)
    assert.equal(data.readUInt32BE(16),2380)
    assert.equal(data.readUInt32BE(20),3368)
  }
  await until(()=>!el('dialog').open)
  byLabel('清空文稿').click()
  await until(()=>el('#body').value==='')
  assert.equal(el('#title').value,'')
  assert.equal(el('.actions .primary').disabled,true)
  const file = el('input[type=file]')
  Object.defineProperty(file,'files',{value:[new win.File(['New paragraph.\nMore text.'],'example.txt')]})
  file.dispatchEvent(new win.Event('change',{bubbles:true}))
  await until(()=>el('#body').value==='New paragraph.\nMore text.')
  el('.actions .primary').click()
  await until(()=>el('dialog').open)
  el('.confirm').click()
  await until(()=>downloads.length===3)
  assert.equal(downloads[2].data.type,'image/png')
  await until(()=>JSON.parse(win.localStorage.getItem('mojian.public.v1'))?.body==='New paragraph.\nMore text.')
  assert.equal(JSON.parse(win.localStorage.getItem('mojian.public.v1')).settings.style,'authentic')
})

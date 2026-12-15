import { zipSync } from 'fflate'
import type { Page, Settings } from './engine/layout.ts'
import { sheet } from './engine/layout.ts'
import { paint } from './engine/ink.ts'
import { makePDF, type Progress } from './engine/pdf.ts'
import first from './assets/first.jpg?inline'
import continuation from './assets/continuation.jpg?inline'

export const papers = [first,continuation].map(src => {
  const img = new Image()
  img.src = src
  return img
})
export const ready = Promise.all(papers.map(img => img.decode()))

export type Output = 'pdf' | 'png'
export async function saveFile(name: string, pages: Page[], style: Settings, type: Output, a4: boolean, onProgress: Progress) {
  await ready
  let file: Blob
  let ext: string = type
  if (type === 'pdf') {
    const images = papers.map(img => Uint8Array.from(atob(img.src.split(',')[1]), c=>c.charCodeAt(0)))
    const bytes = await makePDF(pages,style,images,a4,onProgress)
    file = new Blob([new Uint8Array(bytes)],{type:'application/pdf'})
  } else {
    const canvas = document.createElement('canvas')
    const zoom = 4
    canvas.width = sheet.width*zoom
    canvas.height = sheet.height*zoom
    const ctx = canvas.getContext('2d',{alpha:false})
    if (!ctx) throw new Error('canvas unavailable')
    const files: Record<string,Uint8Array> = {}
    for (const [i,page] of pages.entries()) {
      paint(ctx,page,style,papers[page.template],zoom)
      const png = await new Promise<Blob>((resolve,reject) => {
        canvas.toBlob(data => data ? resolve(data) : reject(new Error('PNG encoding failed')), 'image/png')
      })
      files['page-'+String(i+1).padStart(3,'0')+'.png'] = new Uint8Array(await png.arrayBuffer())
      onProgress(i+1,pages.length)
    }
    canvas.width = canvas.height = 0
    if (pages.length === 1) {
      file = new Blob([new Uint8Array(files['page-001.png'])],{type:'image/png'})
    } else {
      ext = 'zip'
      file = new Blob([new Uint8Array(zipSync(files,{level:0}))],{type:'application/zip'})
    }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = (name.trim().replace(/[\\/:*?"<>|]/g,'_').slice(0,64) || '英文手写')+'.'+ext
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href),60000)
}

import { PDFDocument, PDFName } from 'pdf-lib'
import type { Settings, Page } from './layout.ts'
import { sheet } from './layout.ts'
import { write } from './ink.ts'

export type Progress = (done: number, total: number) => void

export async function makePDF(pages: Page[], style: Settings, images: Uint8Array[], a4 = false, onProgress?: Progress) {
  const doc = await PDFDocument.create()
  const background = await Promise.all(images.slice(0, Math.min(2, pages.length)).map(bytes => doc.embedJpg(bytes)))
  const [w, h] = a4 ? [210 * 72 / 25.4, 297 * 72 / 25.4] : [sheet.width, sheet.height]
  const zoom = Math.min(w / sheet.width, h / sheet.height)
  const dx = (w - sheet.width * zoom) / 2, dy = (h - sheet.height * zoom) / 2
  const [x, y, width, height] = sheet.image
  const multiply = style.paperTexture === 'scanned'
  for (const [index, data] of pages.entries()) {
    const page = doc.addPage([w, h])
    page.drawImage(background[data.template], {
      x: x * zoom + dx, y: (sheet.height - y - height) * zoom + dy, width: width * zoom, height: height * zoom,
    })
    const ops = ['q', [zoom, 0, 0, -zoom, dx, h - dy, 'cm'].join(' ')]
    const gsCache = new Map<string, string>()
    let last = ''
    let lastGs = ''
    for (const { outline, color, opacity } of write(data, style)) {
      if (multiply) {
        const qAlpha = Math.round(Math.min(1, Math.max(0.25, opacity ?? 0.85)) * 20) / 20
        const key = 'GS' + Math.round(qAlpha * 100)
        if (!gsCache.has(key)) {
          const ref = doc.context.register(doc.context.obj({
            Type: 'ExtGState',
            ca: qAlpha,
            CA: qAlpha,
            BM: PDFName.of('Multiply'),
          }))
          page.node.setExtGState(PDFName.of(key), ref)
          gsCache.set(key, key)
        }
        if (lastGs !== key) {
          ops.push('/' + key + ' gs')
          lastGs = key
        }
      }
      const fill = color.map(c => (c / 255).toFixed(4)).join(' ')
      if (last !== fill) ops.push(fill + ' rg')
      last = fill
      ops.push(outline.map(([u, v], i) => u.toFixed(2) + ' ' + v.toFixed(2) + (i ? ' l' : ' m')).join(' ') + ' f')
    }
    ops.push('Q')
    const stream = doc.context.flateStream(ops.join('\n'))
    page.node.addContentStream(doc.context.register(stream))
    onProgress?.(index + 1, pages.length)
    if (pages.length > 1) await new Promise(resolve => setTimeout(resolve, 0))
  }
  return doc.save()
}

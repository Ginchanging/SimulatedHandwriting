import { alphabet } from './alphabet.ts'
import { createFlow, setMargins, type FlowPosition } from './rhythm.ts'
import { random } from './random.ts'
export { random } from './random.ts'

import { grids } from './paper.ts'
export { sheet, grids } from './paper.ts'

export const styleNames = {lively:'灵动衡水体', flow:'舒展衡水体', refined:'精致衡水体', classic:'经典衡水体', natural:'自然手写体'}
export type Style = keyof typeof styleNames
export const defaults = { style: 'lively' as Style, size: 100, slant: 6, weight: 1.2, variation: 65, rhythmStrength: 60, shapeStrength: 60, pressure: 65, links: 0, indent: 4, color: '#191b21' }
export const presets = {
  '标准': { size: defaults.size, weight: defaults.weight },
  '紧凑': { size: 80, weight: 1.05 },
}
export type Settings = typeof defaults
type Pen = Pick<Settings,'pressure'|'links'> & Partial<Pick<Settings,'rhythmStrength'|'shapeStrength'>>
export type Draft = {
  title: string, body: string, seed: number, settings: Settings,
  pens?: Partial<Record<Style,Pen>>
}

export function styleDefaults(style: Style): Settings {
  return {...defaults,style,links:style==='natural'?32:0}
}

// Ink and connections belong to the hand. The text, seed, size and general
// layout controls travel with the document when comparing different hands.
export function switchStyle(draft:Draft, style:Style):Draft {
  const {style:old,pressure,links,rhythmStrength,shapeStrength}=draft.settings
  if (old===style) return draft
  const pens={...draft.pens,[old]:{pressure,links,rhythmStrength,shapeStrength}}
  const next=pens[style] ?? styleDefaults(style)
  return {...draft,pens,settings:{...draft.settings,style,pressure:next.pressure,links:next.links,
    rhythmStrength:next.rhythmStrength??defaults.rhythmStrength,
    shapeStrength:next.shapeStrength??defaults.shapeStrength}}
}

export function restoreDraft(saved:Draft):Draft {
  const style=saved.settings.style
  if(Object.hasOwn(styleNames,style)) {
    return {...saved,settings:{...styleDefaults(style),...saved.settings}}
  }
  // Old drafts used the natural rendering options without a style identifier.
  const settings={...styleDefaults('natural'),...saved.settings,style:'natural' as const}
  return switchStyle({...saved,settings},'refined')
}
export type Mark = {
  char: string, x: number, advance: number, seed: number, scale: number, rhythm: number
  wordStart: boolean, flow?: FlowPosition
}
export type Row = { marks: Mark[], heading: boolean, indent: number, text: string }
export type Page = { template: 0 | 1, rows: Row[] }
export const left = 59, right = 519, averageAdvance = 7.75

const substitutions: Record<string, string> = {
  '…': '...', '‑': '-', '‐': '-', '−': '-',
  '。':'.', '、':',', '【':'[', '】':']', '《':'"', '》':'"',
}
export function normalized(source: string) {
  return source.replace(/\r\n?/g, '\n').replace(/[\u200B\uFEFF]/g, '')
    .replace(/[\uFF01-\uFF5E]/g, c => String.fromCharCode(c.charCodeAt(0)-0xfee0))
    .replace(/[…‑‐−。、【】《》]/g, c => substitutions[c])
}

export function layout({title, body, seed, settings}: Draft) {
  const natural = settings.style==='natural'
  const pages: Page[] = [{template: 0, rows: []}]
  const missing = new Set<string>()
  const strength = settings.variation / 65
  const scale = settings.size / 100
  const rng = random(seed)
  const indentRng = random(seed ^ 0x1967)
  const noise = () => (rng() * 2 - 1) * strength
  const flow = (settings.style==='flow'||settings.style==='lively') && settings.rhythmStrength>0
    ? createFlow(seed,settings,left,right) : undefined

  function append(row: Row) {
    let page = pages[pages.length-1]
    if (page.rows.length === grids[page.template].length) {
      page = {template: 1, rows: []}
      pages.push(page)
    }
    page.rows.push(row)
  }

  function paragraph(text: string, heading: boolean) {
    const indent = heading || !text ? 0 : settings.indent * averageAdvance * scale *
      (1 + (indentRng() * 2 - 1) * 0.075 * Math.min(1, strength))
    let row: Row = { marks: [], text: '', heading, indent }
    let cursor = left + indent
    let first = true
    function flush() {
      if (heading && row.marks.length) {
        const offset = (right - cursor) / 2 + 1
        for (const mark of row.marks) mark.x += offset
      }
      flow?.(row,first)
      if(flow && settings.style==='lively' && settings.shapeStrength>0)
        setMargins(row,settings,right)
      first=false
      append(row)
      row = { marks: [], text: '', heading, indent: 0 }
      cursor = left
    }
    let tempo = 0
    if (text) for (const word of text.split(/\s+/)) {
      tempo = natural ? 0.36 * tempo + 0.84 * noise() : noise()
      const rhythm = tempo
      const marks = Array.from(word, (raw, index) => {
        const char = alphabet[raw] ? raw : '?'
        if (char !== raw) missing.add(raw)
        const width = alphabet[char][0]
        const widthNoise=noise(), gapNoise=noise()
        const factor = natural ? 1 + 0.048*rhythm + 0.079*widthNoise : 1 + 0.021*rhythm + 0.03*widthNoise
        const sx = scale * (heading ? 1.04 : 1) * factor
        const gap = natural ? naturalGap(char,word[index+1]||'',rhythm,gapNoise)
          : (/[ilIjt]/.test(char) ? 3.95 : 3.6) * (1 + 0.05 * gapNoise)
        return {char, scale: sx, rhythm, wordStart: index===0,
          advance: 0.735 * (width + gap) * sx, x: 0,
          seed: Math.floor(rng() * 4294967296)}
      })
      const wordWidth = marks.reduce((n, m) => n + m.advance, 0)
      const space = 6.4 * scale * (natural ? 1 + noise()*0.245 + rhythm*0.09 : 1 + noise()*0.08)
      if (row.marks.length && cursor + space + wordWidth > right) flush()
      if (cursor + wordWidth > right && wordWidth <= right-left && row.indent) {
        // Keep an exceptionally long first word intact if it fits without the indent.
        row.indent = 0
        cursor = left
      }
      if (row.marks.length) {
        cursor += space
        row.text += ' '
      }
      for (const mark of marks) {
        if (cursor + mark.advance > right) flush()
        mark.x = cursor
        cursor += mark.advance
        row.marks.push(mark)
        row.text += mark.char
      }
    }
    flush()
  }

  if (title.trim()) paragraph(normalized(title).trim(), true)
  const paragraphs = normalized(body).trimEnd().split('\n')
  if (body.trim()) for (const line of paragraphs) paragraph(line.trim(), false)
  return { pages, missing: [...missing] }
}

function naturalGap(char:string,next:string,rhythm:number,noise:number) {
  const pair = char+next
  const bearing = /[ilIjt]/.test(char) ? 3.98 : 3.58
  const kern = /^(?:[TVWY][aeou]|[rvw][aoe]|[oec][.,]|[A-Z][’'])$/.test(pair) ? -0.9
    : /^(?:[fl][iltf]|[a-z][bdhl]|[a-z]’)$/.test(pair) ? 0.28 : 0
  return Math.max(2.35,bearing + kern + noise*0.69 + 0.28*rhythm)
}

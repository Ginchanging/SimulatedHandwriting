import { alphabet } from './alphabet.ts'
import { authenticWidth } from './authenticForms.ts'
import { createFlow, setMargins, type FlowPosition } from './rhythm.ts'
import { random } from './random.ts'
export { random } from './random.ts'

import { grids } from './paper.ts'
export { sheet, grids } from './paper.ts'

export const styleNames = {
  authentic: '拟真衡水体',
  lively: '灵动衡水体',
  flow: '舒展衡水体',
  refined: '精致衡水体',
  classic: '经典衡水体',
  natural: '自然手写体',
}
export type Style = keyof typeof styleNames
export type PaperTexture = 'scanned' | 'clean'
export const defaults = {
  style: 'authentic' as Style,
  size: 100,
  slant: 6,
  weight: 1.2,
  variation: 65,
  rhythmStrength: 65,
  shapeStrength: 70,
  pressure: 72,
  links: 22,
  indent: 4,
  color: '#191b21',
  paperTexture: 'scanned' as PaperTexture,
}
export const presets = {
  '标准': { size: defaults.size, weight: defaults.weight },
  '紧凑': { size: 80, weight: 1.05 },
}
export type Settings = typeof defaults
type Pen = Pick<Settings, 'pressure' | 'links'> &
  Partial<Pick<Settings, 'rhythmStrength' | 'shapeStrength' | 'paperTexture'>>
export type Draft = {
  title: string, body: string, seed: number, settings: Settings,
  pens?: Partial<Record<Style, Pen>>
}

export function styleDefaults(style: Style): Settings {
  if (style === 'authentic') return { ...defaults }
  return {
    ...defaults,
    style,
    rhythmStrength: 60,
    shapeStrength: 60,
    pressure: 65,
    links: style === 'natural' ? 32 : 0,
    paperTexture: 'clean',
  }
}

// Ink and connections belong to the hand. The text, seed, size and general
// layout controls travel with the document when comparing different hands.
export function switchStyle(draft: Draft, style: Style): Draft {
  const { style: old, pressure, links, rhythmStrength, shapeStrength, paperTexture } = draft.settings
  if (old === style) return draft
  const pens = { ...draft.pens, [old]: { pressure, links, rhythmStrength, shapeStrength, paperTexture } }
  const next = pens[style] ?? styleDefaults(style)
  const fallback = styleDefaults(style)
  return {
    ...draft,
    pens,
    settings: {
      ...draft.settings,
      style,
      pressure: next.pressure,
      links: next.links,
      rhythmStrength: next.rhythmStrength ?? fallback.rhythmStrength,
      shapeStrength: next.shapeStrength ?? fallback.shapeStrength,
      paperTexture: next.paperTexture ?? fallback.paperTexture,
    },
  }
}

export function restoreDraft(saved: Draft): Draft {
  const style = saved.settings.style
  if (Object.hasOwn(styleNames, style)) {
    return { ...saved, settings: { ...styleDefaults(style), ...saved.settings } }
  }
  // Old drafts used the natural rendering options without a style identifier.
  const settings = { ...styleDefaults('natural'), ...saved.settings, style: 'natural' as const }
  return switchStyle({ ...saved, settings }, 'refined')
}
export type Mark = {
  char: string, x: number, advance: number, seed: number, scale: number, rhythm: number
  wordStart: boolean, flow?: FlowPosition
}
export type Row = { marks: Mark[], heading: boolean, indent: number, text: string }
export type Page = { template: 0 | 1, rows: Row[] }
export const left = 59, right = 519, averageAdvance = 7.75
export const authenticScale = 0.925

const substitutions: Record<string, string> = {
  '…': '...', '‑': '-', '‐': '-', '−': '-',
  '。': '.', '、': ',', '【': '[', '】': ']', '《': '"', '》': '"',
}
export function normalized(source: string) {
  return source.replace(/\r\n?/g, '\n').replace(/[\u200B\uFEFF]/g, '')
    .replace(/[\uFF01-\uFF5E]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[…‑‐−。、【】《》]/g, c => substitutions[c])
}

export function layout({ title, body, seed, settings }: Draft) {
  const natural = settings.style === 'natural'
  const authentic = settings.style === 'authentic'
  const pages: Page[] = [{ template: 0, rows: [] }]
  const missing = new Set<string>()
  const strength = settings.variation / 65
  const scale = settings.size / 100
  const rng = random(seed)
  const indentRng = random(seed ^ 0x1967)
  const noise = () => (rng() * 2 - 1) * strength
  const flow = (settings.style === 'flow' || settings.style === 'lively' || authentic) && settings.rhythmStrength > 0
    ? createFlow(seed, settings, left, right) : undefined

  function append(row: Row) {
    let page = pages[pages.length - 1]
    if (page.rows.length === grids[page.template].length) {
      page = { template: 1, rows: [] }
      pages.push(page)
    }
    page.rows.push(row)
  }

  function paragraph(text: string, heading: boolean) {
    const indent = heading || !text ? 0 : settings.indent * averageAdvance * scale *
      (1 + (indentRng() * 2 - 1) * (authentic ? 0.105 : 0.075) * Math.min(1, strength))
    let row: Row = { marks: [], text: '', heading, indent }
    let cursor = left + indent
    let first = true
    function flush() {
      if (heading && row.marks.length) {
        const offset = (right - cursor) / 2 + 1
        for (const mark of row.marks) mark.x += offset
      }
      flow?.(row, first)
      if (flow && (settings.style === 'lively' || authentic) && settings.shapeStrength > 0)
        setMargins(row, settings, right)
      first = false
      append(row)
      row = { marks: [], text: '', heading, indent: 0 }
      cursor = left
    }
    let tempo = 0
    if (text) for (const word of text.split(/\s+/)) {
      tempo = natural ? 0.36 * tempo + 0.84 * noise()
        : authentic ? 0.42 * tempo + 0.72 * noise() : noise()
      const rhythm = tempo
      const marks = Array.from(word, (raw, index) => {
        const char = alphabet[raw] ? raw : '?'
        if (char !== raw) missing.add(raw)
        const width = authentic ? authenticWidth(char) : alphabet[char][0]
        const widthNoise = noise(), gapNoise = noise()
        const factor = natural ? 1 + 0.048 * rhythm + 0.079 * widthNoise
          : authentic ? 1 + 0.028 * rhythm + 0.045 * widthNoise
            : 1 + 0.021 * rhythm + 0.03 * widthNoise
        const sx = scale * (heading ? 1.04 : 1) * factor
        const nextChar = word[index + 1] || ''
        const gap = natural ? naturalGap(char, nextChar, rhythm, gapNoise)
          : authentic ? authenticGap(char, nextChar, rhythm, gapNoise)
            : (/[ilIjt]/.test(char) ? 3.95 : 3.6) * (1 + 0.05 * gapNoise)
        const unit = authentic ? authenticScale : 0.735
        return {
          char, scale: sx, rhythm, wordStart: index === 0,
          advance: unit * (width + gap) * sx, x: 0,
          seed: Math.floor(rng() * 4294967296),
        }
      })
      const wordWidth = marks.reduce((n, m) => n + m.advance, 0)
      const space = authentic
        ? 8.2 * scale * (1 + noise() * 0.085 + rhythm * 0.035)
        : 6.4 * scale * (natural ? 1 + noise() * 0.245 + rhythm * 0.09 : 1 + noise() * 0.08)
      // Real humans occasionally squeeze a slightly overflowing word onto the right margin
      if (authentic && !heading && row.marks.length && cursor + space + wordWidth > right) {
        const over = cursor + space + wordWidth - right
        if (over > 0 && over < 12.5 * scale && rng() < 0.45) {
          const squeeze = Math.max(0.87, (right - cursor - space * 0.86) / Math.max(1, wordWidth))
          for (const m of marks) {
            m.scale *= squeeze
            m.advance *= squeeze
          }
          cursor += space * 0.86
          row.text += ' '
          for (const mark of marks) {
            mark.x = cursor
            cursor += mark.advance
            row.marks.push(mark)
            row.text += mark.char
          }
          continue
        }
      }
      if (row.marks.length && cursor + space + wordWidth > right) flush()
      if (cursor + wordWidth > right && wordWidth <= right - left && row.indent) {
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

function authenticGap(char: string, next: string, rhythm: number, noise: number) {
  const pair = char + next
  // Authentic tight Hengshui visual packing with genuine overhang kerning (Fr, Li, Th, fo, of, fl, tt)
  const base = /[.,;:'"‘’“”]/.test(char) ? 1.30
    : /[ilIj]/.test(char) ? 1.62
      : /[t]/.test(char) ? 1.32
        : /[f]/.test(char) ? 0.92
          : /[rvw]/.test(char) ? 1.32
            : /[A-Z]/.test(char) ? 1.55 : 1.56
  let kern = 0
  // Genuine visual overhang kerning under top bars/arms/feet
  if (/^T[aeoicrsuyw]$/.test(pair)) kern = -4.5
  else if (/^T[hbkl]$/.test(pair)) kern = -2.6
  else if (/^F[aeoicrsuyw]$/.test(pair)) kern = -3.8
  else if (/^F[hbkl]$/.test(pair)) kern = -1.7
  else if (/^[VWY][aeoicrsu]$/.test(pair)) kern = -3.0
  else if (/^[VWY][hbkl]$/.test(pair)) kern = -1.4
  else if (/^P[aeoicru]$/.test(pair)) kern = -2.2
  else if (/^E[aeoicrsuvwy]$/.test(pair)) kern = -1.1
  else if (/^L[ityvwouae]$/.test(pair)) kern = -2.2
  else if (/^(?:A[tvwy]|K[eoa]|R[aeo])$/.test(pair)) kern = -1.5
  else if (/^f[aeoicrsu]$/.test(pair)) kern = -1.65
  else if (/^f[lbhktf]$/.test(pair)) kern = -0.35
  else if (/^[ocae]f$/.test(pair)) kern = -1.05
  else if (pair === 'tt') kern = -0.65
  else if (/^(?:[A-Z][a-z])$/.test(pair)) kern = -0.75
  else if (/^[a-zA-Z0-9][.,;:!?]$/.test(pair)) kern = 0.45
  else if (/^(?:[rvw][aeocdgqs]|t[aeos]|k[eoa]|b[oer]|p[oer]|c[eo])$/.test(pair)) kern = -0.65
  else if (/^(?:[aeocdgqs][vwy]|[“‘][A-Za-z]|[.,!?a-z][”’'])$/.test(pair)) kern = -0.50
  else if (/^(?:[dahnmu][i]|i[mnlru]|d[aoec]|a[ilr]|o[ur])$/.test(pair)) kern = 0.12
  else if (/^(?:r[nm]|c[l]|l[ilftbhk]|[gjpqy][gjpqy])$/.test(pair)) kern = 0.20
  return Math.max(-3.6, base + kern + noise * 0.36 + 0.14 * rhythm)
}

function naturalGap(char: string, next: string, rhythm: number, noise: number) {
  const pair = char + next
  const bearing = /[ilIjt]/.test(char) ? 3.98 : 3.58
  const kern = /^(?:[TVWY][aeou]|[rvw][aoe]|[oec][.,]|[A-Z][’'])$/.test(pair) ? -0.9
    : /^(?:[fl][iltf]|[a-z][bdhl]|[a-z]’)$/.test(pair) ? 0.28 : 0
  return Math.max(2.35, bearing + kern + noise * 0.69 + 0.28 * rhythm)
}

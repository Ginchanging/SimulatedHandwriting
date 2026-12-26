import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { alphabet } from '../src/engine/alphabet.ts'
import { authenticForms } from '../src/engine/authenticForms.ts'
import { authenticRow, sampleForm } from '../src/engine/authentic.ts'
import { defaults, layout, sheet, styleDefaults, type Settings } from '../src/engine/layout.ts'
import { paint } from '../src/engine/ink.ts'
import { example } from '../src/example.ts'

function sampleAuthentic(body: string, settings: Settings = defaults) {
  const { pages } = layout({ title: '', body, seed: 48219, settings })
  return pages.flatMap(p => p.rows.flatMap((_, i) => authenticRow(p, i, settings)))
}

const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length
const stddev = (a: number[]) => {
  const m = mean(a)
  return Math.sqrt(mean(a.map(v => (v - m) ** 2)))
}

test('authentic allograph bank covers every alphabet character with rich distinct forms', () => {
  for (const ch of Object.keys(alphabet)) {
    const entry = authenticForms[ch]
    assert.ok(entry, 'Missing authenticForms entry for ' + ch)
    assert.ok(entry.width > 0 && Number.isFinite(entry.width), ch)
    const unique = new Set(entry.forms.map(f => JSON.stringify(sampleForm(f))))
    if ('etaoinshrdlucmfwgybp'.includes(ch)) assert.ok(unique.size >= 5, ch + ' has ' + unique.size)
    else if (/[a-z]/.test(ch)) assert.ok(unique.size >= 4, ch + ' has ' + unique.size)
    else if (/[A-Z]/.test(ch)) assert.ok(unique.size >= 3, ch + ' has ' + unique.size)
    else if (/\d/.test(ch)) assert.ok(unique.size >= 3, ch + ' has ' + unique.size)
    for (const form of entry.forms) {
      const strokes = sampleForm(form)
      assert.ok(strokes.length && strokes.every(st => st.length >= 2 && st.flat().every(Number.isFinite)), ch)
    }
  }
})

test('authentic style avoids immediate duplicate allographs and shares tt/ff bars when linked', () => {
  const letters = sampleAuthentic('little coffee bell moon green narrow glass '.repeat(8))
  let doubleCount = 0
  for (let i = 1; i < letters.length; i++) {
    if (!letters[i].mark.wordStart && letters[i].mark.char === letters[i - 1].mark.char) {
      assert.notEqual(letters[i].form, letters[i - 1].form, 'Repeated form on ' + letters[i].mark.char)
      doubleCount++
    }
  }
  assert.ok(doubleCount >= 40)

  // With links enabled, some tt / ff pairs should merge into a shared crossbar (2nd letter omits crossbar)
  const linked = sampleAuthentic('little letter coffee stuff '.repeat(12), { ...defaults, links: 30 })
  let sharedCount = 0
  for (let i = 1; i < linked.length; i++) {
    const prev = linked[i - 1], curr = linked[i]
    if (!curr.mark.wordStart && (curr.mark.char === 't' || curr.mark.char === 'f') && curr.mark.char === prev.mark.char) {
      if (curr.strokes.length < prev.strokes.length) sharedCount++
    }
  }
  assert.ok(sharedCount > 5, 'Expected shared tt/ff crossbars, got ' + sharedCount)
})

test('authentic layout packs letters tightly inside words with crisp inter-word gaps and pair kerning', () => {
  const { pages } = layout(example)
  const intraGaps: number[] = []
  const wordSpaces: number[] = []
  for (const page of pages) {
    for (const row of page.rows) {
      if (row.heading) continue
      for (let i = 1; i < row.marks.length; i++) {
        const prev = row.marks[i - 1], curr = row.marks[i]
        if (curr.wordStart) wordSpaces.push(curr.x - prev.x - prev.advance)
        else intraGaps.push(curr.x - prev.x)
      }
    }
  }
  const avgWordSpace = mean(wordSpaces)
  const avgStep = mean(intraGaps)
  // Word spaces should cleanly separate words without creating unnaturally wide canyons
  assert.ok(avgWordSpace > avgStep * 0.98 && avgWordSpace < avgStep * 1.75, `wordSpace=${avgWordSpace} vs step=${avgStep}`)

  // Compare kerned pair 'Th' vs collision-guarded 'rn'
  const kernCheck = (pair: string) => {
    const rows = layout({ title: '', body: (pair + ' ').repeat(20), seed: 11, settings: { ...defaults, variation: 0 } }).pages[0].rows
    const first = rows[0].marks[0]
    return first.advance
  }
  // 'T' followed by 'h' should advance notably less than 'T' followed by 'l' or 'T' alone
  const thAdv = kernCheck('Th')
  const tSpaceAdv = kernCheck('T')
  assert.ok(thAdv < tSpaceAdv - 0.5, `Expected Th kerning: ${thAdv} vs ${tSpaceAdv}`)
})

test('authentic kinematics produce natural neat height variance, optical baseline dip, and wrist slant coherence', () => {
  const letters = sampleAuthentic(example.body)
  const heights = letters.filter(l => /[a-z]/.test(l.mark.char)).map(l => l.height)
  const heightCV = stddev(heights) / mean(heights)
  assert.ok(heightCV >= 0.025 && heightCV <= 0.085, 'Expected natural neat height CV, got ' + heightCV)

  // Curved-bottom letters ('o','e','c','a') sit subtly lower on the baseline than flat stems ('h','n','m','r')
  const roundBases = letters.filter(l => 'oeca'.includes(l.mark.char)).map(l => l.baseline)
  const stemBases = letters.filter(l => 'hnmr'.includes(l.mark.char)).map(l => l.baseline)
  // Average over same rows by comparing local diffs
  const pairDiffs: number[] = []
  for (let i = 1; i < letters.length; i++) {
    const a = letters[i - 1], b = letters[i]
    if (b.mark.wordStart) continue
    if ('oeca'.includes(a.mark.char) && 'hnmr'.includes(b.mark.char)) pairDiffs.push(a.baseline - b.baseline)
    if ('hnmr'.includes(a.mark.char) && 'oeca'.includes(b.mark.char)) pairDiffs.push(b.baseline - a.baseline)
  }
  assert.ok(roundBases.length > 50 && stemBases.length > 50)
  assert.ok(mean(pairDiffs) > 0.12, 'Expected curved-bottom optical overshoot > 0.12pt, got ' + mean(pairDiffs))

  // Intra-word slant changes should be smoother than random jumps
  const diffs: number[] = []
  for (let i = 1; i < letters.length; i++) {
    if (!letters[i].mark.wordStart) diffs.push(Math.abs(letters[i].slant - letters[i - 1].slant))
  }
  assert.ok(mean(diffs) < 1.35, 'Expected coherent intra-word slant, mean diff=' + mean(diffs))
})

test('scanned paper texture differs from clean mode and is deterministic by seed', async () => {
  const rawPaper = await readFile('src/assets/first.jpg')
  const paperImg = await loadImage(rawPaper)
  const draft = { title: 'Note', body: 'The midnight bell rang twice in the quiet library.', seed: 9912 }
  const scannedSettings = styleDefaults('authentic')
  const cleanSettings: Settings = { ...scannedSettings, paperTexture: 'clean' }
  const pageScanned = layout({ ...draft, settings: scannedSettings }).pages[0]
  const pageClean = layout({ ...draft, settings: cleanSettings }).pages[0]

  const render = (page: typeof pageScanned, settings: Settings) => {
    const canvas = createCanvas(sheet.width * 2, sheet.height * 2)
    paint(canvas.getContext('2d') as unknown as CanvasRenderingContext2D, page, settings, paperImg as unknown as HTMLImageElement, 2)
    return canvas.toBuffer('image/png')
  }
  const s1 = render(pageScanned, scannedSettings)
  const s2 = render(pageScanned, scannedSettings)
  const c1 = render(pageClean, cleanSettings)
  assert.ok(s1.equals(s2), 'Scanned render must be deterministic')
  assert.ok(!s1.equals(c1), 'Scanned render must differ visually from clean mode')
})

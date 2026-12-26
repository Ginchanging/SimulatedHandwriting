import { authenticRow, type InkSample } from './authentic.ts'
import { random, sheet } from './layout.ts'
import type { Mark, Page, Settings } from './layout.ts'
import { planRow, interpolate, type Letter, type Point } from './motion.ts'
import { applyScanTransform, drawScannedPaper, getToothData, scanSkewRad } from './paperTexture.ts'
import { regularRow, type RegularLetter } from './regular.ts'

export type Stroke = {
  outline: Point[]
  color: number[]
  opacity?: number
  startAlpha?: number
  midAlpha?: number
  endAlpha?: number
  samples?: InkSample[]
  strokeSeed?: number
  isJoin?: boolean
  isDot?: boolean
  isCrossbar?: boolean
  flickExit?: boolean
  noStartBead?: boolean
  noEndBead?: boolean
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const distance = (p: Point, q: Point) => Math.hypot(q[0] - p[0], q[1] - p[1])

// Integrate pressure along distance travelled. Pen lifts become lighter,
// descents and tight corners get more pressure, and a dot is a short press.
function ribbon(path: Point[], width: number, strength: number, rng: () => number, join: boolean) {
  const top: Point[] = [], bottom: Point[] = [], first: Point[] = [], last: Point[] = []
  const deposits: Point[][] = []
  const lengths = [0]
  const n = path.length - 1
  for (let j = 1; j <= n; j++) lengths.push(lengths[j - 1] + distance(path[j], path[j - 1]))
  const length = lengths[n]
  const dot = length < 1.04 && !join
  const attack = 0.09 + rng() * 0.43
  const release = 0.22 + rng() * 0.47
  const fadeIn = Math.min(0.23 * length, 0.55 + rng() * 0.99)
  const fadeOut = Math.min(0.26 * length, 0.8 + rng() * 1.58)
  const load = (rng() - 0.5) * 0.155
  let flutter = 0
  for (let j = 0; j <= n; j++) {
    const [x, y] = path[j]
    const p = path[Math.max(0, j - 1)], q = path[Math.min(n, j + 1)]
    const angle = Math.atan2(q[1] - p[1], q[0] - p[0])
    const cos = Math.cos(angle), sin = Math.sin(angle)
    const at = lengths[j], left = length - at
    const corner = j > 0 && j < n ?
      1 - clamp(((x - p[0]) * (q[0] - x) + (y - p[1]) * (q[1] - y)) /
        Math.max(0.001, distance(p, path[j]) * distance(q, path[j])), -1, 1) : 0
    flutter = 0.64 * flutter + 0.043 * (rng() * 2 - 1)
    const contact = 1 - attack * Math.exp(-at / fadeIn) - release * Math.exp(-left / fadeOut)
    const speed = (0.98 + 0.16 * sin + 0.255 * Math.sqrt(corner) + load + flutter)
    const force = dot ? 1.16 + load : join ? 0.43 + 0.4 * Math.abs(at / length - 0.5) :
      clamp(contact * speed, 0.24, 1.45)
    const radius = width * 0.5 * clamp(mix(1, force, strength), 0.19, 1.54)
    const r1 = radius * (1 + (rng() - 0.5) * strength * 0.066)
    const r2 = radius * (1 + (rng() - 0.5) * strength * 0.066)
    top.push([x + sin * r1, y - cos * r1])
    bottom.push([x - sin * r2, y + cos * r2])
    if (!join && strength > 0 && (corner > 0.35 || (j === 0 && attack < 0.15 && !dot))) {
      // A slower turn leaves a small, rounder, darker patch at the vertex.
      const r = radius * Math.min(1, 0.55 + strength * 0.32)
      deposits.push(Array.from({ length: 10 }, (_, k): Point =>
        [x + r * Math.cos(k * Math.PI / 5), y + r * Math.sin(k * Math.PI / 5)]))
    }
    if (j === 0 || j === n) {
      const cap = j === 0 ? first : last
      for (let k = 1; k < 6; k++) {
        const theta = angle + (j === 0 ? Math.PI / 2 : -Math.PI / 2) + k * Math.PI / 6
        cap.push([x + radius * Math.cos(theta), y + radius * Math.sin(theta)])
      }
    }
  }
  return { outline: top.concat(last, bottom.reverse(), first), deposits }
}

// Only a subset of lower-case pen exits can flow into the next letter.
// Find the receiving point on the actual, already perturbed path.
function connection(a: Letter, b: Letter, probability: number): Point[] | undefined {
  if (!probability || b.mark.wordStart) return
  const left = a.mark.char, right = b.mark.char
  const doubled = left === right
  if (a.join > probability * (doubled ? 1.55 : 1)) return
  if (doubled && (left === 't' || left === 'f')) {
    const from = a.strokes[1].at(-1)!, to = b.strokes[1][0]
    return [from, [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2 - 0.07], to]
  }
  if (!'acdehiklmnotu'.includes(left) || !'acdegilmnoprtu'.includes(right)) return
  const high = left === 'o'
  if (high && !'imnrtu'.includes(right)) return
  const source = a.strokes['it'.includes(left) ? 0 : a.strokes.length - 1]
  let start = source.at(-1)!
  if (high) {
    const exit = a.tip(7.55, 7.4)
    start = source.reduce((best, p) => distance(p, exit) < distance(best, exit) ? p : best)
  }
  const target = b.strokes[0]
  const entry = 'acdgo'.includes(right) ? b.tip(0.3, 4.7) :
    b.tip(right === 't' ? 2 : 0.2, right === 'e' ? 5.1 : high ? 8.5 : 6.6)
  const end = target.reduce((best, p) => distance(p, entry) < distance(best, entry) ? p : best)
  const dx = end[0] - start[0], dy = end[1] - start[1]
  if (dx < 0.45 || dx > 6.7 || (!high && dy > 0.2)) return
  const path = [start]
  const rise = high ? 0.6 : 0.22
  interpolate(path, [start[0] + dx * 0.32, start[1] + rise],
    [end[0] - dx * 0.18, end[1] - dy * 0.38], end)
  return path
}

// A proof can show a subset of letters without changing their original row,
// neighbors or word rhythm. The preview and exports always draw the full page.
export function* write(page: Page, style: Settings, selection?: ReadonlySet<Mark>): Generator<Stroke> {
  const rgb = [1, 3, 5].map(i => parseInt(style.color.slice(i, i + 2), 16))
  const tint = (tone: number) => rgb.map(c => Math.round(clamp(c + tone, 0, 255)))

  if (style.style === 'authentic') {
    for (const index of page.rows.keys()) {
      const letters = authenticRow(page, index, style)
      for (const letter of letters) {
        if (selection && !selection.has(letter.mark)) continue
        for (const stroke of letter.strokes) {
          if (stroke.outline.length < 4) continue
          yield {
            color: tint(stroke.tone),
            outline: stroke.outline,
            opacity: stroke.opacity,
            startAlpha: stroke.startAlpha,
            midAlpha: stroke.midAlpha,
            endAlpha: stroke.endAlpha,
            samples: stroke.samples,
            strokeSeed: stroke.strokeSeed,
            isJoin: stroke.isJoin,
            isDot: stroke.isDot,
            isCrossbar: stroke.isCrossbar,
            flickExit: stroke.flickExit,
            noStartBead: stroke.noStartBead,
            noEndBead: stroke.noEndBead,
          }
        }
      }
    }
    return
  }

  const strength = style.pressure / 65
  const links = style.style === 'classic' ? 0 : style.links / 100
  for (const index of page.rows.keys()) {
    const letters: (Letter | RegularLetter)[] = style.style === 'natural'
      ? planRow(page, index, style) : regularRow(page, index, style)
    for (const [i, letter] of letters.entries()) {
      const { tone, weight, strokes, mark } = letter
      if (selection && !selection.has(mark)) continue
      const pen = random(style.variation ? mark.seed ^ 0x76ff : 42)
      const next = letters[i + 1]
      const bridge = next && connection(letter, next, links * Math.min(1, style.variation / 65))
      if ('outlines' in letter) {
        for (const [j, outline] of letter.outlines.entries())
          yield { color: tint(letter.tones?.[j] ?? tone), outline }
      } else for (const path of strokes) {
        const cross = path.length > 1 && Math.abs(path.at(-1)![1] - path[0][1]) < 0.8 &&
          Math.abs(path.at(-1)![0] - path[0][0]) > 2
        const pressure = strength * ((pen() - 0.5) * 0.12 - (cross ? 0.035 : 0))
        const { outline, deposits } = ribbon(path, weight * (1 + pressure), strength, pen, false)
        yield { color: tint(tone - pressure * 60), outline }
        for (const blob of deposits) yield { color: tint(tone - 8 * strength), outline: blob }
      }
      if (bridge) {
        const { outline } = ribbon(bridge, (weight + next.weight) * 0.42, 0.55 + 0.45 * strength, pen, true)
        yield { color: tint(tone + 18), outline }
      }
    }
  }
}

// 300-DPI gel-pen cellulose-fiber wicking, dry lift-off starvation, and unified CIS flatbed scanner optics.
// Breaks smooth anti-aliased ink edges into directional 1-2px fiber wicking & dry paper-peak micro-skips,
// while adding subtle real CIS LED sub-pixel registration & optical MTF across high-contrast ink borders.
function applyScanInkFinish(
  ctx: CanvasRenderingContext2D,
  scale: number,
  pageSeed: number,
  bx0: number,
  by0: number,
  bx1: number,
  by1: number
) {
  const fullW = Math.round(sheet.width * scale)
  const fullH = Math.round(sheet.height * scale)
  const pad = Math.ceil(10 * scale)
  const rx = Math.max(0, Math.floor(bx0 * scale) - pad)
  const ry = Math.max(0, Math.floor(by0 * scale) - pad)
  const rw = Math.min(fullW - rx, Math.ceil((bx1 - bx0) * scale) + pad * 2)
  const rh = Math.min(fullH - ry, Math.ceil((by1 - by0) * scale) + pad * 2)
  if (rw < 3 || rh < 3) return

  const img = ctx.getImageData(rx, ry, rw, rh)
  const dst = img.data
  const src = new Uint8ClampedArray(dst)
  const stride = rw * 4
  const { fineA, fineB, tileA, tileB } = getToothData()
  const maskA = tileA - 1
  const offAX = pageSeed & maskA
  const offAY = (pageSeed >>> 3) & maskA
  const offBX = ((pageSeed >>> 5) % tileB + tileB) % tileB
  const offBY = ((pageSeed >>> 7) % tileB + tileB) % tileB

  for (let y = 1; y < rh - 1; y++) {
    const row = y * stride
    const ay = ((y + ry + offAY) & maskA) * tileA
    const by = (((y + ry + offBY) % tileB)) * tileB
    let ax = (1 + rx + offAX) & maskA
    let bx = (1 + rx + offBX) % tileB

    for (let x = 1; x < rw - 1; x++) {
      const idx = row + x * 4
      const sr = src[idx], sg = src[idx + 1], sb = src[idx + 2]
      const sum = sr + sg + sb
      if (sum > 600) {
        const nSum = Math.min(
          src[idx - 4] + src[idx - 3] + src[idx - 2],
          src[idx + 4] + src[idx + 5] + src[idx + 6],
          src[idx - stride] + src[idx - stride + 1] + src[idx - stride + 2],
          src[idx + stride] + src[idx + stride + 1] + src[idx + stride + 2]
        )
        if (nSum > 540) {
          ax = (ax + 1) & maskA
          if (++bx === tileB) bx = 0
          continue
        }
      }

      // Realistic 300-DPI CIS flatbed scanner MTF + whisper-subtle R/B sequential LED subpixel registration
      const lR = src[idx - 4], rR = src[idx + 4], uR = src[idx - stride], dR = src[idx + stride]
      const lG = src[idx - 3], rG = src[idx + 5], uG = src[idx - stride + 1], dG = src[idx + stride + 1]
      const lB = src[idx - 2], rB = src[idx + 6], uB = src[idx - stride + 2], dB = src[idx + stride + 2]

      const r = sr * 0.84 + lR * 0.055 + rR * 0.025 + (uR + dR) * 0.04
      const g = sg * 0.84 + (lG + rG + uG + dG) * 0.04
      const b = sb * 0.84 + lB * 0.025 + rB * 0.055 + (uB + dB) * 0.04

      const lum = (r + g + b) * 0.3333
      const inkWeight = clamp((236 - lum) / 205, 0, 1)
      const edgeBand = 4 * inkWeight * (1 - inkWeight)

      // Anisotropic cellulose-fiber wicking: dark fiber troughs wick ink 1-2px out,
      // bright fiber ridges push paper tooth irregularly into edges & starved lift-off tails
      const tooth = fineA[ay + ax] + fineB[by + bx]
      const gradX = Math.abs(lG - rG)
      const gradY = Math.abs(uG - dG)
      const edgeContrast = Math.min(1, (gradX + gradY) / 170)

      // Capillary pull of dark neighbor ink along a dark fiber trough right outside a stroke border
      let wickPull = 0
      if (tooth < -2.2 && lum > 85 && edgeContrast > 0.20) {
        const darkest = Math.min(lG, rG, uG, dG)
        if (darkest < 108) wickPull = (tooth + 1.8) * 3.5 * edgeContrast
      }

      // Physical 300-DPI flatbed scanner black-floor & dense carbon gel-pigment saturation:
      // Keeps single-pass gel ink velvety dark (~32-40) while double-pass crossings deepen subtly (~20-24, ~1.6x),
      // eliminating stark bimodal watercolor alpha-multiply jumps while preserving real crossing & ruling blends!
      const satR = r >= 76 ? r : 17.5 + (r / 76) * 58.5 * (0.44 + 0.56 * (r / 76))
      const satG = g >= 76 ? g : 18.5 + (g / 76) * 57.5 * (0.44 + 0.56 * (g / 76))
      const satB = b >= 76 ? b : 21.0 + (b / 76) * 55.0 * (0.44 + 0.56 * (b / 76))

      // High paper-tooth peaks break up fast lift-off / hairline / lighter ink into dry scratchy fibers
      const dryBreakup = tooth > 1.8 && lum > 44 && lum < 218 ? (tooth - 1.4) * 3.5 * (0.38 + 0.85 * edgeBand) : 0
      // Internal pigment grain inside solid gel strokes (breaks uniform digital flat fills)
      const coreGrain = tooth * (1.35 * inkWeight + 2.95 * edgeBand)
      const mod = coreGrain + dryBreakup + wickPull

      const rr = satR + mod
      const gg = satG + mod * 0.98
      const bb = satB + mod * 0.94
      dst[idx] = rr < 0 ? 0 : rr > 255 ? 255 : rr
      dst[idx + 1] = gg < 0 ? 0 : gg > 255 ? 255 : gg
      dst[idx + 2] = bb < 0 ? 0 : bb > 255 ? 255 : bb

      ax = (ax + 1) & maskA
      if (++bx === tileB) bx = 0
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.putImageData(img, rx, ry)
}

export function paint(ctx: CanvasRenderingContext2D, page: Page, style: Settings, paper: HTMLImageElement, scale: number) {
  if (style.paperTexture !== 'scanned') {
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, sheet.width, sheet.height)
    ctx.drawImage(paper, ...sheet.image)
    for (const { color, outline } of write(page, style)) {
      ctx.beginPath()
      for (const [x, y] of outline) ctx.lineTo(x, y)
      ctx.closePath()
      ctx.fillStyle = 'rgb(' + color.join(',') + ')'
      ctx.fill()
    }
    return
  }

  const pageSeed = (page.rows.find(r => r.marks.length)?.marks[0].seed ?? 0x51a9d) ^ (page.template * 7919)
  const skewRad = scanSkewRad(pageSeed)
  drawScannedPaper(ctx, page.template, scale, skewRad)

  ctx.save()
  applyScanTransform(ctx, scale, skewRad)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'

  const pressureFactor = clamp(style.pressure / 65, 0, 1.5)
  let bx0 = sheet.width, by0 = sheet.height, bx1 = 0, by1 = 0

  for (const stroke of write(page, style)) {
    const {
      color, outline, opacity, startAlpha, midAlpha, endAlpha, samples,
      strokeSeed, isJoin, isDot, isCrossbar, flickExit, noStartBead, noEndBead,
    } = stroke
    const [r, g, b] = color
    const alpha = opacity ?? (isJoin ? 0.74 : 0.925)

    ctx.globalCompositeOperation = 'multiply'
    ctx.beginPath()
    for (let i = 0; i < outline.length; i++) {
      const [x, y] = outline[i]
      if (x < bx0) bx0 = x
      if (x > bx1) bx1 = x
      if (y < by0) by0 = y
      if (y > by1) by1 = y
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.closePath()

    // 1. Dense 300-DPI gel ink with seamless within-stroke start/mid/lift-off starvation
    if (
      samples &&
      samples.length >= 4 &&
      !isDot &&
      startAlpha !== undefined &&
      midAlpha !== undefined &&
      endAlpha !== undefined &&
      (Math.abs(startAlpha - endAlpha) > 0.03 || Math.abs(midAlpha - endAlpha) > 0.03)
    ) {
      const p0 = samples[0]
      const p1 = samples[samples.length - 1]
      if (Math.hypot(p1.x - p0.x, p1.y - p0.y) > 1.2) {
        const grad = ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y)
        grad.addColorStop(0, `rgba(${r},${g},${b},${startAlpha.toFixed(3)})`)
        grad.addColorStop(0.55, `rgba(${r},${g},${b},${midAlpha.toFixed(3)})`)
        grad.addColorStop(1, `rgba(${r},${g},${b},${endAlpha.toFixed(3)})`)
        ctx.fillStyle = grad
      } else {
        ctx.fillStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`
      }
    } else {
      ctx.fillStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`
    }
    ctx.fill()

    // 2. Subtle organic gel-pen capillary dwell at stationary dots, pen-down starts, firm stops,
    //    and acute direction reversals (calm alpha ~0.14 so stems/w-peaks feel authentic without polka-dot stamps)
    if (samples && !isJoin && pressureFactor > 0.15) {
      const poolAlpha = ((isDot ? 0.24 : 0.14) * Math.min(1.1, pressureFactor)).toFixed(3)
      ctx.fillStyle = `rgba(${Math.max(0, r - 6)},${Math.max(0, g - 6)},${Math.max(0, b - 4)},${poolAlpha})`
      const last = samples.length - 1
      ctx.beginPath()
      let hasPool = false
      if (isDot) {
        const s = samples[Math.floor(last * 0.5)], pr = s.radius * 0.86
        ctx.moveTo(s.x + pr, s.y)
        ctx.arc(s.x, s.y, pr, 0, Math.PI * 2)
        hasPool = true
      } else {
        if (!noStartBead && samples[0].radius > 0.24) {
          const s = samples[0], pr = s.radius * 0.82
          ctx.moveTo(s.x + pr, s.y)
          ctx.arc(s.x, s.y, pr, 0, Math.PI * 2)
          hasPool = true
        }
        if (!noEndBead && !flickExit && samples[last].radius > 0.26) {
          const s = samples[last], pr = s.radius * 0.82
          ctx.moveTo(s.x + pr, s.y)
          ctx.arc(s.x, s.y, pr, 0, Math.PI * 2)
          hasPool = true
        }
        // Only acute hairpin direction reversals (M, N, A, k, z, sharp v/w turns)
        let lastCornerIdx = -4
        for (let k = 2; k < last - 1; k++) {
          if (k - lastCornerIdx >= 4 && samples[k].corner > 0.65) {
            const s = samples[k], pr = s.radius * 0.82
            ctx.moveTo(s.x + pr, s.y)
            ctx.arc(s.x, s.y, pr, 0, Math.PI * 2)
            lastCornerIdx = k
            hasPool = true
          }
        }
      }
      if (hasPool) ctx.fill()
    }

    // 3. Authentic 0.5mm gel-pen rollerball micro-imperfections:
    //    (a) Subtle center-track railroading (~9% of longer strokes: faint pale-gray central ball groove, never hollow!)
    //    (b) Sparse dry touchdown / fast-curve ball-skip starvation (~3% of strokes)
    //    (c) Sparse sporadic wet-gel dwell micro-beads (~2.5% of firm stops — ~10-14 across an A4 page)
    if (samples && !isJoin && !isDot && strokeSeed !== undefined) {
      const impRng = random(strokeSeed ^ 0x4b12d9)
      const railRoll = impRng()
      if (samples.length >= 12 && !isCrossbar && railRoll < 0.09) {
        const s0 = Math.floor(samples.length * (0.20 + impRng() * 0.34))
        const s1 = Math.min(samples.length - 2, s0 + Math.max(3, Math.floor(samples.length * (0.16 + impRng() * 0.18))))
        if (s1 > s0 + 1) {
          ctx.globalCompositeOperation = 'source-over'
          ctx.strokeStyle = `rgba(196,194,188,${(0.28 + impRng() * 0.16).toFixed(3)})`
          ctx.lineWidth = Math.max(0.14, samples[s0].radius * 0.28)
          ctx.beginPath()
          ctx.moveTo(samples[s0].x, samples[s0].y)
          for (let k = s0 + 1; k <= s1; k++) ctx.lineTo(samples[k].x, samples[k].y)
          ctx.stroke()
        }
      } else if (samples.length >= 8 && railRoll >= 0.09 && railRoll < 0.12) {
        // Sparse dry touchdown start or mid-curve ball-skip starvation
        const dryStart = impRng() < 0.55
        const k0 = dryStart ? 0 : Math.floor(samples.length * (0.28 + impRng() * 0.40))
        const k1 = Math.min(samples.length - 1, k0 + 2)
        if (k1 > k0) {
          ctx.globalCompositeOperation = 'source-over'
          ctx.strokeStyle = `rgba(226,224,218,${(0.38 + impRng() * 0.16).toFixed(3)})`
          ctx.lineWidth = Math.max(0.32, samples[k0].radius * 0.85)
          ctx.beginPath()
          ctx.moveTo(samples[k0].x, samples[k0].y)
          for (let k = k0 + 1; k <= k1; k++) ctx.lineTo(samples[k].x, samples[k].y)
          ctx.stroke()
        }
      } else if (!flickExit && !noEndBead && samples.length >= 6 && railRoll > 0.972) {
        // Sparse random wet-gel micro-bead at a firm pen lift/stop
        const s = samples[samples.length - 1]
        const br = s.radius * (1.26 + impRng() * 0.16)
        ctx.globalCompositeOperation = 'multiply'
        ctx.fillStyle = `rgba(${Math.max(0, r - 12)},${Math.max(0, g - 12)},${Math.max(0, b - 10)},0.48)`
        ctx.beginPath()
        ctx.arc(s.x, s.y, br, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }
  ctx.restore()

  if (bx1 > bx0 && by1 > by0) {
    applyScanInkFinish(ctx, scale, pageSeed, bx0, by0, bx1, by1)
  }
}

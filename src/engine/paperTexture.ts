import { grids, sheet } from './paper.ts'
import { random } from './random.ts'

// Procedural high-definition flatbed-scanned four-line three-grid exercise paper.
// Renders crisp 1:1 native cellulose paper fibers (no upsampling blur), realistic
// 0.38-0.52 deg physical flatbed scan placement skew, offset-printed ruling lines
// with per-row dash phase variation & toner/ink grain, whisper-faint reverse-side
// double-sided sheet show-through, and subtle binding-edge illumination shading.

const TILE_A = 512
const TILE_B = 389 // Coprime with 512 -> non-repeating over >199,000 px

type FiberTiles = {
  fineA: Int8Array
  fineB: Int8Array
  cloudA: Int8Array
  cloudB: Int8Array
  warmth: Int8Array
}

let sharedTiles: FiberTiles | null = null

function makePeriodicCloud(size: number, grid: number, amp: number, rng: () => number): Int8Array {
  const coarse = new Float32Array(grid * grid)
  for (let i = 0; i < coarse.length; i++) coarse[i] = (rng() * 2 - 1) * amp
  const out = new Int8Array(size * size)
  const step = grid / size
  for (let y = 0; y < size; y++) {
    const gy = y * step
    const y0 = Math.floor(gy) % grid
    const y1 = (y0 + 1) % grid
    const fy = gy - Math.floor(gy)
    const sy = fy * fy * (3 - 2 * fy)
    const r0 = y0 * grid, r1 = y1 * grid
    for (let x = 0; x < size; x++) {
      const gx = x * step
      const x0 = Math.floor(gx) % grid
      const x1 = (x0 + 1) % grid
      const fx = gx - Math.floor(gx)
      const sx = fx * fx * (3 - 2 * fx)
      const top = coarse[r0 + x0] * (1 - sx) + coarse[r0 + x1] * sx
      const bot = coarse[r1 + x0] * (1 - sx) + coarse[r1 + x1] * sx
      out[y * size + x] = Math.round(top * (1 - sy) + bot * sy)
    }
  }
  return out
}

function getFiberTiles(): FiberTiles {
  if (sharedTiles) return sharedTiles
  const rngA = random(0x4a7b2c1d)
  const rngB = random(0x9e31f4a5)
  const maskA = TILE_A - 1

  const acc = new Float32Array(TILE_A * TILE_A)
  const warmAcc = new Float32Array(TILE_A * TILE_A)

  // Subtle non-repeating wood-pulp cloud formation across coprime TILE_A (512) + TILE_B (389)
  const cloudA = makePeriodicCloud(TILE_A, 16, 1.7, rngA)
  const cloudFine = makePeriodicCloud(TILE_A, 36, 1.2, rngA)
  for (let i = 0; i < cloudA.length; i++) {
    cloudA[i] = Math.max(-4, Math.min(4, cloudA[i] + cloudFine[i]))
  }
  const cloudB = makePeriodicCloud(TILE_B, 13, 1.6, rngB)

  for (let i = 0; i < acc.length; i++) {
    acc[i] = (rngA() * 2 - 1) * 1.3
    warmAcc[i] = (rngA() * 2 - 1) * 1.2
  }

  // ~6,800 crisp 1:1 directional cellulose paper fibers (10-34px strands clearly perceptible at 300 DPI)
  for (let f = 0; f < 6800; f++) {
    let x = rngA() * TILE_A
    let y = rngA() * TILE_A
    const bias = rngA() < 0.72 ? (rngA() < 0.65 ? Math.PI * 0.5 : 0) : rngA() * Math.PI * 2
    const angle = bias + (rngA() - 0.5) * 0.42
    const len = 10 + Math.floor(rngA() * 25)
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    const shade = (rngA() < 0.60 ? -1 : 1) * (2.2 + rngA() * 3.8)
    const wTint = (rngA() - 0.28) * 2.1
    for (let s = 0; s < len; s++) {
      const ix = Math.floor(x) & maskA
      const iy = Math.floor(y) & maskA
      const env = Math.sin(((s + 0.5) / len) * Math.PI)
      const idx = iy * TILE_A + ix
      acc[idx] += shade * env
      warmAcc[idx] += wTint * env
      x += dx
      y += dy
    }
  }

  const fineA = new Int8Array(TILE_A * TILE_A)
  const warmth = new Int8Array(TILE_A * TILE_A)
  for (let y = 0; y < TILE_A; y++) {
    const ym = (y - 1) & maskA
    const yp = (y + 1) & maskA
    const r0 = y * TILE_A, rM = ym * TILE_A, rP = yp * TILE_A
    for (let x = 0; x < TILE_A; x++) {
      const xm = (x - 1) & maskA
      const xp = (x + 1) & maskA
      const v =
        acc[r0 + x] * 0.76 +
        (acc[r0 + xm] + acc[r0 + xp] + acc[rM + x] + acc[rP + x]) * 0.06
      const speck = rngA() > 0.99964 ? -18 : 0
      fineA[r0 + x] = Math.max(-28, Math.min(22, Math.round(v + speck)))
      warmth[r0 + x] = Math.max(-9, Math.min(9, Math.round(warmAcc[r0 + x])))
    }
  }

  // Second coprime cellulose micro-weave tile (389x389)
  const rawB = new Float32Array(TILE_B * TILE_B)
  for (let i = 0; i < rawB.length; i++) rawB[i] = (rngB() * 2 - 1) * 1.1
  for (let f = 0; f < 2600; f++) {
    let x = rngB() * TILE_B
    let y = rngB() * TILE_B
    const angle = (rngB() < 0.60 ? 0 : rngB() * Math.PI * 2) + (rngB() - 0.5) * 0.45
    const len = 8 + Math.floor(rngB() * 20)
    const dx = Math.cos(angle), dy = Math.sin(angle)
    const shade = (rngB() - 0.54) * 3.8
    for (let s = 0; s < len; s++) {
      const ix = ((Math.floor(x) % TILE_B) + TILE_B) % TILE_B
      const iy = ((Math.floor(y) % TILE_B) + TILE_B) % TILE_B
      rawB[iy * TILE_B + ix] += shade * Math.sin(((s + 0.5) / len) * Math.PI)
      x += dx
      y += dy
    }
  }
  const fineB = new Int8Array(TILE_B * TILE_B)
  for (let y = 0; y < TILE_B; y++) {
    const ym = y === 0 ? TILE_B - 1 : y - 1
    const yp = y === TILE_B - 1 ? 0 : y + 1
    for (let x = 0; x < TILE_B; x++) {
      const xm = x === 0 ? TILE_B - 1 : x - 1
      const xp = x === TILE_B - 1 ? 0 : x + 1
      const v =
        rawB[y * TILE_B + x] * 0.72 +
        (rawB[y * TILE_B + xm] + rawB[y * TILE_B + xp] + rawB[ym * TILE_B + x] + rawB[yp * TILE_B + x]) * 0.07
      fineB[y * TILE_B + x] = Math.max(-18, Math.min(18, Math.round(v)))
    }
  }

  sharedTiles = { fineA, fineB, cloudA, cloudB, warmth }
  return sharedTiles
}

export function getToothData() {
  const { fineA, fineB } = getFiberTiles()
  return { fineA, fineB, tileA: TILE_A, tileB: TILE_B }
}

// Genuine physical flatbed-scanner paper placement tilt (~0.40-0.52 deg).
// Clearly breaks 0.000-deg digital horizontal alignment even in 1:1 detail crops,
// while staying completely tidy and comfortable to read on the full sheet.
export function scanSkewRad(pageSeed: number): number {
  const rng = random(pageSeed ^ 0x2c9e15)
  const sign = rng() < 0.5 ? -1 : 1
  const deg = sign * (0.38 + rng() * 0.14)
  return (deg * Math.PI) / 180
}

export function applyScanTransform(ctx: CanvasRenderingContext2D, scale: number, skewRad: number) {
  const cx = (sheet.width * scale) * 0.5
  const cy = (sheet.height * scale) * 0.5
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.translate(cx, cy)
  ctx.rotate(skewRad)
  ctx.translate(-cx, -cy)
  ctx.scale(scale, scale)
}

const paperCache = new Map<string, ImageData>()

// Fast 1:1 native-resolution cellulose fiber + asymmetric flatbed illumination substrate.
function buildSubstratePixels(out: Uint8ClampedArray, width: number, height: number, sheetSeed: number) {
  const { fineA, fineB, cloudA, cloudB, warmth } = getFiberTiles()
  const rng = random(sheetSeed ^ 0x61b293)

  // Naturally asymmetric flatbed illumination (left notebook binding shadow, gentle diagonal lamp falloff — NO symmetric vignette!)
  const tiltX = 2.4 + (rng() - 0.35) * 3.8
  const tiltY = -1.8 + (rng() - 0.5) * 3.4
  const colBand = new Float32Array(width)
  let cWalk = 0
  for (let x = 0; x < width; x++) {
    cWalk = 0.88 * cWalk + (rng() * 2 - 1) * 0.32
    const u = x / Math.max(1, width - 1)
    const spine = u < 0.11 ? -8.6 * ((1 - u / 0.11) ** 2.2) : 0
    colBand[x] = tiltX * (u - 0.5) + spine + cWalk
  }

  const baseR = 247
  const baseG = 245
  const baseB = 239
  const offAX = Math.floor(rng() * TILE_A)
  const offAY = Math.floor(rng() * TILE_A)
  const offBX = Math.floor(rng() * TILE_B)
  const offBY = Math.floor(rng() * TILE_B)
  const maskA = TILE_A - 1

  let byIdx = offBY % TILE_B
  for (let y = 0; y < height; y++) {
    const v = y / Math.max(1, height - 1)
    const yLight = tiltY * (v - 0.5) + (v > 0.94 ? -2.2 * (((v - 0.94) / 0.06) ** 2) : 0)
    const ay = ((y + offAY) & maskA) * TILE_A
    const by = byIdx * TILE_B
    if (++byIdx === TILE_B) byIdx = 0

    let bx = offBX % TILE_B
    let ax = offAX & maskA
    let idx = y * width * 4

    for (let x = 0; x < width; x++) {
      const aIdx = ay + ax
      const bIdx = by + bx
      const cloud = cloudA[aIdx] * 0.45 + cloudB[bIdx] * 0.45
      const delta = yLight + colBand[x] + cloud + fineA[aIdx] * 0.78 + fineB[bIdx] * 0.62
      const w = warmth[aIdx] + cloud * 0.12

      const r = baseR + delta + w * 0.42
      const g = baseG + delta + w * 0.14
      const b = baseB + delta - w * 0.52
      out[idx] = r < 0 ? 0 : r > 255 ? 255 : r
      out[idx + 1] = g < 0 ? 0 : g > 255 ? 255 : g
      out[idx + 2] = b < 0 ? 0 : b > 255 ? 255 : b
      out[idx + 3] = 255
      idx += 4

      ax = (ax + 1) & maskA
      if (++bx === TILE_B) bx = 0
    }
  }
}

// Offset-printed four-line three-grid ruling with:
// - Discernible whisper-faint reverse-side double-sided sheet ruling ghosting
// - Per-row randomized dash phase (breaks vertical dash columns)
// - Litho press ink-density fluctuation & matte paper-fiber absorption
// - Sparse realistic curved micro-lint fibers & wood-pulp flecks
function drawOffsetRuling(
  ctx: CanvasRenderingContext2D,
  template: 0 | 1,
  scale: number,
  skewRad: number,
  sheetSeed: number
) {
  const rng = random(sheetSeed ^ 0x3f841b)
  ctx.save()
  applyScanTransform(ctx, scale, skewRad)
  ctx.globalCompositeOperation = 'multiply'
  ctx.lineCap = 'butt'

  // 1. Subtle physical reverse-side ruling show-through of double-sided 70gsm exercise sheet
  const revDx = 3.8, revDy = 5.2
  ctx.strokeStyle = 'rgba(136,158,151,0.068)'
  ctx.lineWidth = 1.45
  ctx.beginPath()
  for (const [top, , base, bottom] of grids[template]) {
    for (const yy of [top, base, bottom]) {
      ctx.moveTo(55 + revDx, yy + revDy)
      ctx.lineTo(540 + revDx, yy + revDy)
    }
  }
  ctx.stroke()

  ctx.strokeStyle = 'rgba(132,154,148,0.088)'
  ctx.lineWidth = 0.62
  ctx.beginPath()
  for (const [top, , base, bottom] of grids[template]) {
    for (const yy of [top, base, bottom]) {
      ctx.moveTo(55 + revDx, yy + revDy)
      ctx.lineTo(540 + revDx, yy + revDy)
    }
  }
  ctx.stroke()

  function solidPrintedLine(
    x0: number,
    y: number,
    x1: number,
    rgb: [number, number, number],
    weight: number,
    baseAlpha: number
  ) {
    const [r, g, b] = rgb
    ctx.setLineDash([])
    // Soft litho press edge scatter
    ctx.strokeStyle = `rgba(${r},${g},${b},${(baseAlpha * 0.16).toFixed(3)})`
    ctx.lineWidth = weight + 0.42
    ctx.beginPath()
    ctx.moveTo(x0, y)
    ctx.lineTo(x1, y)
    ctx.stroke()

    const segs = 24
    const span = (x1 - x0) / segs
    for (let s = 0; s < segs; s++) {
      const a = Math.max(0.42, Math.min(0.95, baseAlpha * (0.80 + rng() * 0.32)))
      ctx.strokeStyle = `rgba(${r},${g},${b},${a.toFixed(3)})`
      ctx.lineWidth = weight * (0.88 + rng() * 0.24)
      ctx.beginPath()
      ctx.moveTo(x0 + s * span, y + (rng() - 0.5) * 0.11)
      ctx.lineTo(x0 + (s + 1) * span + (s < segs - 1 ? 0.12 : 0), y + (rng() - 0.5) * 0.11)
      ctx.stroke()
    }
  }

  // Offset-printed dashed midline with per-row phase offset (zero vertical column lock!)
  function dashedPrintedLine(
    x0: number,
    y: number,
    x1: number,
    rgb: [number, number, number],
    weight: number,
    baseAlpha: number
  ) {
    const [r, g, b] = rgb
    ctx.setLineDash([])
    const pitch = 4.95 + rng() * 0.24
    const phase = rng() * pitch
    const buckets: [number, number, number][][] = [[], [], []]
    for (let x = x0 + phase * 0.6; x < x1 - 1.2; x += pitch) {
      const bIdx = Math.floor(rng() * 3)
      const len = 2.15 + rng() * 0.52
      const dy = (rng() - 0.5) * 0.14
      buckets[bIdx].push([x, Math.min(x1, x + len), y + dy])
    }
    const alphas = [baseAlpha * 0.72, baseAlpha * 0.92, baseAlpha * 1.10]
    const widths = [weight * 0.88, weight * 1.0, weight * 1.14]
    for (let k = 0; k < 3; k++) {
      ctx.strokeStyle = `rgba(${r},${g},${b},${Math.min(0.94, alphas[k]).toFixed(3)})`
      ctx.lineWidth = widths[k]
      ctx.beginPath()
      for (const [xa, xb, yy] of buckets[k]) {
        ctx.moveTo(xa, yy)
        ctx.lineTo(xb, yy)
      }
      ctx.stroke()
    }
  }

  // Offset-printed open-book header icon (soft litho sage ink on rough uncoated paper)
  ctx.setLineDash([])
  ctx.strokeStyle = 'rgba(78,128,114,0.22)'
  ctx.lineWidth = 1.95
  for (const d of [-1, 1]) {
    ctx.beginPath()
    ctx.moveTo(69, 57)
    ctx.quadraticCurveTo(69 + 4 * d, 54, 69 + 10 * d, 55)
    ctx.lineTo(69 + 10 * d, 65)
    ctx.quadraticCurveTo(69 + 4 * d, 64, 69, 67)
    ctx.closePath()
    ctx.stroke()
  }
  ctx.strokeStyle = 'rgba(72,120,106,0.68)'
  ctx.lineWidth = 1.10
  for (const d of [-1, 1]) {
    ctx.beginPath()
    ctx.moveTo(69, 57)
    ctx.quadraticCurveTo(69 + 4 * d, 54, 69 + 10 * d, 55)
    ctx.lineTo(69 + 10 * d, 65)
    ctx.quadraticCurveTo(69 + 4 * d, 64, 69, 67)
    ctx.closePath()
    ctx.stroke()
  }

  solidPrintedLine(89, 65, 212, [148, 174, 166], 0.62, 0.80)
  for (const x of [427, 469, 505]) solidPrintedLine(x, 65, x + 30, [148, 174, 166], 0.62, 0.80)

  for (const [top, mid, base, bottom] of grids[template]) {
    solidPrintedLine(55, top, 540, [160, 183, 176], 0.54, 0.80)
    dashedPrintedLine(55, mid, 540, [170, 192, 185], 0.45, 0.74)
    solidPrintedLine(55, base, 540, [132, 162, 152], 0.57, 0.85)
    solidPrintedLine(55, bottom, 540, [160, 183, 176], 0.54, 0.80)
  }
  solidPrintedLine(55, 804, 540, [202, 214, 208], 0.48, 0.76)

  // Authentic 70gsm uncoated exercise-paper microscopic wood-pulp flecks & faint curved cellulose micro-lint hairs
  for (let k = 0; k < 14; k++) {
    const sx = 22 + rng() * 550
    const sy = 26 + rng() * 790
    const ang = rng() * Math.PI * 2
    const len = 0.8 + rng() * 1.9
    ctx.strokeStyle = `rgba(118,108,94,${(0.18 + rng() * 0.22).toFixed(3)})`
    ctx.lineWidth = 0.16 + rng() * 0.14
    ctx.beginPath()
    ctx.moveTo(sx, sy)
    ctx.quadraticCurveTo(
      sx + Math.cos(ang + 0.55) * len * 0.55,
      sy + Math.sin(ang + 0.55) * len * 0.55,
      sx + Math.cos(ang) * len,
      sy + Math.sin(ang) * len
    )
    ctx.stroke()
  }
  for (let k = 0; k < 45; k++) {
    const sx = 20 + rng() * 555
    const sy = 24 + rng() * 792
    const rx = 0.16 + rng() * 0.26
    const ry = 0.12 + rng() * 0.20
    ctx.fillStyle = `rgba(122,110,94,${(0.20 + rng() * 0.24).toFixed(3)})`
    ctx.beginPath()
    ctx.ellipse(sx, sy, rx, ry, rng() * Math.PI, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

// Break up printed ruling & icon pixels with underlying 1:1 cellulose fiber grain
// + subtle offset halftone screen mottling & optical scanner MTF so rulings look physically printed.
function granulateRulingPixels(img: ImageData, sheetSeed: number) {
  const { fineA, fineB } = getFiberTiles()
  const data = img.data
  const src = new Uint8ClampedArray(data)
  const w = img.width, h = img.height
  const stride = w * 4
  const maskA = TILE_A - 1
  const offAX = sheetSeed & maskA
  const offAY = (sheetSeed >>> 4) & maskA
  const offBX = (sheetSeed >>> 7) % TILE_B
  const offBY = (sheetSeed >>> 10) % TILE_B
  for (let y = 1; y < h - 1; y++) {
    const ay = ((y + offAY) & maskA) * TILE_A
    const by = ((y + offBY) % TILE_B) * TILE_B
    let ax = (1 + offAX) & maskA
    let bx = (1 + offBX) % TILE_B
    let idx = y * stride + 4
    for (let x = 1; x < w - 1; x++) {
      const r = src[idx], g = src[idx + 1], b = src[idx + 2]
      if (r < 235) {
        const mr = r * 0.74 + (src[idx - 4] + src[idx + 4] + src[idx - stride] + src[idx + stride]) * 0.065
        const mg = g * 0.74 + (src[idx - 3] + src[idx + 5] + src[idx - stride + 1] + src[idx + stride + 1]) * 0.065
        const mb = b * 0.74 + (src[idx - 2] + src[idx + 6] + src[idx - stride + 2] + src[idx + stride + 2]) * 0.065
        const tooth = fineA[ay + ax] + fineB[by + bx]
        // Subtle 45-deg offset litho micro-halftone dot modulation on printed green ink
        const ht = (((x + y) & 1) === 0 ? -4.5 : 4.5) * Math.min(1, (235 - r) / 70)
        const pinhole = tooth > 5 ? (tooth - 4.0) * 2.8 : 0
        const mod = tooth * 1.75 + pinhole + ht
        const nr = mr + mod
        const ng = mg + mod * 0.92
        const nb = mb + mod * 0.88
        data[idx] = nr < 0 ? 0 : nr > 255 ? 255 : nr
        data[idx + 1] = ng < 0 ? 0 : ng > 255 ? 255 : ng
        data[idx + 2] = nb < 0 ? 0 : nb > 255 ? 255 : nb
      }
      ax = (ax + 1) & maskA
      if (++bx === TILE_B) bx = 0
      idx += 4
    }
  }
}

export function drawScannedPaper(
  ctx: CanvasRenderingContext2D,
  template: 0 | 1,
  scale: number,
  skewRad: number
) {
  const w = Math.round(sheet.width * scale)
  const h = Math.round(sheet.height * scale)
  const skewKey = Math.round(skewRad * 10000)
  const key = `${w}x${h}:${skewKey}`
  let cached = paperCache.get(key)
  if (!cached) {
    const sheetSeed = 0x13579bdf ^ skewKey
    const img = ctx.createImageData(w, h)
    buildSubstratePixels(img.data, w, h, sheetSeed)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.putImageData(img, 0, 0)
    drawOffsetRuling(ctx, template, scale, skewRad, sheetSeed)
    cached = ctx.getImageData(0, 0, w, h)
    granulateRulingPixels(cached, sheetSeed)
    ctx.putImageData(cached, 0, 0)
    if (paperCache.size > 4) paperCache.clear()
    paperCache.set(key, cached)
    return
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.putImageData(cached, 0, 0)
}

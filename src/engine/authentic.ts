import { authenticForms } from './authenticForms.ts'
import { authenticScale, grids, random, type Mark, type Page, type Settings } from './layout.ts'
import { interpolate, type Point } from './motion.ts'

export type InkSample = {
  x: number
  y: number
  radius: number
  density: number
  speed: number
  corner: number
}

export type AuthenticStroke = {
  samples: InkSample[]
  outline: Point[]
  tone: number
  opacity: number
  startAlpha: number
  midAlpha: number
  endAlpha: number
  strokeSeed: number
  isJoin?: boolean
  isDot?: boolean
  isCrossbar?: boolean
  flickExit?: boolean
  noStartBead?: boolean
  noEndBead?: boolean
}

export type AuthenticLetter = {
  mark: Mark
  form: number
  baseline: number
  height: number
  slant: number
  weight: number
  tone: number
  tip: (x: number, y: number) => Point
  strokes: AuthenticStroke[]
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const dist = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1])

type Command = { op: string; points: Point[] }
const parsedCache = new Map<string, Command[][]>()

function parseForm(form: string): Command[][] {
  const cached = parsedCache.get(form)
  if (cached) return cached
  const paths = form.split('/').map(path => {
    const tokens = path.trim().split(/\s+/)
    const segments: Command[] = []
    let at = 0
    while (at < tokens.length) {
      const op = at === 0 ? 'M' : tokens[at][0]
      if (op !== 'M') tokens[at] = tokens[at].slice(1)
      const count = op === 'C' ? 3 : op === 'Q' ? 2 : 1
      const points: Point[] = []
      for (let i = 0; i < count; i++) points.push([Number(tokens[at++]), Number(tokens[at++])])
      segments.push({ op, points })
    }
    return segments
  })
  parsedCache.set(form, paths)
  return paths
}

// Uniform arc-length resampling in pen coordinates so noise and velocity
// depend on real stroke distance rather than Bezier control-point spacing.
const resampledCache = new Map<string, Point[][]>()

export function sampleForm(form: string, step = 0.42): Point[][] {
  const key = form + '@' + step
  const cached = resampledCache.get(key)
  if (cached) return cached
  const strokes = parseForm(form).map(path => {
    const dense: Point[] = [path[0].points[0]]
    for (const { op, points } of path.slice(1)) {
      const [a, b = a, c = b] = points
      interpolate(dense, a, b, c, op, 0.22)
    }
    if (dense.length < 2) return dense
    const cum = [0]
    for (let i = 1; i < dense.length; i++) cum.push(cum[i - 1] + dist(dense[i - 1], dense[i]))
    const total = cum[cum.length - 1]
    if (total < 0.01) return [dense[0], dense[dense.length - 1]]
    const count = Math.max(2, Math.round(total / step))
    const out: Point[] = [dense[0]]
    let k = 1
    for (let i = 1; i < count; i++) {
      const target = (total * i) / count
      while (k < cum.length - 1 && cum[k] < target) k++
      const seg = Math.max(1e-6, cum[k] - cum[k - 1])
      const t = clamp((target - cum[k - 1]) / seg, 0, 1)
      out.push([mix(dense[k - 1][0], dense[k][0], t), mix(dense[k - 1][1], dense[k][1], t)])
    }
    out.push(dense[dense.length - 1])
    return out
  })
  resampledCache.set(key, strokes)
  return strokes
}

// Smooth band-limited 1D value noise (cubic Hermite) parameterized by arc-length.
function makeSmoothNoise(seed: number, wavelength: number) {
  const rng = random(seed)
  const knots = Array.from({ length: 48 }, () => rng() * 2 - 1)
  return (s: number) => {
    const u = Math.abs(s) / wavelength
    const i = Math.floor(u) % (knots.length - 1)
    const f = u - Math.floor(u)
    const e = f * f * (3 - 2 * f)
    return mix(knots[i], knots[i + 1], e)
  }
}

// Split ONLY at true ~150-180 deg vertical stem retraces (a, b, d, g, h, m, n, p, q, r, u)
// so angular peaks (w, v, M, N, z) stay clean single strokes with zero vertex blobs.
function splitAtReversals(pts: Point[]): Point[][] {
  if (pts.length < 7) return [pts]
  const cuts: number[] = []
  let lastCut = 0
  for (let j = 2; j < pts.length - 2; j++) {
    if (j - lastCut < 3) continue
    const vx1 = pts[j][0] - pts[j - 2][0], vy1 = pts[j][1] - pts[j - 2][1]
    const vx2 = pts[j + 2][0] - pts[j][0], vy2 = pts[j + 2][1] - pts[j][1]
    const m1 = Math.hypot(vx1, vy1), m2 = Math.hypot(vx2, vy2)
    if (m1 > 0.08 && m2 > 0.08) {
      const dot = (vx1 * vx2 + vy1 * vy2) / (m1 * m2)
      if (dot < -0.84) {
        cuts.push(j)
        lastCut = j
      }
    }
  }
  if (!cuts.length) return [pts]
  const parts: Point[][] = []
  let start = 0
  for (const c of cuts) {
    parts.push(pts.slice(start, c + 1))
    start = c
  }
  parts.push(pts.slice(start))
  return parts.filter(p => p.length >= 2)
}

// Build an organic 0.5mm rollerball ribbon polygon with independent micro edge roughness
// and realistic blunt/rounded ball-tip caps (NEVER impossible geometric razor needles!).
function samplesToOutline(samples: InkSample[], isDot: boolean, isIDot: boolean, seed: number, variation: number): Point[] {
  const n = samples.length - 1
  if (n < 1) return []
  const rng = random(seed ^ 0x71b3d)
  if (isDot) {
    // Authentic neat Hengshui dot anatomy:
    // ~55% compact pressed dot / soft oval, ~25% short downward-right (\) stab tick, ~20% short upward-right (/) flick
    const a = samples[0], b = samples[n]
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2
    const dx = b.x - a.x, dy = b.y - a.y
    const span = Math.hypot(dx, dy)
    const kind = isIDot ? rng() : 0.0
    const isBackStab = isIDot && kind >= 0.55 && kind < 0.80
    const isFwdFlick = isIDot && kind >= 0.80
    const angle = isBackStab
      ? (0.42 + rng() * 0.48)
      : isFwdFlick
        ? (-0.40 - rng() * 0.42)
        : (rng() - 0.5) * 0.90 * variation
    const rx = (isBackStab || isFwdFlick)
      ? a.radius * (1.28 + rng() * 0.28)
      : Math.max(a.radius * 1.08, span * 0.24 + a.radius * 0.90)
    const ry = a.radius * ((isBackStab || isFwdFlick) ? 0.78 + rng() * 0.14 : 0.96 + rng() * 0.16)
    const cos = Math.cos(angle), sin = Math.sin(angle)
    return Array.from({ length: 12 }, (_, k): Point => {
      const th = (k * Math.PI * 2) / 12
      const wobble = 1 + (rng() - 0.5) * 0.14 * variation
      const lx = Math.cos(th) * rx * wobble, ly = Math.sin(th) * ry * wobble
      return [cx + lx * cos - ly * sin, cy + lx * sin + ly * cos]
    })
  }

  const edgeNoiseL = makeSmoothNoise(seed ^ 0x11c4f, 1.25)
  const edgeNoiseR = makeSmoothNoise(seed ^ 0x22d5e, 1.25)
  const rough = 0.095 * clamp(variation, 0, 1.4)
  const upper: Point[] = []
  const lower: Point[] = []
  const head: Point[] = []
  const tail: Point[] = []

  let sAcc = 0
  for (let j = 0; j <= n; j++) {
    const s = samples[j]
    if (j > 0) sAcc += Math.hypot(s.x - samples[j - 1].x, s.y - samples[j - 1].y)
    const p = samples[Math.max(0, j - 1)]
    const q = samples[Math.min(n, j + 1)]
    const angle = Math.atan2(q.y - p.y, q.x - p.x)
    const cos = Math.cos(angle), sin = Math.sin(angle)
    const rL = Math.max(0.11, s.radius * (1 + rough * edgeNoiseL(sAcc)))
    const rR = Math.max(0.11, s.radius * (1 + rough * edgeNoiseR(sAcc)))
    upper.push([s.x + sin * rL, s.y - cos * rL])
    lower.push([s.x - sin * rR, s.y + cos * rR])

    if (j === 0 || j === n) {
      const cap = j === 0 ? head : tail
      const rTip = s.radius
      // Slightly elongated organic gel-pen lift cap on tapered exits; rounded ball cap on firm stops
      const elong = rTip < 0.34 ? 1.22 : 0.96
      for (let k = 1; k < 6; k++) {
        const theta = angle + (j === 0 ? Math.PI / 2 : -Math.PI / 2) + (k * Math.PI) / 6
        const along = Math.abs(Math.sin((k * Math.PI) / 6))
        const rr = rTip * (0.92 + (elong - 0.92) * along + 0.07 * Math.sin(k * 1.4 + seed * 0.01))
        cap.push([s.x + rr * Math.cos(theta), s.y + rr * Math.sin(theta)])
      }
    }
  }
  return upper.concat(tail, lower.reverse(), head)
}

// Physically faithful 0.5mm black gel-pen kinematic profile:
// - Live directional pressure swell (lighter upstrokes ~0.83x vs firmer downstrokes ~1.14x)
// - Graceful velocity-tapered pen-lift terminals (~0.38-0.46 width + starved ink fade)
// - Dense scanned 300-DPI black carbon gel-pen ink (~0.915-0.935 single-pass + soft-knee scanner saturation)
function buildStroke(
  pts: Point[],
  baseWeight: number,
  baseTone: number,
  pressureStrength: number,
  variationStrength: number,
  seed: number,
  opts: {
    isCrossbar?: boolean
    isSharedBar?: boolean
    isDot?: boolean
    isIDot?: boolean
    isSmallPunct?: boolean
    isJoin?: boolean
    flickExit?: boolean
    flickEntry?: boolean
    noStartBead?: boolean
    noEndBead?: boolean
  }
): AuthenticStroke {
  const rng = random(seed ^ 0x51a7c3)
  const n = pts.length - 1
  const cum = [0]
  for (let j = 1; j <= n; j++) cum.push(cum[j - 1] + dist(pts[j - 1], pts[j]))
  const totalLen = cum[n]
  const isDot = !!opts.isDot || (!opts.isJoin && !opts.isSmallPunct && totalLen < 1.08)
  const isIDot = !!opts.isIDot
  const isSmallPunct = !!opts.isSmallPunct && !isDot
  const isJoin = !!opts.isJoin
  const isCrossbar = !!opts.isCrossbar

  // Full 0.5mm gel-pen caliber; wispy fast pen-drag hairlines (~0.58x) on micro-joins; fuller pooled dots
  const gelBase = baseWeight * (isJoin ? 0.58 : isCrossbar ? (opts.isSharedBar ? 0.96 : 0.90) : isDot ? 1.20 : isSmallPunct ? 1.12 : 1.02)
  const pScale = clamp(pressureStrength, 0, 1.55)
  const vScale = clamp(variationStrength, 0, 1.5)
  const strokeBias = (rng() - 0.5) * 0.08 * pScale
  const flutterNoise = makeSmoothNoise(seed ^ 0x29b17, 1.9)

  // Velocity-driven ball-lift narrowing (~0.38-0.46 on fast flicks, ~0.88 on firm stops)
  const entryAttack = isSmallPunct ? 0.0 : opts.flickEntry ? 0.24 + rng() * 0.14 : 0.04 + rng() * 0.07
  const exitRelease = isSmallPunct ? 0.22 + rng() * 0.12 : opts.flickExit ? 0.44 + rng() * 0.14 : 0.06 + rng() * 0.09
  const fadeInLen = Math.min(totalLen * 0.16, opts.flickEntry ? 0.95 : 0.36)
  const fadeOutLen = Math.min(totalLen * (isSmallPunct ? 0.30 : 0.28), opts.flickExit ? 1.85 : 0.48)

  const samples: InkSample[] = []
  let startDensSum = 0, startDensN = 0
  let midDensSum = 0, midDensN = 0
  let endDensSum = 0, endDensN = 0

  for (let j = 0; j <= n; j++) {
    const [x, y] = pts[j]
    const prev = pts[Math.max(0, j - 1)]
    const next = pts[Math.min(n, j + 1)]
    const angle = Math.atan2(next[1] - prev[1], next[0] - prev[0])
    const downDir = Math.sin(angle)

    const p2 = pts[Math.max(0, j - 2)]
    const q2 = pts[Math.min(n, j + 2)]
    let corner = 0
    if (j > 0 && j < n) {
      const vx1 = x - p2[0], vy1 = y - p2[1]
      const vx2 = q2[0] - x, vy2 = q2[1] - y
      const m1 = Math.hypot(vx1, vy1), m2 = Math.hypot(vx2, vy2)
      if (m1 > 1e-4 && m2 > 1e-4) {
        const dotP = clamp((vx1 * vx2 + vy1 * vy2) / (m1 * m2), -1, 1)
        corner = 1 - dotP
      }
    }
    const sharpTurn = Math.max(0, corner - 0.16)

    const s = cum[j]
    const rem = totalLen - s
    const u = totalLen > 1e-4 ? s / totalLen : 0.5

    const turnSlow = 1 / (1 + 0.85 * Math.sqrt(sharpTurn))
    const endSlow = (opts.flickEntry ? 1.14 : 0.82 + 0.18 * Math.min(1, s / 0.65)) *
      (opts.flickExit ? 1 + 0.52 * Math.exp(-rem / 1.50) : 0.88 + 0.12 * Math.min(1, rem / 0.65))
    const dirSpeed = isCrossbar ? 1.12 : 1.0 - 0.08 * downDir
    const speed = clamp(turnSlow * endSlow * dirSpeed, 0.24, 1.95)

    let widthFactor = 1
    let density = 1
    if (isDot) {
      widthFactor = 1.04 + 0.06 * pScale + strokeBias * 0.4
      density = 1.20 + 0.06 * pScale
    } else if (isJoin) {
      const midSag = 4 * u * (1 - u)
      widthFactor = clamp(0.88 - 0.24 * midSag, 0.58, 0.94)
      density = 0.82 - 0.16 * midSag + 0.08 * flutterNoise(s) * vScale
    } else {
      const touchBoost = !opts.flickEntry && !opts.noStartBead ? (isSmallPunct ? 0.12 : 0.085) * Math.exp(-s / 0.42) : 0
      const stopBoost = !opts.flickExit && !opts.noEndBead ? 0.055 * Math.exp(-rem / 0.42) : 0
      const cornerPool = 0.125 * Math.sqrt(sharpTurn)
      const taperIn = entryAttack * Math.exp(-s / Math.max(0.14, fadeInLen))
      const taperOut = exitRelease * Math.exp(-rem / Math.max(0.14, fadeOutLen))
      // Rigid 0.5mm steel-ball gel-pen directional modulation (~7-8%, never fountain-pen flex thinning on capitals!)
      const dirWeight = 0.075 * downDir
      const micro = 0.058 * flutterNoise(s) * vScale

      const rawWidth = (1 + dirWeight + cornerPool + touchBoost + stopBoost + strokeBias + micro) *
        (1 - taperIn - taperOut)
      widthFactor = clamp(mix(1, rawWidth, pScale), isSmallPunct ? 0.62 : opts.flickExit ? 0.37 : 0.62, 1.24)

      const speedInk = clamp(1.05 - 0.22 * (speed - 0.92), 0.55, 1.18)
      const tailFade = 1 - (isSmallPunct ? 0.16 : opts.flickExit ? 0.48 : 0.06) * Math.exp(-rem / Math.max(0.24, fadeOutLen))
      const headFade = 1 - (opts.flickEntry ? 0.26 : 0) * Math.exp(-s / Math.max(0.20, fadeInLen))
      const barLight = isCrossbar ? (opts.isSharedBar ? 0.96 : 0.90) : 1.0
      const rawDensity = speedInk * tailFade * headFade * barLight * (1 + 0.10 * cornerPool + 0.08 * touchBoost)
      density = clamp(mix(1, rawDensity, pScale), isSmallPunct ? 0.72 : 0.35, 1.22)
    }

    if (u < 0.22) { startDensSum += density; startDensN++ }
    else if (u > 0.74) { endDensSum += density; endDensN++ }
    else { midDensSum += density; midDensN++ }

    samples.push({
      x,
      y,
      radius: Math.max(0.12, gelBase * 0.5 * widthFactor),
      density,
      speed,
      corner,
    })
  }

  const dStart = startDensN ? startDensSum / startDensN : 1
  const dMid = midDensN ? midDensSum / midDensN : dStart
  const dEnd = endDensN ? endDensSum / endDensN : dMid
  const avgDensity = (dStart + dMid * 2 + dEnd) * 0.25

  // Rich dense 0.5mm black carbon gel-pen ink (~0.915-0.935 single pass), paired with
  // physical flatbed scanner black-floor saturation in ink.ts for natural ~1.55x crossing contrast!
  const strokeTone = isDot
    ? baseTone - 8
    : baseTone - 3 + (1 - avgDensity) * 14 * pScale + (isJoin ? 5 : 0)
  const toAlpha = (d: number) =>
    isDot
      ? clamp(0.95 + 0.02 * (d - 1), 0.94, 0.975)
      : isJoin
        ? clamp(0.62 + 0.18 * d, 0.58, 0.78)
        : clamp(0.58 + 0.36 * d, 0.44, 0.935)
  const startAlpha = toAlpha(dStart)
  const midAlpha = toAlpha(dMid)
  const endAlpha = toAlpha(dEnd)
  const opacity = toAlpha(avgDensity)

  return {
    samples,
    outline: samplesToOutline(samples, isDot, isIDot, seed, vScale),
    tone: strokeTone,
    opacity,
    startAlpha,
    midAlpha,
    endAlpha,
    strokeSeed: seed,
    isJoin,
    isDot,
    isCrossbar,
    flickExit: opts.flickExit,
    noStartBead: opts.noStartBead,
    noEndBead: opts.noEndBead,
  }
}

const roundBottomChars = new Set('acdegosubpCGOQSU035689')
const closedBowlChars = new Set('adgq')
const tightLoopChars = new Set('obp')
const flickExitChars = new Set('acdeghklmnrtuis')
const microJoinPairs = new Set([
  'th', 'he', 'er', 'in', 're', 'on', 'en', 'an', 'ed', 'ou',
  'le', 'll', 'oo', 'ee', 'st', 'ar', 'or', 'al', 'el', 'it',
  'at', 'et', 'nt', 'nd', 'ng', 'ch', 'sh', 'wh', 'ai', 'ea',
  'ie', 'ei', 'io', 'is', 'as', 'es', 'us', 'li', 'ri', 'hi',
  'ni', 'mi', 'di', 'ti', 'fi', 'to', 'ro', 'co', 'de', 'me',
  've', 'ce', 'se', 'te', 'ne', 'pe', 'be', 'ge', 'we', 'tr',
  'fo', 'fl', 'fe', 'ra', 'la', 'ha', 'na', 'ma', 'da', 'ca',
  'dd', 'gg', 'rr', 'ss', 'tt', 'ff',
])

export function authenticRow(page: Page, index: number, style: Settings): AuthenticLetter[] {
  const row = page.rows[index]
  if (!row.marks.length) return []
  const [top, mid, base, bottom] = grids[page.template][index]
  const amount = style.variation / 65
  const shapeAmt = clamp(style.shapeStrength / 70, 0, 1.45)
  const rhythmAmt = clamp(style.rhythmStrength / 65, 0, 1.5)
  const pressureAmt = style.pressure / 65
  const linkProb = style.links / 100

  const rowSeed = row.marks[0].seed
  const rowRng = random(rowSeed ^ 0x7a32f9)
  const fatigue = row.heading ? 0 : (index / 16 - 0.5) * 1.55 * rhythmAmt
  // Smooth C1-continuous multi-word wrist-pivot baseline & slant waves across each row
  const rowBaseWave = makeSmoothNoise(rowSeed ^ 0x51a7b, 108)
  const rowSlantWave = makeSmoothNoise(rowSeed ^ 0x82c41, 125)
  const rowSlopeLift = row.heading ? 0 : (rowRng() * 2 - 1) * 0.62 * rhythmAmt
  const rowBaseBias = row.heading ? 0 : (rowRng() * 2 - 1) * 0.36 * rhythmAmt
  // Natural subtle top-to-bottom ink/pressure progression across the page (breaks uniform top-to-bottom tone)
  const pageProgress = row.heading ? 0 : (index / 16 - 0.5)
  const rowWeightDrift = (rowRng() * 2 - 1) * 0.064 * pressureAmt + pageProgress * 0.042 * pressureAmt
  const rowToneDrift = (rowRng() * 2 - 1) * 7.2 - pageProgress * 5.8
  const baseXh = Math.min(
    (base - mid) * 0.95 * (style.size / 100),
    (base - top - 1.0) / 1.98,
    (bottom - base - 0.85) / 0.96
  )

  const recentForms = new Map<string, number[]>()
  const planned: {
    mark: Mark
    form: number
    rawStrokes: Point[][]
    baseline: number
    height: number
    slant: number
    weight: number
    tone: number
    tip: (x: number, y: number) => Point
    width: number
    sharedSkipBar: boolean
    hasSharedBar: boolean
    yFirmStop: boolean
  }[] = []

  let wordHeightDrift = 0
  let wordWidthDrift = 0
  let wordSlantBias = 0
  let wordWeightBias = 0
  let wordToneBias = 0
  let letterHeightWalk = 0
  let letterSlantWalk = 0
  let letterBaseWalk = 0

  for (let i = 0; i < row.marks.length; i++) {
    const mark = row.marks[i]
    const char = mark.char
    const glyph = authenticForms[char] ?? authenticForms['?']
    const rng = random(mark.seed ^ 0x3b81d7)
    const noise = () => (rng() * 2 - 1) * amount

    const prevMark = mark.wordStart ? undefined : row.marks[i - 1]
    const nextMark = row.marks[i + 1]?.wordStart ? undefined : row.marks[i + 1]
    const prevChar = prevMark?.char ?? ''

    const rowU = clamp((mark.x - 59) / 460, 0, 1)
    const wristLift = row.heading ? 0 : rowBaseWave(mark.x) * 0.82 * rhythmAmt
    const wristSlant = row.heading ? 0 : rowSlantWave(mark.x) * 1.75 * rhythmAmt

    if (!prevMark) {
      wordHeightDrift = noise() * 0.048 * (0.4 + 0.6 * rhythmAmt)
      wordWidthDrift = noise() * 0.055 * (0.4 + 0.6 * rhythmAmt)
      wordSlantBias = noise() * 1.40 * rhythmAmt
      wordWeightBias = 0.55 * wordWeightBias + noise() * 0.042 * pressureAmt
      wordToneBias = 0.55 * wordToneBias + noise() * 4.5
      letterHeightWalk = 0
      letterSlantWalk = 0
      // Softly decay across word breaks instead of resetting to 0 so baseline stays C1-smooth
      letterBaseWalk *= 0.68
    }

    const bank = glyph.forms
    const recent = recentForms.get(char) ?? []
    let form = 0
    if (bank.length > 1 && amount > 0 && shapeAmt > 0) {
      const candidates = bank.map((_, idx) => idx)
      const filtered = candidates.filter(idx => !(prevChar === char && recent[recent.length - 1] === idx))
      const preferred = filtered.filter(idx => !recent.includes(idx))
      const pool = preferred.length && rng() < 0.85 ? preferred : filtered.length ? filtered : candidates
      form = pool[Math.floor(rng() * pool.length)]
    }
    recent.push(form)
    if (recent.length > 2) recent.shift()
    recentForms.set(char, recent)

    letterHeightWalk = 0.46 * letterHeightWalk + noise() * 0.042
    letterSlantWalk = 0.60 * letterSlantWalk + noise() * 0.90
    letterBaseWalk = 0.72 * letterBaseWalk + noise() * 0.09
    const wordFinalShrink = !nextMark && prevMark && /[a-z]/.test(char) ? -0.028 * amount * shapeAmt : 0
    const heightFactor = clamp(
      1 + wordHeightDrift + letterHeightWalk + wordFinalShrink + 0.012 * mark.rhythm,
      1 - 0.10 * Math.max(0.5, amount),
      1 + 0.10 * Math.max(0.5, amount)
    )
    const height = baseXh * heightFactor

    // Authentic Hengshui guideline reach: ~20-25% of tall ascenders/capitals kiss & graze line 1,
    // and descenders naturally kiss & graze line 4 instead of floating shy inside the rails!
    const isCapital = /[A-Z0-9]/.test(char)
    const upperTarget = char === 't' ? 1.50 : isCapital ? 1.98 : 1.93
    const upperReach = height * (upperTarget + noise() * 0.16 * shapeAmt)
    const lowerReach = height * (0.94 + noise() * 0.16 * shapeAmt)

    const flowLean = mark.flow ? mark.flow.lean * mark.flow.strength * 0.55 : 0
    const slant = clamp(
      style.slant + fatigue + wristSlant + flowLean + wordSlantBias * 0.55 + letterSlantWalk,
      style.slant - 5.5,
      style.slant + 6.0
    )
    const slope = Math.tan((slant * Math.PI) / 180)

    const opticalDip = roundBottomChars.has(char) ? (0.24 + rng() * 0.24) * (style.size / 100) : 0
    const flowLift = mark.flow ? mark.flow.lift * mark.flow.strength * 0.25 : 0
    // Continuous right-handed forearm pivot arc & gentle right-margin drift across the line
    const forearmArc = row.heading ? 0 : (-Math.sin(rowU * Math.PI) * 0.48 + 0.34 * (rowU - 0.5)) * rhythmAmt
    const phraseBaseline = rowBaseBias + rowSlopeLift * (rowU - 0.5) + forearmArc + wristLift + flowLift + letterBaseWalk
    const baseline = base - 0.24 + opticalDip + clamp(phraseBaseline, -1.12, 1.12) * (style.size / 100)

    const roll = noise() * 0.026 + (rowRng() * 2 - 1) * 0.010 * rhythmAmt
    const twist = noise() * 0.028 * shapeAmt
    const bow = noise() * 0.38 * shapeAmt
    const waistShift = noise() * 0.32 * shapeAmt
    const widthStretch = 1 + wordWidthDrift + noise() * 0.048 * shapeAmt
    const weight = style.weight * (row.heading ? 1.06 : 1) * (isCapital ? 1.06 : 1) *
      (1 + rowWeightDrift + wordWeightBias + noise() * 0.030 * pressureAmt)
    const tone = rowToneDrift + wordToneBias + 2.0 * mark.rhythm + noise() * 3.4
    const wPen = glyph.width

    const tip = (x: number, y: number): Point => {
      const midBelly = y > 0 && y < 10 ? 4 * (y / 10) * (1 - y / 10) : 0
      const scaledX = (x - wPen * 0.5) * widthStretch + wPen * 0.5 + waistShift * midBelly
      const yy = y < 0
        ? (lowerReach * y) / 7.2
        : y <= 10
          ? (height * y) / 10
          : mix(height, upperReach, (y - 10) / 7.6)
      const localSlope = slope + twist * ((scaledX / Math.max(2, wPen)) - 0.5)
      const lateralBow = bow * (y / 10) * (1 - y / 17.5) * 0.65
      const px = mark.x + scaledX * authenticScale * mark.scale + yy * localSlope + lateralBow
      const py = baseline - yy + (scaledX - wPen * 0.5) * roll
      return [px, py]
    }

    const baseStrokes = sampleForm(bank[form], 0.42)
    // ~75% of y descenders finish with a brisk velocity-tapered lift; ~25% end with a firmer stop
    const yFirmStop = char === 'y' && rng() < 0.25
    const rawStrokes = baseStrokes.map((pts, pen) => {
      const isDotStroke = /[ij]/.test(char) && pen === 1
      const isBarStroke = /[ft]/.test(char) && pen === 1
      const isQuote = /['"‘’“”]/.test(char)
      const isBowl = closedBowlChars.has(char) && pen === 0
      const isTightLoop = tightLoopChars.has(char) && (char === 'o' ? pen === 0 : true)
      const isMultiJunction = baseStrokes.length > 1 && pen >= 1 && !isDotStroke && !isBarStroke && !isQuote && /[ykhnmr]/.test(char)
      const isBowlStem = baseStrokes.length > 1 && pen >= 1 && /[abdgqp]/.test(char)
      const isYLeftTail = char === 'y' && pen === 0
      const isKArm = char === 'k' && pen >= 1
      const nLowX = makeSmoothNoise(mark.seed ^ Math.imul(pen + 3, 0x19a31), 13.0)
      const nLowY = makeSmoothNoise(mark.seed ^ Math.imul(pen + 7, 0x2c417), 13.0)
      const nMidX = makeSmoothNoise(mark.seed ^ Math.imul(pen + 11, 0x43f91), 4.0)
      const nMidY = makeSmoothNoise(mark.seed ^ Math.imul(pen + 17, 0x57b23), 4.0)
      const nFineX = makeSmoothNoise(mark.seed ^ Math.imul(pen + 23, 0x6d119), 1.4)
      const nFineY = makeSmoothNoise(mark.seed ^ Math.imul(pen + 29, 0x7f34b), 1.4)

      // Natural mild forward momentum on i/j dots (collision-guarded below!), varied t/f crossbars,
      // and organic micro-overshoots or hair-thin micro-gaps on 2-stroke junctions (y, k, h, n, m, r);
      // keep 2-stroke bowl stems (a, d, b, p, g) snug horizontally so d never splits into cl
      const shiftX = noise() * 0.16 +
        (isDotStroke ? (0.20 + noise() * 0.46) * shapeAmt : 0) +
        (isBarStroke ? (0.12 + noise() * 0.44) * shapeAmt : 0) +
        (isMultiJunction ? noise() * (isKArm || char === 'y' ? 0.92 : 0.52) * shapeAmt : 0) +
        (isBowlStem ? noise() * 0.18 * shapeAmt : 0) +
        (isQuote && pen === 1 ? noise() * 0.42 : 0)
      const shiftY = noise() * 0.16 +
        (isDotStroke ? noise() * 1.15 * shapeAmt : 0) +
        (isBarStroke ? noise() * 1.10 * shapeAmt : 0) +
        (isMultiJunction ? noise() * (isKArm || char === 'y' ? 0.85 : 0.46) * shapeAmt : 0) +
        (isBowlStem ? noise() * 0.36 * shapeAmt : 0) +
        (isQuote && pen === 1 ? noise() * 0.56 : 0)
      const barSlope = isBarStroke ? (0.10 + noise() * 0.20) * shapeAmt : 0

      // Let ~45% of y/k junctions subtly stop short or overshoot by 1-2px instead of mathematically snapping;
      // keep o/b/p loop closure perturbations gentle so o stays a clean closed oval (variants carry natural gaps).
      const startAmp = isTightLoop ? 0.14 : isKArm ? 0.95 : isMultiJunction ? 0.62 : isBowl ? 0.34 : 0.24
      const endAmp = isTightLoop ? 0.14 : isYLeftTail ? 1.18 : isKArm ? 0.95 : isBowl ? 0.36 : 0.26
      const startNudgeX = noise() * startAmp * shapeAmt
      const startNudgeY = noise() * startAmp * shapeAmt
      const endNudgeX = noise() * endAmp * shapeAmt
      const endNudgeY = noise() * endAmp * shapeAmt
      // Context-sensitive medial-vs-final exit momentum: brisk upward-right reach inside words, calm stop at word end!
      const hasNextLower = !!nextMark && /[a-z]/.test(nextMark.char)
      const exitKickX = (!prevMark ? -0.05 : 0) + (hasNextLower ? 0.72 : -0.35) * shapeAmt + noise() * 0.26
      const exitKickY = (hasNextLower ? 0.82 : -0.18) * shapeAmt + noise() * 0.22

      let sAcc = 0
      const out: Point[] = []
      for (let j = 0; j < pts.length; j++) {
        if (j > 0) sAcc += dist(pts[j - 1], pts[j])
        const t = pts.length > 1 ? j / (pts.length - 1) : 0
        let [x, y] = pts[j]

        if (isBarStroke) y += barSlope * (t - 0.35) * 5.0
        if (!isDotStroke && t < 0.24) {
          const w0 = (1 - t / 0.24) ** 2
          x += startNudgeX * w0
          y += startNudgeY * w0
        }
        if (!isDotStroke && t > 0.76) {
          const w1 = ((t - 0.76) / 0.24) ** 2
          x += endNudgeX * w1
          y += endNudgeY * w1
        }
        if (flickExitChars.has(char) && pen === (char === 't' ? 0 : baseStrokes.length - 1) && t > 0.74) {
          const tail = ((t - 0.74) / 0.26) ** 2
          x += exitKickX * tail
          y += exitKickY * tail
        }

        // Authentic physiological hand micro-tremor along stems and curves (breaks mathematical Bezier smoothness)
        const microScale = isDotStroke ? 0.30 : 1
        const dx = shiftX + microScale * amount * (0.25 * nLowX(sAcc) + 0.145 * nMidX(sAcc) + 0.058 * nFineX(sAcc))
        const dy = shiftY + microScale * amount * (0.22 * nLowY(sAcc) + 0.135 * nMidY(sAcc) + 0.054 * nFineY(sAcc))

        out.push(tip(x + dx, y + dy))
      }
      return out
    })

    planned.push({
      mark,
      form,
      rawStrokes,
      baseline,
      height,
      slant,
      weight,
      tone,
      tip,
      width: wPen,
      sharedSkipBar: false,
      hasSharedBar: false,
      yFirmStop,
    })
  }

  // Overhang-aware hand-eye visual collision-avoidance pass within each word:
  // Preserves natural overhang tucking (The, Friday, Listen, for, before, of, fleet) while preventing
  // blind body slices, AND permits ~38% natural light kisses/touches inside words!
  const bandOf = (y: number): number => {
    if (y < mid - 1.2) return 0
    if (y < mid + 2.2) return 1
    if (y < mid + 5.6) return 2
    if (y < base - 1.35) return 3
    if (y > base + 1.4) return 4
    return -1 // baseline exit-tick zone allowed to lightly reach/graze
  }
  const measureBands = (item: typeof planned[number], isLeft: boolean, nextChar = '') => {
    const lo = [Infinity, Infinity, Infinity, Infinity, Infinity]
    const hi = [-Infinity, -Infinity, -Infinity, -Infinity, -Infinity]
    const ch = item.mark.char
    const allowTopOverhang = isLeft && /[TFPVWYf]/.test(ch)
    const allowLFootTuck = isLeft && ch === 'L' && /[ityeoua]/.test(nextChar)
    for (let pen = 0; pen < item.rawStrokes.length; pen++) {
      if (/[ijft]/.test(ch) && pen === 1) continue // dots & crossbars may overhang freely
      if (isLeft && ch === 'F' && pen >= 1) continue // F top & mid arms naturally overhang r/o/e/i (Friday)
      const st = item.rawStrokes[pen]
      for (const [x, y] of st) {
        const b = bandOf(y)
        if (b < 0) continue
        if (allowTopOverhang && b === 0) continue // T/F/P/V/W/Y/f top arms naturally overhang h/r/o/l!
        if (allowLFootTuck && b === 3) continue // i/t/y/e/o/a naturally tuck over L's lower foot (Listen)!
        if (x < lo[b]) lo[b] = x
        if (x > hi[b]) hi[b] = x
      }
    }
    return { lo, hi }
  }
  const shiftPlannedX = (item: typeof planned[number], dx: number) => {
    if (Math.abs(dx) < 1e-4) return
    for (const st of item.rawStrokes) {
      for (const p of st) p[0] += dx
    }
    const origTip = item.tip
    item.tip = (x: number, y: number) => {
      const [px, py] = origTip(x, y)
      return [px + dx, py]
    }
  }
  for (let wStart = 0; wStart < planned.length;) {
    let wEnd = wStart + 1
    while (wEnd < planned.length && !planned[wEnd].mark.wordStart) wEnd++
    let wordMaxX = 0
    for (let k = wStart; k < wEnd; k++) {
      for (const st of planned[k].rawStrokes) for (const p of st) if (p[0] > wordMaxX) wordMaxX = p[0]
    }
    let nextWordMinX = 523.5
    if (wEnd < planned.length) {
      let minN = Infinity
      for (const st of planned[wEnd].rawStrokes) for (const p of st) if (p[0] < minN) minN = p[0]
      if (minN < Infinity) nextWordMinX = minN - 7.4
    }
    let budget = Math.max(0, nextWordMinX - wordMaxX)
    for (let k = wStart + 1; k < wEnd; k++) {
      const prev = planned[k - 1], curr = planned[k]
      if (/[.,;:!?'"‘’“”]/.test(curr.mark.char) || /[‘“]/.test(prev.mark.char)) continue
      const bPrev = measureBands(prev, true, curr.mark.char)
      const bCurr = measureBands(curr, false)
      let minGap = Infinity
      for (let b = 0; b < 5; b++) {
        if (bPrev.hi[b] > -Infinity && bCurr.lo[b] < Infinity) {
          const g = bCurr.lo[b] - bPrev.hi[b]
          if (g < minGap) minGap = g
        }
      }
      if (minGap < Infinity) {
        const colRng = random(curr.mark.seed ^ 0x5c31e)
        const strokeDiameter = (prev.weight + curr.weight) * 0.50
        // ~38% of smooth intra-word pairs naturally kiss/graze; remaining ~62% keep tight organic breathing room
        const graze = colRng() < 0.38
        const desired = strokeDiameter + (graze ? -0.15 : 0.14 + colRng() * 0.34)
        if (minGap < desired) {
          const need = Math.min(3.0, desired - minGap)
          const move = Math.min(need, budget)
          if (move > 0.05) {
            for (let m = k; m < wEnd; m++) shiftPlannedX(planned[m], move)
            budget -= move
          } else if (minGap < strokeDiameter * 0.65) {
            const back = Math.min(0.9, strokeDiameter * 0.65 - minGap)
            shiftPlannedX(prev, -back * 0.5)
            shiftPlannedX(curr, back * 0.5)
          }
        }
      }
    }
    wStart = wEnd
  }

  // Row-level inter-word visual gap equalizer:
  // Prevents extreme collapsed word spaces (< 6.8pt) and unnatural chasms (> 11.4pt / 12.8pt after punct)
  // while preserving organic ~20% human word-gap variability and strict [55.5, 523.5] page margins.
  if (!row.heading) {
    const wordSpans: { start: number; end: number; minX: number; maxX: number; prevPunct: boolean }[] = []
    for (let wStart = 0; wStart < planned.length;) {
      let wEnd = wStart + 1
      while (wEnd < planned.length && !planned[wEnd].mark.wordStart) wEnd++
      let minX = Infinity, maxX = -Infinity
      for (let k = wStart; k < wEnd; k++) {
        const ch = planned[k].mark.char
        for (let pen = 0; pen < planned[k].rawStrokes.length; pen++) {
          if (/[ij]/.test(ch) && pen === 1) continue
          for (const p of planned[k].rawStrokes[pen]) {
            if (p[0] < minX) minX = p[0]
            if (p[0] > maxX) maxX = p[0]
          }
        }
      }
      const prevChar = wStart > 0 ? planned[wStart - 1].mark.char : ''
      wordSpans.push({ start: wStart, end: wEnd, minX, maxX, prevPunct: /[.,;:!?]/.test(prevChar) })
      wStart = wEnd
    }
    const shiftWord = (wIdx: number, dx: number) => {
      if (Math.abs(dx) < 1e-4) return
      const ws = wordSpans[wIdx]
      for (let k = ws.start; k < ws.end; k++) shiftPlannedX(planned[k], dx)
      ws.minX += dx
      ws.maxX += dx
    }
    const scaleFactor = style.size / 100
    // Pass A: gently reel in excessive chasms (> 11.4pt, or > 12.8pt after punctuation)
    for (let w = 1; w < wordSpans.length; w++) {
      const gap = wordSpans[w].minX - wordSpans[w - 1].maxX
      const maxGap = (wordSpans[w].prevPunct ? 12.6 : 11.2) * scaleFactor
      if (gap > maxGap) {
        const pull = (gap - maxGap) * 0.82
        for (let m = w; m < wordSpans.length; m++) shiftWord(m, -pull)
      }
    }
    // Pass B: gently open collapsed word gaps (< 6.9pt, or < 7.8pt after punctuation)
    for (let w = 1; w < wordSpans.length; w++) {
      const gap = wordSpans[w].minX - wordSpans[w - 1].maxX
      const minGap = (wordSpans[w].prevPunct ? 7.8 : 6.9) * scaleFactor
      if (gap < minGap) {
        let need = minGap - gap
        const rightSlack = Math.max(0, 523.5 - wordSpans[wordSpans.length - 1].maxX)
        const pushRight = Math.min(need, rightSlack)
        if (pushRight > 0.05) {
          for (let m = w; m < wordSpans.length; m++) shiftWord(m, pushRight)
          need -= pushRight
        }
        // If right margin is full, gently borrow tiny slack from earlier gaps that exceed minGap + 0.6
        if (need > 0.05) {
          for (let back = w - 1; back >= 1 && need > 0.05; back--) {
            const gBack = wordSpans[back].minX - wordSpans[back - 1].maxX
            const bMin = (wordSpans[back].prevPunct ? 7.8 : 6.9) * scaleFactor + 0.5
            const avail = Math.max(0, gBack - bMin)
            const take = Math.min(need, avail)
            if (take > 0.05) {
              for (let m = back; m < w; m++) shiftWord(m, -take)
              need -= take
            }
          }
        }
      }
    }
  }

  // Second pass: shared tt/ff crossbars, occasional t-bar sweeps, coarticulation, and soft boundary guard
  const letters: AuthenticLetter[] = []
  const retraceChars = new Set('abdghmnpqru')

  // Shared tt / ff / ft crossbars (~97% on tt/ff, ~72% on ft such as after/lifted/often)
  // lifted cleanly ABOVE the green dashed midline so they stand out unmistakably against white paper,
  // plus occasional rightward t-bar momentum sweeps grazing following h/e/o/i (e.g. the, to)
  for (let i = 0; i < planned.length - 1; i++) {
    const a = planned[i], b = planned[i + 1]
    if (b.mark.wordStart) continue
    const isSameBar = (a.mark.char === 't' || a.mark.char === 'f') && a.mark.char === b.mark.char
    const isFtBar = a.mark.char === 'f' && b.mark.char === 't'
    if ((isSameBar || isFtBar) && !a.sharedSkipBar) {
      const joinRng = random(a.mark.seed ^ 0x628c1)
      const prob = isSameBar ? Math.min(0.97, linkProb * 4.8) : Math.min(0.74, linkProb * 3.5)
      if (linkProb > 0 && joinRng() < prob) {
        const barA = a.rawStrokes[1], barB = b.rawStrokes[1]
        if (barA?.length >= 2 && barB?.length >= 2) {
          // Sit cleanly above the green dashed midline (0.9-1.5pt) while leaving ~35% of t stems visible above the bar
          const liftAboveMid = a.mark.char === 't' ? 1.05 + joinRng() * 0.55 : 0.72 + joinRng() * 0.45
          const barY = mid - liftAboveMid * (style.size / 100)
          const start: Point = [barA[0][0] + 0.12, barY + 0.25]
          const end: Point = [barB[barB.length - 1][0] + 0.65, barY - 0.52]
          const midPt: Point = [
            (start[0] + end[0]) / 2,
            (start[1] + end[1]) / 2 + (joinRng() - 0.5) * 0.48,
          ]
          const merged: Point[] = [start]
          interpolate(merged, midPt, end, end, 'Q', 0.38)
          a.rawStrokes[1] = merged
          a.hasSharedBar = true
          b.sharedSkipBar = true
        }
      }
    } else if (a.mark.char === 't' && /[heoi]/.test(b.mark.char) && !a.sharedSkipBar && linkProb > 0) {
      const sweepRng = random(a.mark.seed ^ 0x39b17)
      if (sweepRng() < Math.min(0.36, linkProb * 1.55)) {
        const bar = a.rawStrokes[1]
        const dst = b.rawStrokes[0]
        if (bar?.length >= 3 && dst?.length >= 2) {
          const tipEnd = bar[bar.length - 1]
          const target = dst.reduce((best, p) => (dist(p, tipEnd) < dist(best, tipEnd) ? p : best))
          const dx = target[0] - tipEnd[0], dy = target[1] - tipEnd[1]
          if (dx > 0.2 && dx < 3.8 && Math.abs(dy) < 3.2) {
            const reach = 0.68 + sweepRng() * 0.26
            const ext: Point = [tipEnd[0] + dx * reach, tipEnd[1] + dy * 0.50]
            bar.push([(tipEnd[0] + ext[0]) * 0.5, (tipEnd[1] + ext[1]) * 0.5 - 0.12], ext)
          }
        }
      }
    }
  }

  // Hand-eye visual i/j-dot collision guard:
  // Ensures i/j dots never land on top of adjacent tall stems (l, t, b, h, d, k, f),
  // shared tt crossbars (little, sailed, library), or their own i stem!
  for (let i = 0; i < planned.length; i++) {
    const item = planned[i]
    if (!/[ij]/.test(item.mark.char) || item.rawStrokes.length < 2) continue
    const dot = item.rawStrokes[1]
    const stem = item.rawStrokes[0]
    if (!dot?.length || !stem?.length) continue
    const cx = dot.reduce((a, p) => a + p[0], 0) / dot.length
    const cy = dot.reduce((a, p) => a + p[1], 0) / dot.length
    const stemTopX = stem[0][0]
    const obstacles: Point[] = []
    for (const p of stem) obstacles.push(p)
    if (i > 0 && !item.mark.wordStart) {
      for (const st of planned[i - 1].rawStrokes) for (const p of st) obstacles.push(p)
    }
    if (i + 1 < planned.length && !planned[i + 1].mark.wordStart) {
      for (const st of planned[i + 1].rawStrokes) for (const p of st) obstacles.push(p)
    }
    const minDistTo = (x: number, y: number) => {
      let best = Infinity
      for (const p of obstacles) {
        const d = Math.hypot(x - p[0], y - p[1])
        if (d < best) best = d
      }
      return best
    }
    const curClear = minDistTo(cx, cy)
    if (curClear < 2.25) {
      let bestDx = 0, bestDy = 0, bestScore = curClear
      for (const dx of [-1.8, -1.2, -0.6, 0, 0.6, 1.2]) {
        const nx = cx + dx
        if (Math.abs(nx - stemTopX) > 2.3) continue
        for (const dy of [0, -0.7, -1.4, -2.0, -2.6]) {
          const ny = cy + dy
          if (ny < top + 1.35 || ny > mid - 0.8) continue
          const clear = minDistTo(nx, ny)
          const score = Math.min(clear, 3.0) - 0.14 * Math.hypot(dx, dy) - 0.18 * Math.abs(nx - stemTopX)
          if (score > bestScore) {
            bestScore = score
            bestDx = dx
            bestDy = dy
          }
        }
      }
      if (Math.abs(bestDx) > 1e-4 || Math.abs(bestDy) > 1e-4) {
        for (const p of dot) {
          p[0] += bestDx
          p[1] += bestDy
        }
      }
    }
  }

  // Ballistic coarticulation so baseline exit ticks naturally aim toward / lightly graze next letter.
  // Skip closed 'o' loop seams so coarticulation never pulls 'o' open at 12:00.
  for (let i = 0; i < planned.length - 1; i++) {
    const a = planned[i], b = planned[i + 1]
    if (b.mark.wordStart || amount <= 0 || shapeAmt <= 0) continue
    const ca = a.mark.char, cb = b.mark.char
    if (!/[a-z]/.test(ca) || !/[a-z]/.test(cb)) continue
    const exitStroke = a.rawStrokes['it'.includes(ca) ? 0 : a.rawStrokes.length - 1]
    const entryStroke = b.rawStrokes[0]
    if (!exitStroke || exitStroke.length < 4 || !entryStroke || entryStroke.length < 4) continue
    const pExit = exitStroke[exitStroke.length - 1]
    const pEntry = entryStroke[0]
    const dx = pEntry[0] - pExit[0]
    const dy = pEntry[1] - pExit[1]
    if (dx > 0.35 && dx < 6.8 && Math.abs(dy) < 9.5) {
      if (ca !== 'o' && ca !== 'b' && ca !== 'p' && ca !== 's') {
        const tailStart = Math.floor(exitStroke.length * 0.70)
        const pull = 0.28 * Math.min(1.2, shapeAmt)
        for (let k = tailStart; k < exitStroke.length; k++) {
          const u = ((k - tailStart) / Math.max(1, exitStroke.length - 1 - tailStart)) ** 2
          exitStroke[k] = [exitStroke[k][0] + dx * pull * u, exitStroke[k][1] + dy * pull * 0.55 * u]
        }
      }
    }
  }

  let prevHadJoin = false
  for (let i = 0; i < planned.length; i++) {
    const item = planned[i]
    if (item.mark.wordStart) prevHadJoin = false
    const char = item.mark.char
    const padX = Math.max(0.65, item.weight * 0.72 * (1 + 0.14 * pressureAmt))
    // Keep soft centerline guard snug at 0.16pt so tall ascenders & descenders naturally kiss/graze lines 1 & 4
    // (final outline vertices still stay strictly within [top - 0.22, bottom + 0.22])
    const padY = Math.max(0.14, item.weight * 0.28 * (1 + 0.10 * pressureAmt) - 0.10)

    let minY = item.baseline, maxY = item.baseline
    for (const st of item.rawStrokes) {
      for (const p of st) {
        p[0] = clamp(p[0], 54.4 + padX, 525.6 - padX)
        minY = Math.min(minY, p[1])
        maxY = Math.max(maxY, p[1])
      }
    }
    if (minY < top + padY || maxY > bottom - padY) {
      const anchor = item.baseline - item.height * 0.65
      const upperRatio = Math.min(1, (anchor - (top + padY)) / Math.max(0.01, anchor - minY))
      const lowerRatio = Math.min(1, (bottom - padY - item.baseline) / Math.max(0.01, maxY - item.baseline))
      for (const st of item.rawStrokes) {
        for (const p of st) {
          if (p[1] < anchor) p[1] = mix(anchor, p[1], upperRatio)
          if (p[1] > item.baseline) p[1] = mix(item.baseline, p[1], lowerRatio)
        }
      }
    }

    const strokes: AuthenticStroke[] = []
    for (let pen = 0; pen < item.rawStrokes.length; pen++) {
      if (pen === 1 && item.sharedSkipBar) continue
      const pts = item.rawStrokes[pen]
      const isIDot = /[ij]/.test(char) && pen === 1
      const isDot = isIDot ||
        char === '.' ||
        char === ':' ||
        (char === ';' && pen === 1) ||
        (/[!?]/.test(char) && pen === 1)
      const isSmallPunct = !isDot && /[,;'"‘’“”]/.test(char)
      const isCrossbar = /[ft]/.test(char) && pen === 1
      const isSharedBar = isCrossbar && item.hasSharedBar
      const isMainExit = pen === (char === 't' || char === 'i' ? 0 : item.rawStrokes.length - 1)
      const flickExit = isCrossbar ||
        (isMainExit && flickExitChars.has(char)) ||
        (char === 'y' && pen === 1 && !item.yFirmStop)
      const flickEntry = isCrossbar
      // Only split true vertical stem retraces — never angular peaks (w, v, M, N, z)
      const parts = !isDot && retraceChars.has(char) ? splitAtReversals(pts) : [pts]

      for (let partIdx = 0; partIdx < parts.length; partIdx++) {
        const part = parts[partIdx].map((p): Point => [p[0], p[1]])
        // Organic stem-retrace divergence on upstroke retraces (h, n, m, r, b, p, u, a, d, g):
        // ~40% peel smoothly off the stem early (opening authentic 1-3px white V-slivers),
        // while ~40% hug closely to produce a subtly wider/richer double-pass lower stem!
        if (partIdx > 0 && part.length >= 4 && shapeAmt > 0 && amount > 0) {
          const retRng = random(item.mark.seed ^ Math.imul(pen * 13 + partIdx + 7, 0x319a5))
          const rRoll = retRng()
          if (rRoll < 0.82) {
            const openSliver = rRoll < 0.42 && 'hnmrbpu'.includes(char)
            const sign = 'hnmrbpu'.includes(char) ? (retRng() < 0.88 ? 1 : -1) : (retRng() < 0.78 ? -1 : 1)
            const drift = sign * (openSliver ? 0.52 + retRng() * 0.42 : 0.16 + retRng() * 0.28) * Math.min(1.2, shapeAmt)
            const spanEnd = Math.max(2, Math.floor(part.length * (openSliver ? 0.56 : 0.62)))
            for (let k = 1; k < spanEnd; k++) {
              const env = Math.sin((k / spanEnd) * Math.PI)
              part[k][0] = clamp(part[k][0] + drift * env, 54.4 + padX, 525.6 - padX)
            }
          }
        }
        // Suppress artificial beads on closed 'o' seams, 'e' crossbar starts, and retrace cusps
        const cuspRng = random(item.mark.seed ^ (partIdx * 9187 + 19))
        const noStartBead = char === 'o' || char === 'e' || (partIdx > 0 && cuspRng() < 0.65)
        const noEndBead = char === 'o' || partIdx < parts.length - 1
        strokes.push(
          buildStroke(
            part,
            item.weight,
            item.tone,
            pressureAmt,
            amount,
            item.mark.seed ^ Math.imul(pen * 7 + partIdx + 5, 0x9e3779),
            {
              isCrossbar,
              isSharedBar,
              isDot,
              isIDot,
              isSmallPunct,
              flickExit: flickExit && partIdx === parts.length - 1,
              flickEntry: flickEntry && partIdx === 0,
              noStartBead,
              noEndBead,
            }
          )
        )
      }
    }

    // Crisp, non-chaining concave-up pen-drag coarticulation ligatures clearly legible at 1:1 in white space
    let madeJoin = false
    const nextItem = planned[i + 1]
    const nearSharedBar = item.hasSharedBar || item.sharedSkipBar || nextItem?.hasSharedBar || nextItem?.sharedSkipBar
    if (!prevHadJoin && !nearSharedBar && nextItem && !nextItem.mark.wordStart && linkProb > 0 && amount > 0) {
      const pair = char + nextItem.mark.char
      if (microJoinPairs.has(pair)) {
        const joinRng = random(item.mark.seed ^ 0x9249b)
        const pairBoost = char === nextItem.mark.char || /^(th|he|in|er|re|on|en|an|le|ed|ou|to|of|fo|fl|it|at|st|ar|or|al|el|ea|ai|ng|nd|nt)$/.test(pair)
          ? 2.75
          : 1.65
        if (joinRng() < linkProb * pairBoost) {
          const srcStroke = item.rawStrokes['it'.includes(char) ? 0 : item.rawStrokes.length - 1]
          const dstStroke = nextItem.rawStrokes[0]
          if (srcStroke?.length >= 2 && dstStroke?.length >= 2) {
            const highExit = char === 'o' || char === 'r' || char === 'v' || char === 'w' || char === 'f'
            let p0 = srcStroke[srcStroke.length - 1]
            if (highExit && char !== 'f') {
              const exitRef = item.tip(item.width * 0.92, 8.0)
              p0 = srcStroke.reduce((best, p) => (dist(p, exitRef) < dist(best, exitRef) ? p : best))
            }
            // Target clear white middle zone (y=5.2-5.8) so ligatures sweep cleanly above green line 3!
            const entryRef = 'acdgoq'.includes(nextItem.mark.char)
              ? nextItem.tip(0.5, 5.2)
              : nextItem.tip(nextItem.mark.char === 't' ? 1.9 : 0.4, nextItem.mark.char === 'e' ? 5.2 : highExit ? 8.2 : 5.6)
            const p1 = dstStroke.reduce((best, p) => (dist(p, entryRef) < dist(best, entryRef) ? p : best))
            const dx = p1[0] - p0[0]
            const dy = p1[1] - p0[1]
            if (dx > 0.30 && dx < 7.2 && (!highExit ? dy < 1.2 && dy > -8.2 : Math.abs(dy) < 5.4)) {
              const bridgePts: Point[] = [p0]
              const dip = highExit ? 0.32 : 0.44
              interpolate(
                bridgePts,
                [p0[0] + dx * 0.44, p0[1] + dip],
                [p1[0] - dx * 0.24, p1[1] - dy * 0.18 + (highExit ? 0.08 : 0.20)],
                p1,
                'C',
                0.38
              )
              for (const p of bridgePts) {
                p[0] = clamp(p[0], 54.4 + padX, 525.6 - padX)
                p[1] = clamp(p[1], top + padY, bottom - padY)
              }
              strokes.push(
                buildStroke(
                  bridgePts,
                  (item.weight + nextItem.weight) * 0.5,
                  item.tone + 1,
                  pressureAmt,
                  amount,
                  item.mark.seed ^ 0x44f12,
                  { isJoin: true, flickEntry: true, flickExit: true, noStartBead: true, noEndBead: true }
                )
              )
              madeJoin = true
            }
          }
        }
      }
    }
    prevHadJoin = madeJoin

    // Final safety clamp on generated outline vertices for extreme weight/pressure combinations
    for (const stroke of strokes) {
      for (const p of stroke.outline) {
        p[0] = clamp(p[0], 54.1, 525.9)
        p[1] = clamp(p[1], top - 0.22, bottom + 0.22)
      }
    }

    letters.push({
      mark: item.mark,
      form: item.form,
      baseline: item.baseline,
      height: item.height,
      slant: item.slant,
      weight: item.weight,
      tone: item.tone,
      tip: item.tip,
      strokes,
    })
  }

  return letters
}

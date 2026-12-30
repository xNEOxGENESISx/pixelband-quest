/**
 * Built-in animated scenes, drawn from code instead of an image:
 *
 *   city     rain on a city at night: lit windows, a wet street, the odd flash of lightning
 *   space    stars drifting past a ringed planet; warp speed while Claude works
 *   aurora   northern lights over mountains and pines
 *   fire     a wall of fire (the classic Doom fire), flames climb while Claude works
 *   creation Michelangelo's hands, and a spark jumping the gap between the fingertips
 *   matrix   green code raining down; it pours while Claude works
 *   aquarium fish, bubbles and swaying weed; the fish dart about while Claude works
 *   sakura   a cherry tree in bloom by moonlight; the wind builds into a gale while Claude works
 *   yozakura the same tree at night, lit from below by paper lanterns
 *   yuzakura the same tree at sunset, birds flying home
 *   hanami   the same tree on a clear spring day
 *   harusame the same tree in spring rain, which gets heavier while Claude works
 *   quest    a hero camps by a fire; while Claude works he runs off, slaying slimes (pixelband クエスト's band)
 *   lofi     a desk on a rainy night; code pours up the screen and the cat sits up to watch
 *
 * A scene is made for one band size and then asked for frames. Each frame gets the time, an
 * `energy` from 0 (idle) to 1 (Claude working) that eases between the two, and `flash`: how long
 * ago a turn finished, which each scene celebrates its own way.
 */
import { CREATION } from './creation-data'
import { hash } from './effects'
import { LANDS as REGION_LANDS, type LandDef } from './lands'
import { downscaleRegion, TRANSPARENT } from './pixelate'
import type { Rgba } from './png'
import { compileSprite, PALETTE, SPRITES, type SpriteDef, type SpriteId } from './sprites'
import { stylize } from './styles'

export const SCENES = ['city', 'space', 'aurora', 'fire', 'creation', 'matrix', 'aquarium', 'sakura', 'yozakura', 'yuzakura', 'hanami', 'harusame', 'quest', 'lofi'] as const
export type SceneName = (typeof SCENES)[number]

export interface SceneInput {
  /** ms since the scene started. */
  t: number
  /** 0 idle .. 1 working. */
  energy: number
  /** ms since a turn finished, or null. */
  flash: number | null
  /** pixelband クエスト's saved hero, for quest (register.ts fills it; other scenes ignore it). */
  game?: GameView
}

/** What quest needs of the saved game (hero.ts `gameView`). */
export interface GameView {
  level: number
  /** How far into the current level, 0..1. */
  expFrac: number
  chapter: number
  /** The chapter boss's HP as a share of the chapter's EXP: 1 when the chapter opens, 0 at its gate. */
  bossHp: number
  /** What recent saved turns brought, each with the scene time (`t`) it came in at. */
  events: readonly QuestEvent[]
  /** The scene time the prologue starts at (a fresh game's first showing), or null. */
  prologueAt: number | null
  /** Companions with him, the latest to join first (companion ids: mage, priest, warrior). W2-b. */
  party?: readonly string[]
  /** What he wears (the best owned, journey.ts `equipped`). W2-b. */
  gear?: { sword: GearLook | null; shield: GearLook | null }
  /** The chapter foe a turn over 2 minutes brings as the mid-boss (a CHAPTER_FOES id; hero.ts `midFoeOf`). W2-c. */
  midFoe?: string
  /** How far into a turn the mid-boss steps in, in ms (LONG_TURN_MS; a demo shortens it). W2-c. */
  midBossAfter?: number
  /** The region id of each chapter entered, chapter 1 first (journey.ts `regionOf`); chapters 5–6 draw theirs. v0.7.1. */
  regions?: readonly string[]
}

/** A piece of gear as the band draws it: a sprites.ts gear shape, its chapter (the material colour), rare or not. */
export interface GearLook { shape: string; chapter: number; rare: boolean }

export interface QuestEvent {
  k: 'levelUp' | 'bossDefeated' | 'chapterOpened' | 'drop' | 'join' | 'midBoss' | 'down' | 'ach'
  chapter?: number
  at: number
  /** drop: what came out of the chest (`dup`: one already owned, it fades away). */
  item?: GearLook & { dup: boolean }
  /** join: the companion's id; midBoss: the foe's sprite id; down: who helps him up (`priest` or `fire`). */
  who?: string
  /** ach (W3-a): how many achievements the turn unlocked, and the highest tier among them (1..5; 0 = only specials). */
  n?: number
  tier?: number
}

export type Renderer = (input: SceneInput) => Uint32Array

/** How long a scene's finish flourish lasts, in ms. */
export const FLASH_MS = 900

export function isScene(name: string): name is SceneName {
  return (SCENES as readonly string[]).includes(name)
}

export function makeScene(name: SceneName, w: number, h: number): Renderer {
  switch (name) {
    case 'city': return city(w, h)
    case 'space': return space(w, h)
    case 'aurora': return aurora(w, h)
    case 'fire': return fire(w, h)
    case 'creation': return creation(w, h)
    case 'matrix': return matrix(w, h)
    case 'aquarium': return aquarium(w, h)
    case 'sakura': case 'yozakura': case 'yuzakura': case 'hanami': case 'harusame': return sakura(w, h, SAKURA_LOOKS[name])
    case 'quest': return quest(w, h)
    case 'lofi': return lofi(w, h)
  }
}

// ---------------------------------------------------------------------------------------------
// Drawing helpers: a float RGB canvas, packed to 0xRRGGBB at the end.

type Rgb = readonly [number, number, number]

class Canvas {
  readonly buf: Float32Array
  constructor(readonly w: number, readonly h: number) { this.buf = new Float32Array(w * h * 3) }
  set(x: number, y: number, c: Rgb) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return
    const o = (y * this.w + x) * 3
    this.buf[o] = c[0]; this.buf[o + 1] = c[1]; this.buf[o + 2] = c[2]
  }
  /** Blend toward `c` by `k`. */
  mix(x: number, y: number, c: Rgb, k: number) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || k <= 0) return
    if (k > 1) k = 1
    const o = (y * this.w + x) * 3
    this.buf[o] += (c[0] - this.buf[o]) * k
    this.buf[o + 1] += (c[1] - this.buf[o + 1]) * k
    this.buf[o + 2] += (c[2] - this.buf[o + 2]) * k
  }
  get(x: number, y: number): Rgb {
    x = Math.min(this.w - 1, Math.max(0, x)); y = Math.min(this.h - 1, Math.max(0, y))
    const o = (y * this.w + x) * 3
    return [this.buf[o], this.buf[o + 1], this.buf[o + 2]]
  }
  pack(): Uint32Array {
    const out = new Uint32Array(this.w * this.h)
    const c = (v: number) => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v))
    for (let i = 0; i < out.length; i++) {
      out[i] = ((c(this.buf[i * 3]) << 16) | (c(this.buf[i * 3 + 1]) << 8) | c(this.buf[i * 3 + 2])) >>> 0
    }
    return out
  }
}

const lerp = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
const smooth = (k: number) => k * k * (3 - 2 * k)
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

/** Smooth value noise in [0, 1). */
function noise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y)
  const fx = smooth(x - ix), fy = smooth(y - iy)
  const a = hash(ix, iy, seed), b = hash(ix + 1, iy, seed)
  const c = hash(ix, iy + 1, seed), d = hash(ix + 1, iy + 1, seed)
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy
}

/** A finished-turn pulse: 1 right at the finish, fading to 0 over FLASH_MS. */
const pulse = (flash: number | null) => (flash === null || flash >= FLASH_MS ? 0 : (1 - flash / FLASH_MS) ** 2)

// ---------------------------------------------------------------------------------------------
// city: rain on a city at night

function city(w: number, h: number): Renderer {
  const NEON: Rgb[] = [[255, 64, 170], [60, 232, 255], [180, 110, 255]]
  const ground = h >= 10 ? Math.max(2, Math.round(h * 0.17)) : h >= 6 ? 1 : 0
  const y0 = h - ground // first row of street

  interface Building { x: number; w: number; top: number; seed: number; antenna: boolean; setback: number; neon: number }
  const far: Building[] = [], near: Building[] = []
  for (let x = -1, i = 0; x < w; i++) {
    const bw = 3 + Math.floor(hash(i, 1, 11) * 5)
    far.push({ x, w: bw, top: Math.round(y0 * (0.3 + hash(i, 2, 11) * 0.4)), seed: i, antenna: false, setback: 0, neon: -1 })
    x += bw
  }
  let signs = 0
  for (let x = -2, i = 0; x < w; i++) {
    const bw = 4 + Math.floor(hash(i, 1, 13) * 8)
    const tall = hash(i, 5, 13) < 0.25
    const top = Math.round(y0 * (tall ? 0.08 + hash(i, 2, 13) * 0.2 : 0.35 + hash(i, 2, 13) * 0.35))
    const setback = bw >= 6 && hash(i, 6, 13) < 0.5 ? 2 + Math.floor(hash(i, 7, 13) * 2) : 0
    const neon = y0 - top >= 8 && hash(i, 8, 13) < 0.3 ? signs++ % NEON.length : -1
    near.push({ x, w: bw, top, seed: 100 + i, antenna: tall && top >= 4 && hash(i, 3, 13) < 0.7, setback, neon })
    x += bw + (hash(i, 4, 13) < 0.3 ? 1 : 0)
  }
  const nearAt = new Int32Array(w).fill(-1)
  near.forEach((b, i) => { for (let x = Math.max(0, b.x); x < Math.min(w, b.x + b.w); x++) nearAt[x] = i })
  const farAt = new Int32Array(w).fill(-1)
  far.forEach((b, i) => { for (let x = Math.max(0, b.x); x < Math.min(w, b.x + b.w); x++) farAt[x] = i })

  const SKY_TOP: Rgb = [5, 7, 22], SKY_MID: Rgb = [22, 18, 50], GLOW: Rgb = [92, 44, 74]
  const CLOUD: Rgb = [52, 48, 84], LIGHTNING: Rgb = [196, 198, 240]
  const FAR: Rgb = [38, 32, 70], NEAR: Rgb = [9, 9, 18], STREET: Rgb = [10, 10, 20]
  const RAIN: Rgb = [178, 194, 236]
  const WARM: Rgb = [255, 196, 108], COOL: Rgb = [164, 204, 255], AMBER: Rgb = [206, 122, 58], DIM: Rgb = [128, 104, 84]

  /** Lightning brightness at time t: random strikes every so often, plus one on a finish. */
  function lightning(t: number, energy: number, flash: number | null): { k: number; slot: number } {
    const SLOT = 9000
    let best = { k: 0, slot: -1 }
    const shape = (dt: number) => (dt < 0 ? 0 : dt < 70 ? 1 : dt < 140 ? 0.25 : dt < 220 ? 0.85 : Math.exp(-(dt - 220) / 180) * 0.6)
    for (const s of [Math.floor(t / SLOT), Math.floor(t / SLOT) - 1]) {
      if (s < 0 || hash(s, 0, 31) > 0.3 + 0.3 * energy) continue
      const k = shape(t - (s * SLOT + hash(s, 1, 31) * (SLOT - 1500)))
      if (k > best.k) best = { k, slot: s }
    }
    if (flash !== null) {
      const k = shape(flash)
      if (k > best.k) best = { k, slot: 1_000_000 + Math.floor((t - flash) / 100) }
    }
    return best
  }

  return ({ t, energy, flash }) => {
    const c = new Canvas(w, h)
    const L = lightning(t, energy, flash)
    const sky = new Uint8Array(w * h)

    // sky, with slow clouds
    for (let y = 0; y < y0; y++) {
      const v = y0 > 1 ? y / (y0 - 1) : 1
      const base = v < 0.55 ? lerp(SKY_TOP, SKY_MID, v / 0.55) : lerp(SKY_MID, GLOW, ((v - 0.55) / 0.45) ** 1.4)
      for (let x = 0; x < w; x++) {
        c.set(x, y, base)
        const n = noise(x * 0.06 + t * 0.0004, y * 0.3, 41) * 0.7 + noise(x * 0.15 + t * 0.0007, y * 0.6, 43) * 0.3
        c.mix(x, y, CLOUD, smooth(clamp01((n - 0.45) / 0.35)) * (0.45 - v * 0.25))
        if (L.k > 0) c.mix(x, y, LIGHTNING, L.k * (0.55 + n * 0.3) * (1 - v * 0.4))
        sky[y * w + x] = 1
      }
    }

    // the lightning bolt itself, behind the buildings
    if (L.k > 0.6 && y0 > 4) {
      let bx = Math.floor(hash(L.slot, 2, 31) * w)
      const end = Math.floor(y0 * (0.55 + hash(L.slot, 3, 31) * 0.35))
      for (let y = 0; y < end; y++) {
        bx += Math.round((hash(L.slot, y, 33) - 0.5) * 2.6)
        if (sky[y * w + bx]) c.set(bx, y, [250, 250, 255])
        if (hash(L.slot, y, 35) < 0.12) { // a small fork
          const fx = bx + (hash(L.slot, y, 37) < 0.5 ? -1 : 1)
          c.mix(fx, y + 1, [220, 220, 255], 0.8)
        }
      }
    }

    // far skyline: flat silhouettes against the glow, a few dim windows
    const lit = (x: number, y: number, seed: number, p: number) => {
      const period = 5 + hash(x, y, seed + 7) * 12
      const epoch = Math.floor((t / 1000 + hash(x, y, seed + 9) * 40) / period)
      return hash(x, y, seed + epoch * 131) < p
    }
    for (let x = 0; x < w; x++) {
      const b = far[farAt[x]]
      if (!b) continue
      for (let y = b.top; y < y0; y++) {
        c.set(x, y, L.k > 0 ? lerp(FAR, [70, 66, 110], L.k * 0.5) : FAR)
        sky[y * w + x] = 0
        if ((x - b.x) % 2 === 1 && (y - b.top) % 3 === 2 && x < b.x + b.w - 1 && lit(x, y, 5, 0.14)) c.set(x, y, DIM)
      }
    }

    // near skyline: dark towers full of windows that switch on and off, antennas blinking red
    for (let x = 0; x < w; x++) {
      const b = near[nearAt[x]]
      if (!b) continue
      const col = x - b.x
      const inset = col < 1 || col >= b.w - 1
      const top = b.setback && inset ? b.top + b.setback : b.top
      for (let y = top; y < y0; y++) {
        c.set(x, y, NEAR)
        sky[y * w + x] = 0
        const row = y - b.top
        if (col % 2 === 1 && col < b.w - 1 && row % 2 === 1 && y < y0 - 1 && lit(x, y, b.seed, 0.4)) {
          const tone = hash(x, y, b.seed + 3)
          c.set(x, y, tone < 0.68 ? WARM : tone < 0.88 ? COOL : AMBER)
        }
      }
      // a neon sign down one edge, flickering now and then
      if (b.neon >= 0 && col === (b.seed % 2 ? 1 : b.w - 2)) {
        const flick = hash(b.seed, Math.floor(t / 90), 29) < 0.04
        for (let y = b.top + 2; y < Math.min(y0 - 1, b.top + 7); y++) c.set(x, y, flick ? [40, 20, 40] : NEON[b.neon])
      }
      if (b.antenna && x === b.x + (b.w >> 1)) {
        for (let y = b.top - 3; y < b.top; y++) c.set(x, y, NEAR)
        const blink = (t + b.seed * 377) % 1600 < 500
        c.set(x, b.top - 3, blink ? [255, 48, 60] : [70, 16, 24])
      }
    }

    // wet street: a rippling reflection of everything above it
    for (let gy = 0; gy < ground; gy++) {
      const y = y0 + gy
      for (let x = 0; x < w; x++) {
        const dx = Math.round((noise(x * 0.25, gy * 1.3 + t * 0.004, 51) - 0.5) * 3)
        const src = c.get(x + dx, y0 - 1 - Math.floor(gy * 0.6))
        const lum = (src[0] + src[1] + src[2]) / 3
        c.set(x, y, lerp(STREET, src, lum > 90 ? 0.75 - gy * 0.08 : 0.4 - gy * 0.06))
        if (gy === 0) c.mix(x, y, [40, 36, 60], 0.35)
      }
    }

    // rain, heavier while Claude works
    const drops = Math.floor(w * h * (0.012 + 0.03 * energy))
    const fall = h + 4
    const SLANT = 0.3
    for (let i = 0; i < drops; i++) {
      const front = hash(i, 4, 21) < 0.25
      const speed = h * (1.8 + hash(i, 1, 21) * 0.8) * (front ? 1.25 : 1) * (1 + energy * 0.35) / 1000 // px per ms
      const p = ((t * speed + hash(i, 2, 21) * fall) % fall) - 3
      const x0 = hash(i, 3, 21) * (w + h * SLANT)
      const len = front ? 4 : 2
      for (let s = 0; s < len; s++) {
        const y = Math.floor(p) - s
        c.mix(Math.round(x0 - (p - s) * SLANT), y, RAIN, (front ? 0.8 : 0.5) * (1 - s / (len + 0.5)))
      }
    }
    // splashes on the street
    const tick = Math.floor(t / 80)
    for (let y = y0; y < h; y++) {
      for (let x = 0; x < w; x++) if (hash(x, y * 7 + tick, 23) < 0.012 + 0.03 * energy) c.mix(x, y, RAIN, 0.55)
    }
    return c.pack()
  }
}

// ---------------------------------------------------------------------------------------------
// space: parallax stars and a ringed planet; warp speed while Claude works

function space(w: number, h: number): Renderer {
  const layers = [
    { density: 0.03, speed: 1.2, bright: 0.45 },
    { density: 0.014, speed: 3.5, bright: 0.75 },
    { density: 0.006, speed: 9, bright: 1 },
  ]
  const TINTS: Rgb[] = [[255, 255, 255], [190, 210, 255], [255, 236, 200], [255, 200, 200]]
  const R = Math.max(2, h * 0.42)
  const px0 = w * 0.76, py0 = h * 0.58
  const BANDS: Rgb[] = [[214, 160, 104], [178, 112, 72], [232, 196, 140], [150, 86, 62], [204, 142, 92]]
  let warp = 0 // eased separately so stars stretch smoothly

  return ({ t, energy, flash }) => {
    const c = new Canvas(w, h)
    warp += (energy - warp) * 0.15
    // deep space with a faint nebula
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        c.set(x, y, lerp([3, 3, 12], [9, 6, 22], y / h))
        const n = noise(x * 0.05 + t * 0.00005, y * 0.12, 61)
        const m = noise(x * 0.09, y * 0.2 + t * 0.00003, 63)
        c.mix(x, y, [70, 30, 100], smooth(clamp01((n - 0.55) / 0.4)) * 0.45)
        c.mix(x, y, [20, 70, 110], smooth(clamp01((m - 0.6) / 0.4)) * 0.35)
      }
    }
    // stars: each layer drifts left at its own speed; at warp they streak
    const mult = 1 + warp * 30
    layers.forEach((L, li) => {
      const n = Math.max(1, Math.floor(w * h * L.density))
      const len = Math.min(w / 2, L.speed * mult * 0.12)
      for (let i = 0; i < n; i++) {
        const span = w + len + 2
        const x = ((hash(i, li, 71) * span - (t / 1000) * L.speed * mult) % span + span) % span - 1
        const y = Math.floor(hash(i, li, 73) * h)
        const tw = li === 0 ? 0.55 + 0.45 * Math.sin(t / 400 + i * 1.7) : 1
        const tint = TINTS[Math.floor(hash(i, li, 75) * TINTS.length)]
        const k = L.bright * tw
        c.mix(Math.floor(x), y, tint, k)
        for (let s = 1; s <= len; s++) c.mix(Math.floor(x) + s, y, tint, k * (1 - s / (len + 1)) * 0.8)
      }
    })
    // a shooting star every so often
    const SLOT = 7000, s = Math.floor(t / SLOT)
    if (hash(s, 0, 77) < 0.5) {
      const dt = t - s * SLOT - hash(s, 1, 77) * 5000
      if (dt > 0 && dt < 500) {
        const sx = hash(s, 2, 77) * w * 0.7 + (dt / 500) * w * 0.3, sy = hash(s, 3, 77) * h * 0.4 + (dt / 500) * h * 0.3
        for (let k = 0; k < 5; k++) c.mix(Math.floor(sx - k), Math.floor(sy - k * 0.5), [255, 255, 255], 0.9 - k * 0.18)
      }
    }
    // ringed planet, lit from the upper left; bands drift as it turns
    const ring = (x: number, y: number, front: boolean) => {
      const dx = (x + 0.5 - px0) / (R * 2.1), dy = (y + 0.5 - py0) / (R * 0.42)
      const d = dx * dx + dy * dy
      if (d < 0.55 || d > 1) return
      if (front !== (y + 0.5 >= py0)) return
      c.mix(x, y, d < 0.75 ? [226, 204, 160] : [178, 150, 116], 0.9)
    }
    const x0 = Math.max(0, Math.floor(px0 - R * 2.2)), x1 = Math.min(w, Math.ceil(px0 + R * 2.2))
    for (let y = 0; y < h; y++) for (let x = x0; x < x1; x++) ring(x, y, false)
    for (let y = Math.floor(py0 - R); y <= Math.ceil(py0 + R); y++) {
      for (let x = Math.floor(px0 - R); x <= Math.ceil(px0 + R); x++) {
        const nx = (x + 0.5 - px0) / R, ny = (y + 0.5 - py0) / R
        const r2 = nx * nx + ny * ny
        if (r2 > 1) continue
        const nz = Math.sqrt(1 - r2)
        const light = clamp01(-0.55 * nx - 0.45 * ny + 0.7 * nz)
        const band = BANDS[Math.floor(noise(ny * 3.2, nx * 0.6 + t * 0.00015, 81) * 2.99 + (ny + 1) * 1.6) % BANDS.length]
        const shade = light < 0.18 ? 0.22 : light < 0.45 ? 0.55 : light < 0.75 ? 0.85 : 1.05
        c.set(x, y, [band[0] * shade, band[1] * shade, band[2] * shade])
      }
    }
    for (let y = 0; y < h; y++) for (let x = x0; x < x1; x++) ring(x, y, true)
    // finish: a hyperspace flash
    const f = pulse(flash)
    if (f > 0) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) c.mix(x, y, [210, 225, 255], f * 0.4)
    return c.pack()
  }
}

// ---------------------------------------------------------------------------------------------
// aurora: northern lights over mountains and pines

function aurora(w: number, h: number): Renderer {
  const ridge = new Float32Array(w).fill(h)
  const lit = new Uint8Array(w) // which side of its peak a column is on
  for (let px = -8, i = 0; px < w + 8; i++) {
    const top = h * (0.34 + hash(i, 0, 91) * 0.26), slope = 0.55 + hash(i, 1, 91) * 0.35
    for (let x = 0; x < w; x++) {
      const y = top + Math.abs(x - px) * slope + (noise(x * 0.5, i, 93) - 0.5) * 1.2
      if (y < ridge[x]) { ridge[x] = y; lit[x] = x < px ? 1 : 0 }
    }
    px += 10 + Math.floor(hash(i, 2, 91) * 14)
  }
  const snowline = h * 0.5
  const trees: { x: number; top: number }[] = []
  for (let x = 0; x < w; x += 2 + Math.floor(hash(x, 0, 95) * 3)) {
    trees.push({ x, top: Math.round(h * (0.74 + hash(x, 1, 95) * 0.14)) })
  }
  const GREEN: Rgb = [70, 255, 158], TEAL: Rgb = [60, 200, 210], VIOLET: Rgb = [168, 90, 236]
  let glow = 0

  return ({ t, energy, flash }) => {
    const c = new Canvas(w, h)
    glow += (energy - glow) * 0.08
    const speed = 1 + glow * 1.6
    const bright = 0.7 + glow * 0.3 + pulse(flash) * 0.6
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        c.set(x, y, lerp([2, 5, 16], [8, 24, 38], y / h))
        if (hash(x, y, 97) < 0.025) c.mix(x, y, [230, 240, 255], 0.35 + 0.35 * Math.sin(t / 500 + x * 3.1 + y))
      }
    }
    // the curtains: a wavy lower edge with rays rising from it
    for (let x = 0; x < w; x++) {
      const edge = h * 0.48 + Math.sin(x * 0.08 + t * 0.00035 * speed) * h * 0.13 + Math.sin(x * 0.21 - t * 0.0006 * speed) * h * 0.06
      const rays = 0.35 + 0.65 * noise(x * 0.3 + t * 0.0009 * speed, t * 0.0002, 99)
      for (let y = 0; y < h; y++) {
        const above = edge - y
        const k = above >= 0 ? Math.exp(-above / (h * 0.3)) * rays : Math.exp(above * 1.4) * rays
        if (k < 0.02) continue
        const col = above < h * 0.12 ? GREEN : above < h * 0.28 ? lerp(GREEN, TEAL, (above - h * 0.12) / (h * 0.16)) : lerp(TEAL, VIOLET, clamp01((above - h * 0.28) / (h * 0.2)))
        c.mix(x, y, col, k * 0.8 * bright)
      }
    }
    // mountains, snow catching the aurora's light
    for (let x = 0; x < w; x++) {
      const top = Math.round(ridge[x])
      for (let y = top; y < h; y++) {
        const snow = y < snowline + (noise(x * 0.4, 5, 94) - 0.5) * 2
        const rock: Rgb = lit[x] ? [30, 42, 64] : [18, 26, 44]
        const cap: Rgb = lit[x] ? [196, 214, 230] : [120, 142, 170]
        c.set(x, y, snow ? lerp(cap, GREEN, 0.15 * bright) : rock)
      }
    }
    // pines along the bottom
    for (const tr of trees) {
      for (let y = tr.top; y < h; y++) {
        const half = Math.floor((y - tr.top) / 2)
        for (let dx = -half; dx <= half; dx++) c.set(tr.x + dx, y, [3, 8, 12])
      }
    }
    return c.pack()
  }
}

// ---------------------------------------------------------------------------------------------
// fire: the Doom fire, over your terminal's own background

function fire(w: number, h: number): Renderer {
  const PALETTE: number[] = [
    0x070707, 0x1f0707, 0x2f0f07, 0x470f07, 0x571707, 0x671f07, 0x771f07, 0x8f2707, 0x9f2f07,
    0xaf3f07, 0xbf4707, 0xc74707, 0xdf4f07, 0xdf5707, 0xdf5707, 0xd75f07, 0xd7670f, 0xcf6f0f,
    0xcf770f, 0xcf7f0f, 0xcf8717, 0xc78717, 0xc78f17, 0xc7971f, 0xbf9f1f, 0xbf9f1f, 0xbfa727,
    0xbfa727, 0xbfaf2f, 0xb7af2f, 0xb7b72f, 0xb7b737, 0xcfcf6f, 0xdfdf9f, 0xefefc7, 0xffffff, 0xffffff,
  ]
  const MAX = PALETTE.length - 1
  const heat = new Float32Array(w * h)
  const STEP_MS = 40
  let step = -1
  let reach = 0.45

  function advance(s: number, energy: number, boost: number) {
    const target = 0.45 + energy * 0.5 + boost * 0.3
    reach += (target - reach) * 0.05
    const decayPerRow = MAX / (Math.max(2, h) * reach)
    const wind = (noise(s * 0.01, 0, 104) - 0.5) * 0.6
    for (let x = 0; x < w; x++) {
      const n = noise(x * 0.09, s * 0.02, 101) * 0.65 + noise(x * 0.3, s * 0.05, 102) * 0.35
      heat[(h - 1) * w + x] = MAX * (0.5 + 0.5 * n)
    }
    for (let y = 0; y < h - 1; y++) {
      for (let x = 0; x < w; x++) {
        const r = hash(x, y, s * 7 + 103)
        const src = heat[(y + 1) * w + x]
        const tongue = 0.55 + noise(x * 0.18, (y + s * 0.6) * 0.15, 106) * 0.9
        const decay = decayPerRow * (0.3 + r * 1.4) * tongue
        const dx = r < 0.33 + wind ? -1 : r < 0.66 + wind ? 0 : 1
        const tx = Math.min(w - 1, Math.max(0, x + dx))
        heat[y * w + tx] = Math.max(0, src - decay)
      }
    }
  }

  return ({ t, energy, flash }) => {
    const target = Math.floor(t / STEP_MS)
    if (step < 0 || target < step) step = target - 30 // fresh start: warm it up
    const boost = pulse(flash)
    for (let s = Math.max(step + 1, target - 30); s <= target; s++) advance(s, energy, boost)
    step = target
    const out = new Uint32Array(w * h)
    for (let i = 0; i < out.length; i++) {
      const v = Math.round(heat[i])
      out[i] = v <= 1 ? TRANSPARENT : PALETTE[Math.min(MAX, v)]
    }
    // embers drifting up, more of them on a finish
    const embers = Math.floor(w * (0.04 + 0.05 * energy + boost * 0.25))
    for (let i = 0; i < embers; i++) {
      const life = 1400 + hash(i, 1, 105) * 1200
      const p = ((t + hash(i, 2, 105) * life) % life) / life
      const x = Math.floor(hash(i, 3, 105) * w + Math.sin(p * 6 + i) * 1.5)
      const y = Math.floor((1 - p) * h * 0.9)
      if (x >= 0 && x < w && y >= 0 && y < h && heat[y * w + x] < MAX * 0.4) out[y * w + x] = p < 0.6 ? 0xffb347 : 0xc05020
    }
    return out
  }
}

// ---------------------------------------------------------------------------------------------
// creation: Michelangelo's hands (public domain), with a spark in the gap

let painting: Rgba | null = null

/** The painting strip, unpacked from its palette the first time it's needed. */
function paintingStrip(): Rgba {
  if (painting) return painting
  const pal = Uint8Array.fromBase64(CREATION.palette), idx = Uint8Array.fromBase64(CREATION.indices)
  const data = new Uint8Array(idx.length * 4)
  for (let i = 0; i < idx.length; i++) {
    const p = idx[i] * 3
    data[i * 4] = pal[p]; data[i * 4 + 1] = pal[p + 1]; data[i * 4 + 2] = pal[p + 2]; data[i * 4 + 3] = 255
  }
  painting = { width: CREATION.width, height: CREATION.height, data }
  return painting
}

function creation(w: number, h: number): Renderer {
  const src = paintingStrip()
  // Zoomed in on the hands for a small band, showing more of the arms as it gets wider.
  const frac = Math.min(0.5, Math.max(0.22, 0.12 + w / 600))
  let cw = frac * CREATION.fullWidth, ch = (cw * h) / w
  if (ch > src.height) { ch = src.height; cw = (ch * w) / h }
  if (cw > src.width) { cw = src.width; ch = (cw * h) / w }
  const x0 = Math.min(src.width - cw, Math.max(0, CREATION.gap.x - cw / 2))
  const y0 = Math.min(src.height - ch, Math.max(0, CREATION.gap.y - ch / 2))
  const base = stylize(downscaleRegion(src, { x: x0, y: y0, w: cw, h: ch }, w, h), 'original', 16).px
  const sx = ((CREATION.gap.x - x0) / cw) * w, sy = ((CREATION.gap.y - y0) / ch) * h
  const SPARK: Rgb = [255, 122, 36], HOT: Rgb = [255, 214, 120], WHITE: Rgb = [255, 255, 255]
  const scale = Math.max(1, h / 16)
  let glow = 0

  return ({ t, energy, flash }) => {
    const c = new Canvas(w, h)
    glow += (energy - glow) * 0.12
    const f = pulse(flash)
    const beat = 0.5 + 0.5 * Math.sin(t / 520)
    // The fresco is pale, so a spark painted on it barely shows. Instead the scene is lit low and
    // the spark lights the fingertips around it; while Claude works the room dims further.
    const dim = 0.74 - glow * 0.2 + f * 0.26
    const sigma = (5 + beat * 1.5 + glow * 5) * scale
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d2 = (x + 0.5 - sx) ** 2 + ((y + 0.5 - sy) * 1.3) ** 2
        const light = Math.exp(-d2 / (2 * sigma * sigma))
        const b = base[y * w + x], lit = dim + (1.08 - dim) * light
        c.set(x, y, [((b >> 16) & 255) * lit, ((b >> 8) & 255) * lit, (b & 255) * lit])
        c.mix(x, y, SPARK, light * (0.22 + glow * 0.18))
      }
    }
    const radius = (2 + beat * 0.8 + glow * 1.8 + f * 6) * scale
    const strength = 0.55 + beat * 0.2 + glow * 0.25 + f * 0.4

    // the glow around the gap: orange falling off, a white-hot core
    const reach = Math.ceil(radius * 1.6)
    for (let y = Math.floor(sy - reach); y <= Math.ceil(sy + reach); y++) {
      for (let x = Math.floor(sx - reach); x <= Math.ceil(sx + reach); x++) {
        const d = Math.hypot(x + 0.5 - sx, y + 0.5 - sy)
        if (d > radius * 1.6) continue
        const k = Math.max(0, 1 - d / (radius * 1.6)) ** 2 * strength
        c.mix(x, y, SPARK, k)
        if (d < radius * 0.35) c.mix(x, y, d < radius * 0.18 ? WHITE : HOT, 0.9)
      }
    }
    // a four-point twinkle every so often, all the time while Claude works
    const tick = Math.floor(t / 80)
    if (glow > 0.3 || hash(tick >> 2, 0, 111) < 0.3) {
      const arm = Math.round((1.5 + glow * 2.5 + beat) * scale)
      for (let k = 1; k <= arm; k++) {
        const a = 0.8 * (1 - k / (arm + 1))
        c.mix(Math.floor(sx) + k, Math.floor(sy), WHITE, a); c.mix(Math.floor(sx) - k, Math.floor(sy), WHITE, a)
        c.mix(Math.floor(sx), Math.floor(sy) + k, WHITE, a * 0.8); c.mix(Math.floor(sx), Math.floor(sy) - k, WHITE, a * 0.8)
      }
    }
    // while Claude works: little arcs crackling out from the spark, and embers drifting off
    if (glow > 0.15) {
      const arcs = 1 + Math.round(glow * 2)
      for (let a = 0; a < arcs; a++) {
        const ang = hash(tick, a, 113) * Math.PI * 2, len = (3 + hash(tick, a, 115) * 5) * scale
        let x = sx, y = sy
        for (let k = 0; k < len; k++) {
          x += Math.cos(ang) + (hash(tick, a * 50 + k, 117) - 0.5) * 1.4
          y += Math.sin(ang) * 0.6 + (hash(tick, a * 50 + k, 119) - 0.5) * 1.4
          c.mix(Math.floor(x), Math.floor(y), HOT, glow * (1 - k / len))
        }
      }
      for (let i = 0; i < 6; i++) {
        const life = 900 + hash(i, 1, 121) * 600
        const p = ((t + hash(i, 2, 121) * life) % life) / life
        const ang = hash(i, 3, 121) * Math.PI * 2
        c.mix(Math.floor(sx + Math.cos(ang) * p * 10 * scale), Math.floor(sy + Math.sin(ang) * p * 5 * scale), SPARK, glow * (1 - p))
      }
    }
    // a finished turn: the light floods out from the gap in a ring
    if (f > 0) {
      const ring = (1 - f ** 0.5) * Math.max(w, h * 2) * 0.6
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const d = Math.abs(Math.hypot(x + 0.5 - sx, (y + 0.5 - sy) * 1.5) - ring)
          if (d < 2.5) c.mix(x, y, HOT, (1 - d / 2.5) * f * 0.8)
          c.mix(x, y, [255, 214, 160], f * 0.25)
        }
      }
    }
    return c.pack()
  }
}

// ---------------------------------------------------------------------------------------------
// matrix: green code rain

function matrix(w: number, h: number): Renderer {
  const HEAD: Rgb = [210, 255, 215], BRIGHT: Rgb = [40, 255, 90], DARK: Rgb = [0, 70, 25], BG: Rgb = [2, 8, 4]
  // Each column runs its own streams: a speed, a trail length, a pause between drops.
  const cols = Array.from({ length: w }, (_, x) => ({
    speed: h * (0.55 + hash(x, 1, 131) * 0.9), // px per second
    trail: Math.max(3, Math.round(h * (0.35 + hash(x, 2, 131) * 0.6))),
    phase: hash(x, 3, 131),
    active: hash(x, 4, 131),
  }))
  let pour = 0

  return ({ t, energy, flash }) => {
    const c = new Canvas(w, h)
    pour += (energy - pour) * 0.1
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) c.set(x, y, BG)
    const tick = Math.floor(t / 90)
    for (let x = 0; x < w; x++) {
      const col = cols[x]
      if (col.active > 0.45 + pour * 0.4) continue // fewer columns at rest; nearly all of them while Claude works
      const speed = col.speed * (1 + pour * 1.6)
      const span = h + col.trail + h * 0.6 * (1 - pour) // the gap before the next drop
      const head = ((t / 1000) * speed + col.phase * span) % span
      for (let k = 0; k < col.trail; k++) {
        const y = Math.floor(head) - k
        if (y < 0 || y >= h) continue
        const fade = 1 - k / col.trail
        // The glyphs in a trail keep changing: some pixels flicker brighter or drop out.
        const flick = hash(x, y * 31 + tick, 133)
        if (flick < 0.12) continue
        const tone = k === 0 ? HEAD : lerp(DARK, BRIGHT, fade ** 1.4 * (flick > 0.85 ? 1 : 0.8))
        c.set(x, y, tone)
      }
    }
    // a finished turn: a bright scan sweeps down the screen
    const f = pulse(flash)
    if (f > 0) {
      const sy = (1 - f) * (h + 4) - 2
      for (let y = 0; y < h; y++) {
        const d = Math.abs(y - sy)
        if (d < 3) for (let x = 0; x < w; x++) c.mix(x, y, HEAD, (1 - d / 3) * 0.8)
      }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) c.mix(x, y, BRIGHT, f * 0.15)
    }
    return c.pack()
  }
}

// ---------------------------------------------------------------------------------------------
// aquarium: fish, bubbles and weed

function aquarium(w: number, h: number): Renderer {
  const sand = Math.max(1, Math.round(h * 0.12))
  const floor = h - sand
  const TOP: Rgb = [24, 104, 168], DEEP: Rgb = [6, 32, 78], SAND: Rgb = [196, 170, 112], SAND2: Rgb = [168, 142, 92]
  const WEED: Rgb = [40, 150, 70], WEED2: Rgb = [24, 108, 52], BUBBLE: Rgb = [200, 232, 255]
  const KINDS: { body: Rgb; stripe?: Rgb; fin: Rgb }[] = [
    { body: [255, 128, 32], stripe: [255, 255, 255], fin: [230, 90, 20] },  // clownfish
    { body: [60, 110, 230], stripe: [250, 220, 40], fin: [30, 60, 170] },   // blue tang
    { body: [250, 220, 50], fin: [220, 170, 20] },                          // yellow tang
    { body: [230, 70, 110], fin: [180, 40, 80] },                           // a pink one
  ]
  const weeds = Array.from({ length: Math.max(2, Math.round(w / 11)) }, (_, i) => ({
    x: Math.floor(hash(i, 1, 141) * w), tall: Math.round(floor * (0.3 + hash(i, 2, 141) * 0.45)), phase: hash(i, 3, 141) * 6,
  }))
  const fish = Array.from({ length: Math.max(2, Math.round(w / 16)) }, (_, i) => ({
    kind: KINDS[i % KINDS.length],
    len: 4 + Math.floor(hash(i, 1, 143) * 3) + (h >= 24 ? 1 : 0),
    y: 2 + hash(i, 2, 143) * Math.max(1, floor - 6),
    speed: 3 + hash(i, 3, 143) * 5, // px per second
    dir: hash(i, 4, 143) < 0.5 ? 1 : -1,
    offset: hash(i, 5, 143) * (w + 20),
    bob: hash(i, 6, 143) * 6,
  }))
  const vents = Array.from({ length: Math.max(1, Math.round(w / 30)) }, (_, i) => Math.floor(hash(i, 7, 143) * w))
  let dart = 0, travelled = 0, lastT = 0

  return ({ t, energy, flash }) => {
    const c = new Canvas(w, h)
    dart += (energy - dart) * 0.08
    const dt = Math.max(0, Math.min(200, t - lastT)); lastT = t
    travelled += (dt / 1000) * (1 + dart * 2.2)
    // water, with slow shafts of light from the surface
    for (let y = 0; y < floor; y++) {
      for (let x = 0; x < w; x++) {
        c.set(x, y, lerp(TOP, DEEP, y / Math.max(1, floor)))
        const ray = Math.sin((x + y * 0.6) * 0.18 + t * 0.0006) * Math.sin((x - y * 0.3) * 0.07 - t * 0.0004)
        if (ray > 0.55) c.mix(x, y, [120, 200, 240], (ray - 0.55) * 0.5 * (1 - y / floor))
      }
    }
    // sand
    for (let y = floor; y < h; y++) for (let x = 0; x < w; x++) c.set(x, y, hash(x, y, 145) < 0.3 ? SAND2 : SAND)
    // weed, swaying from the root
    for (const wd of weeds) {
      for (let k = 0; k < wd.tall; k++) {
        const sway = Math.sin(t * 0.0015 + wd.phase + k * 0.35) * (k / wd.tall) * 2.2
        const x = Math.round(wd.x + sway), y = floor - 1 - k
        c.set(x, y, k % 3 === 0 ? WEED2 : WEED)
        if (k % 4 === 2) c.set(x + (k % 8 < 4 ? 1 : -1), y, WEED2)
      }
    }
    // bubbles from the vents, more while Claude works and a burst when it finishes
    const f = pulse(flash)
    const per = 3 + Math.round(dart * 5 + f * 12)
    for (const vx of vents) {
      for (let i = 0; i < per; i++) {
        const life = 2600 + hash(vx, i, 147) * 1600
        const p = ((t + hash(vx, i, 149) * life) % life) / life
        const y = Math.round(floor - 1 - p * floor)
        const x = Math.round(vx + Math.sin(p * 9 + i) * 1.2 + (hash(vx, i, 151) - 0.5) * 4)
        c.mix(x, y, BUBBLE, 0.75)
      }
    }
    // fish
    for (const fi of fish) {
      const span = w + fi.len * 2 + 8
      const pos = (((fi.offset + travelled * fi.speed * fi.dir) % span) + span) % span - fi.len - 4
      const x0 = Math.round(pos)
      const y0 = Math.round(fi.y + Math.sin(t * 0.0012 + fi.bob) * 1.2)
      const flap = Math.floor(t / (180 - dart * 90)) % 2
      const body = fi.kind.body, fin = fi.kind.fin
      for (let k = 0; k < fi.len; k++) {
        const x = fi.dir > 0 ? x0 + k : x0 + fi.len - 1 - k // k = 0 at the tail
        const thick = k === 0 ? 0 : k === fi.len - 1 ? 0 : k < fi.len / 2 ? 1 : 1
        for (let dy = -thick; dy <= thick; dy++) c.set(x, y0 + dy, k === 0 ? fin : body)
        if (fi.kind.stripe && k === Math.floor(fi.len / 2)) for (let dy = -thick; dy <= thick; dy++) c.set(x, y0 + dy, fi.kind.stripe)
      }
      // the tail flaps; the eye looks where it's going
      const tailX = fi.dir > 0 ? x0 - 1 : x0 + fi.len
      c.set(tailX, y0 + (flap ? -1 : 1), fin)
      const eyeX = fi.dir > 0 ? x0 + fi.len - 2 : x0 + 1
      c.set(eyeX, y0 - 1 >= 0 && fi.len > 4 ? y0 : y0, [16, 16, 24])
    }
    return c.pack()
  }
}

// ---------------------------------------------------------------------------------------------
// sakura and friends: a cherry tree in bloom by a pond, Fuji beyond, in five lights. They share one
// renderer; a look sets the palette and what else is in the sky.

/** The sun or the moon: where it sits (fractions of the band) and how it glows. */
interface SakuraLight { x: number; y: number; r: number; disc: Rgb; glow: Rgb; glowK: number; halo: number; craters: boolean }

interface SakuraLook {
  sky: readonly [Rgb, Rgb, Rgb]
  /** 0 for none, 1 for a full night sky; above 0.6 the odd shooting star crosses it too. */
  stars: number
  light: SakuraLight | null
  fuji: Rgb; snow: Rgb
  /** How far Fuji fades into the low sky. */
  haze: number
  water: readonly [Rgb, Rgb]; reflect: Rgb
  bank: Rgb; bark: Rgb
  /** Cloud colours away from and near the light, the usual cover, and the band of sky they cross. */
  cloud: readonly [Rgb, Rgb]; cover: number; cloudY: number; cloudH: number
  gust: Rgb
  /** Blossom pulled toward a colour (the light of the hour), and by how much. */
  tint: readonly [Rgb, number] | null
  /** Paper lanterns along the shore that light the blossom from below. */
  lanterns?: boolean
  /** A drizzle that gets heavier while Claude works, rings spreading on the pond. */
  rain?: boolean
  /** Colour of the birds that now and then fly past (day and dusk). */
  birds?: Rgb
}

const SAKURA_LOOKS: Record<'sakura' | 'yozakura' | 'yuzakura' | 'hanami' | 'harusame', SakuraLook> = {
  sakura: {
    sky: [[14, 12, 40], [52, 34, 86], [150, 86, 130]], stars: 1,
    light: { x: 0.86, y: 0.2, r: 0.09, disc: [255, 244, 226], glow: [255, 226, 236], glowK: 0.35, halo: 4, craters: true },
    fuji: [38, 28, 70], snow: [206, 194, 230], haze: 0,
    water: [[20, 16, 42], [10, 9, 26]], reflect: [240, 214, 178], bank: [24, 16, 28], bark: [44, 26, 34],
    cloud: [[62, 46, 96], [196, 172, 204]], cover: 0.12, cloudY: 0.24, cloudH: 0.3, gust: [228, 218, 255], tint: null,
  },
  yozakura: {
    sky: [[6, 6, 20], [20, 16, 42], [44, 28, 60]], stars: 0.8, light: null,
    fuji: [22, 18, 40], snow: [92, 86, 124], haze: 0,
    water: [[12, 10, 26], [6, 6, 16]], reflect: [255, 196, 120], bank: [18, 12, 20], bark: [36, 22, 28],
    cloud: [[30, 24, 52], [30, 24, 52]], cover: 0.06, cloudY: 0.2, cloudH: 0.25, gust: [255, 214, 190],
    tint: [[70, 40, 84], 0.25], lanterns: true,
  },
  yuzakura: {
    sky: [[40, 36, 96], [196, 96, 128], [255, 172, 112]], stars: 0.3,
    light: { x: 0.8, y: 0.6, r: 0.13, disc: [255, 224, 168], glow: [255, 150, 100], glowK: 0.5, halo: 5, craters: false },
    fuji: [76, 40, 88], snow: [244, 170, 168], haze: 0.05,
    water: [[96, 52, 92], [40, 24, 58]], reflect: [255, 192, 124], bank: [34, 18, 34], bark: [48, 24, 36],
    cloud: [[124, 62, 104], [255, 186, 150]], cover: 0.18, cloudY: 0.3, cloudH: 0.28, gust: [255, 222, 228],
    tint: [[255, 160, 120], 0.14], birds: [44, 22, 44],
  },
  hanami: {
    sky: [[72, 132, 212], [132, 186, 238], [208, 230, 248]], stars: 0,
    light: { x: 0.9, y: 0.16, r: 0.08, disc: [255, 252, 236], glow: [255, 250, 222], glowK: 0.45, halo: 5, craters: false },
    fuji: [98, 118, 178], snow: [246, 248, 255], haze: 0.25,
    water: [[78, 136, 194], [42, 88, 150]], reflect: [255, 255, 240], bank: [74, 116, 62], bark: [72, 44, 42],
    cloud: [[206, 216, 236], [255, 255, 255]], cover: 0.22, cloudY: 0.22, cloudH: 0.3, gust: [255, 255, 255],
    tint: null, birds: [52, 56, 80],
  },
  harusame: {
    sky: [[28, 28, 42], [52, 50, 70], [88, 82, 102]], stars: 0, light: null,
    fuji: [58, 54, 78], snow: [150, 146, 170], haze: 0.45,
    water: [[34, 34, 52], [18, 18, 30]], reflect: [140, 136, 160], bank: [26, 22, 30], bark: [36, 26, 32],
    cloud: [[66, 64, 86], [66, 64, 86]], cover: 0.5, cloudY: 0.2, cloudH: 0.45, gust: [196, 196, 220],
    tint: [[150, 140, 166], 0.18], rain: true,
  },
}

function sakura(w: number, h: number, look: SakuraLook): Renderer {
  const DEEP: Rgb = [206, 84, 134], MID: Rgb = [244, 150, 184], LIGHT: Rgb = [255, 202, 218], WHITE: Rgb = [255, 236, 242]
  const WARM: Rgb = [255, 206, 150], LANTERN: Rgb = [255, 226, 168], RAIN: Rgb = [176, 178, 210]
  const [SKY_TOP, SKY_MID, SKY_LOW] = look.sky
  const L = look.light
  const u = Math.max(1, h / 16) // distances are tuned at 16 pixels tall

  const water = Math.min(h - 1, Math.max(1, Math.round(h * 0.84)))
  const lx = L ? Math.round(w * L.x) : 0, ly = L ? Math.round(h * L.y) : 0, lr = L ? Math.max(1, h * L.r) : 0
  // Fuji: steep near the flat summit, easing out toward the water
  const peakX = w * 0.66, peakY = h * 0.38
  const ridge = new Float32Array(w)
  for (let x = 0; x < w; x++) {
    const dx = Math.max(0, Math.abs(x - peakX) - h * 0.05)
    ridge[x] = Math.min(water, peakY + (water - peakY) * 1.15 * (1 - Math.exp(-dx / (h * 0.9))))
  }
  const snowline = peakY + (water - peakY) * 0.22
  // the tree: a trunk leaning right from the bank, branches out to clumps of blossom
  const tx = Math.max(1, Math.round(w * 0.09)), crownX = tx + h * 0.2, crownY = h * 0.42
  const trunkW = Math.max(1, Math.round(h / 12))
  const bankW = Math.round(tx + h * 0.45)
  const clumpCount = Math.max(3, Math.round((w * 0.6) / Math.max(1, h * 0.32)))
  const clumps = Array.from({ length: clumpCount }, (_, i) => ({
    x: ((i + 0.5) / clumpCount) * w * 0.6 + (hash(i, 1, 161) - 0.5) * h * 0.2,
    y: h * (0.06 + hash(i, 2, 161) * 0.3) + (i === clumpCount - 1 ? h * 0.12 : 0), // the far tip droops
    r: Math.max(1, h * (0.15 + hash(i, 3, 161) * 0.1)),
  }))
  // how deep inside the canopy each pixel sits: 1 at a clump's heart, 0 at its edge
  const canopy = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let best = 0
      for (const cl of clumps) best = Math.max(best, 1 - Math.hypot(x - cl.x, (y - cl.y) * 1.15) / cl.r)
      canopy[y * w + x] = best
    }
  }
  /** A limb from (x0, y0) to (x1, y1), bowed up by `bow` pixels at its middle. */
  const limb = (c: Canvas, x0: number, y0: number, x1: number, y1: number, bow: number) => {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 1.5))
    for (let s = 0; s <= steps; s++) {
      const k = s / steps
      c.set(Math.round(x0 + (x1 - x0) * k), Math.round(y0 + (y1 - y0) * k - bow * 4 * k * (1 - k)), look.bark)
    }
  }
  // paper lanterns on posts along the shore under the tree, and how much of their light reaches each pixel
  const lanternTop = Math.round(water - Math.max(2, h * 0.24)), lanternH = Math.max(1, Math.round(h * 0.12)), lanternW = Math.max(1, Math.round(h / 10))
  const lanternCount = look.lanterns ? Math.max(2, Math.round((w * 0.62) / Math.max(5, h * 1.1))) : 0
  const lanterns = Array.from({ length: lanternCount }, (_, i) => Math.round(w * (0.05 + (0.6 * (i + 0.5)) / lanternCount)))
  const lit = new Float32Array(w * h)
  for (const lx0 of lanterns) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const k = 1 - Math.hypot(x - lx0, (y - lanternTop) * 0.8) / (h * 0.55)
        if (k > 0) lit[y * w + x] = Math.max(lit[y * w + x], k * k)
      }
    }
  }
  // petals in the air: a few at idle, more while Claude works, most in a long spell's strong wind
  const IDLE = 1 / 70, WORK = 1 / 28, STORM = 1 / 24
  const petals = Array.from({ length: Math.max(6, Math.round(w * h * STORM)) }, (_, i) => ({
    x: hash(i, 1, 163) * (w + 8), y: hash(i, 2, 163) * (h + 4),
    speed: 0.6 + hash(i, 3, 163) * 0.8, phase: hash(i, 4, 163) * 6.3, active: hash(i, 5, 163),
  }))
  const lines = Math.max(2, Math.round((w * h) / 480))
  let gust = 0, storm = 0, workT = 0, raft = 0, fall = 0, drift = 0, ripple = 0, cloudX = 0, lastT = 0

  return ({ t, energy, flash }) => {
    const c = new Canvas(w, h)
    const dt = Math.max(0, Math.min(200, t - lastT)); lastT = t
    const s = dt / 1000
    // at idle, now and then a breeze wakes the tree for a couple of seconds
    const BREEZE = 14000, bi = Math.floor(t / BREEZE)
    const bk = (t - bi * BREEZE - 3000 - hash(bi, 0, 181) * 6000) / 2600
    const breeze = hash(bi, 1, 181) < 0.6 && bk > 0 && bk < 1 ? Math.sin(bk * Math.PI) : 0
    gust += (Math.max(energy, breeze * 0.35) - gust) * 0.08
    // the longer Claude works, the harder it blows (full strength after ~12 s): spring's first gale
    workT = energy > 0.5 ? workT + s : Math.max(0, workT - s * 3)
    storm += (smooth(clamp01((workT - 3) / 9)) * energy - storm) * 0.05
    // fallen petals gather into rafts on the pond in a long spell, and slowly drift apart after
    raft = clamp01(raft + s * (storm * 0.05 - 0.006))
    // gust fronts sweep left to right every few seconds while Claude works
    const P = 2800, frontX = ((t % P) / P) * w * 1.6 - w * 0.3
    const kick = (x: number) => gust * Math.exp(-(((x - frontX) / Math.max(2, w * 0.12)) ** 2))
    fall += s * (1 + gust * 0.7 + storm * 0.8) * (look.rain ? 1.5 : 1)
    drift += s * (0.15 + gust * 1.8 + storm * 2.4)
    ripple += s * (1 + gust * 1.5 + storm * 2.5)
    cloudX += s * u * (0.5 + gust * 2 + storm * 6)
    const f = pulse(flash)
    // sky and stars
    for (let y = 0; y < h; y++) {
      const k = y / Math.max(1, water)
      const sky = k < 0.5 ? lerp(SKY_TOP, SKY_MID, k * 2) : lerp(SKY_MID, SKY_LOW, clamp01((k - 0.5) * 2))
      for (let x = 0; x < w; x++) {
        c.set(x, y, sky)
        if (y < h * 0.45 && hash(x, y, 165) < 0.02 * look.stars) c.mix(x, y, [235, 230, 255], 0.3 + 0.3 * Math.sin(t / 600 + x * 2.3 + y))
      }
    }
    // a shooting star now and then on a clear night
    const SLOT = 23000, si = Math.floor(t / SLOT), st = t - si * SLOT - 2000 - hash(si, 1, 191) * 15000
    if (look.stars > 0.6 && hash(si, 0, 191) < 0.5 && st > 0 && st < 450) {
      const k = st / 450, sx = w * (0.3 + hash(si, 2, 191) * 0.3) + k * w * 0.12, sy = h * (0.05 + hash(si, 3, 191) * 0.15) + k * h * 0.12
      for (let j = 0; j < 5; j++) c.mix(Math.round(sx - j * u), Math.round(sy - j * 0.5 * u), [255, 255, 255], (0.9 - j * 0.18) * (1 - k * 0.5))
    }
    // the sun or moon and its halo, behind clouds that drift by at idle and race in a strong wind
    const cover = look.cover + 0.3 * noise(t / 26000, 0.5, 183) + storm * 0.18
    const cloudAt = (x: number, y: number) => {
      const band = 1 - Math.abs(y - h * look.cloudY) / (h * look.cloudH)
      if (band <= 0) return 0
      const n = noise((x - cloudX) * 0.07 / u, y * 0.4 / u, 185)
      return smooth(clamp01((n - (1 - cover)) / 0.22)) * band
    }
    const veil = L ? cloudAt(lx, ly) : 0
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = L ? Math.hypot(x - lx, y - ly) : Infinity
        if (L && d <= lr) c.set(x, y, L.craters && hash(x, y, 167) < 0.15 ? lerp(L.disc, [200, 186, 180], 0.4) : L.disc)
        else if (L && d < lr * L.halo) c.mix(x, y, L.glow, (1 - d / (lr * L.halo)) ** 2 * (L.glowK + f * 0.4) * (1 - veil * 0.7))
        const a = cloudAt(x, y)
        if (a > 0) c.mix(x, y, lerp(look.cloud[0], look.cloud[1], L ? clamp01(1 - d / (lr * 5)) : 0), a * 0.6)
      }
    }
    // birds flying home across a day or dusk sky
    const BIRDS = 19000, bj = Math.floor(t / BIRDS), bt = (t - bj * BIRDS - 1500 - hash(bj, 0, 211) * 9000) / 6000
    if (look.birds && hash(bj, 1, 211) < 0.65 && bt > 0 && bt < 1) {
      const flock = 2 + Math.floor(hash(bj, 2, 211) * 3), y0 = h * (0.1 + hash(bj, 3, 211) * 0.2)
      for (let b = 0; b < flock; b++) {
        const x = Math.round(w + 3 - bt * (w + 10) + b * 3 * u), y = Math.round(y0 + (b % 2 ? 1 : -1) * Math.ceil(b / 2) * u + Math.sin(bt * 6 + b) * 0.5 * u)
        const up = Math.sin(t / 110 + b * 2) > 0 ? 1 : 0
        c.set(x, y, look.birds); c.set(x - 1, y - up, look.birds); c.set(x + 1, y - up, look.birds)
      }
    }
    // Fuji, hazy with distance
    for (let x = 0; x < w; x++) {
      for (let y = Math.round(ridge[x]); y < water; y++) {
        const snow = y < snowline + (noise(x * 0.5, 3, 169) - 0.5) * h * 0.08
        c.set(x, y, lerp(snow ? look.snow : look.fuji, SKY_LOW, clamp01((y - snowline) / Math.max(1, water - snowline)) * 0.18 + look.haze))
      }
    }
    // streaks of wind across the sky: the gale's, and the ones riding each gust front
    if (storm > 0.02 || gust > 0.3) {
      for (let i = 0; i < lines; i++) {
        const len = Math.round((0.06 + hash(i, 2, 187) * 0.12) * w), span = w + len * 2
        const head = ((hash(i, 0, 187) * span + (t / 1000) * w * (0.9 + hash(i, 3, 187) * 0.9)) % span) - len
        const y0 = hash(i, 1, 187) * water * 0.95
        for (let j = 0; j < len; j++) {
          const x = Math.round(head - j)
          c.mix(x, Math.round(y0 + Math.sin(x * 0.12 + i) * 0.7 * u), look.gust, (storm * 0.16 + kick(x) * 0.3) * (1 - j / len))
        }
      }
    }
    // the pond: the light's reflection breaking up (choppier in the wind), petals floating on it,
    // gathering into rafts in a long spell
    const floatShift = Math.floor(drift * h * 0.15)
    for (let y = water; y < h; y++) {
      const depth = (y - water) / Math.max(1, h - water)
      for (let x = 0; x < w; x++) {
        c.set(x, y, lerp(look.water[0], look.water[1], depth))
        if (L && Math.abs(x - lx) < lr * 1.2 + (y - water) * 0.4 && Math.sin(y * 2.1 + ripple * 3.3 + x * 0.6) > 0.1) {
          c.mix(x, y, look.reflect, (0.7 - depth * 0.3) * (1 - veil * 0.6))
        }
        if (hash(x - floatShift, y, 171) < 0.05 + storm * 0.04) c.mix(x, y, MID, 0.7)
        else if (raft > 0.02 && noise((x - floatShift) * 0.3, y * 0.9, 201) > 1 - raft * 0.45) c.mix(x, y, hash(x - floatShift, y, 202) < 0.5 ? LIGHT : MID, 0.8)
      }
    }
    // rain rings spreading on the pond
    if (look.rain && h - water > 0) {
      const rings = Math.max(2, Math.round((w * (h - water)) / 40 * (0.6 + gust)))
      for (let i = 0; i < rings; i++) {
        const per = 900 + hash(i, 1, 207) * 500, ph = (t + hash(i, 2, 207) * per) / per, n = Math.floor(ph), k = ph - n
        const cx = hash(i, n, 208) * w, cy = water + Math.floor(hash(i, n, 209) * (h - water)), r = k * 2.5 * u
        c.mix(Math.round(cx - r), cy, RAIN, 0.5 * (1 - k)); c.mix(Math.round(cx + r), cy, RAIN, 0.5 * (1 - k))
      }
    }
    // the bank, carpeted in fallen petals
    for (let y = water - 1; y < h; y++) {
      for (let x = 0; x < bankW - (y - water + 1); x++) c.set(x, y, hash(x, y, 173) < 0.3 ? DEEP : look.bank)
    }
    // the canopy leans downwind; a passing gust front bends it further
    const lean = (gust * 0.4 + storm * 1.4) * u
    const bend = (x: number, y: number) => (lean + kick(x) * 2 * u) * (1 - (y / h) * 0.7)
    for (let d = 0; d < trunkW; d++) limb(c, tx + d, water, crownX + d * 0.5, crownY, -h * 0.04)
    for (const cl of clumps) limb(c, crownX, crownY, cl.x + bend(cl.x, cl.y), cl.y, Math.min(h * 0.25, Math.abs(cl.x - crownX) * 0.15))
    // lanterns: flickering, burning brighter while Claude works and flaring when a turn finishes
    const glow = 0.75 + energy * 0.35 + f * 0.6
    for (let i = 0; i < lanterns.length; i++) {
      const x0 = lanterns[i], fl = (0.82 + 0.18 * noise(t / 260, i * 3, 203)) * glow
      for (let y = 0; y < h; y++) {
        for (let x = Math.max(0, Math.round(x0 - h * 0.5)); x < Math.min(w, x0 + h * 0.5); x++) {
          const k = 1 - Math.hypot(x - x0, (y - lanternTop) * 0.8) / (h * 0.5)
          if (k > 0) c.mix(x, y, WARM, k * k * 0.4 * fl)
        }
      }
      for (let y = lanternTop + lanternH; y < water; y++) c.set(x0, y, look.bark)
      // its reflection, wavering on the pond
      for (let y = water; y < h; y++) if (Math.sin(y * 2.3 + ripple * 3 + i) > -0.2) c.mix(x0 + Math.round(Math.sin(y + ripple * 2 + i) * 0.6), y, look.reflect, 0.55 * fl * (1 - (y - water) / Math.max(1, h - water) * 0.5))
    }
    // blossom, rustling: more as the wind picks up, brighter in the finishing gust
    for (let y = 0; y < h; y++) {
      const sway = Math.sin(t / 1500 + y * 0.3) * (0.6 + gust * 1.8) + Math.sin(t / 240 + y * 0.9) * storm * 0.8
      for (let x = 0; x < w; x++) {
        const sx = Math.round(x - bend(x, y))
        const depth = sx >= 0 && sx < w ? canopy[y * w + sx] : 0
        if (depth <= 0) continue
        const n = noise((x - sway) * 0.45, y * 0.45, 175)
        if (depth + (n - 0.5) * 0.6 < 0.2 + storm * 0.06) continue
        const v = noise(x * 0.9, y * 0.9, 177) * 0.6 + (1 - y / h) * 0.3 + f * 0.35
        let col: Rgb = v < 0.4 ? DEEP : v < 0.62 ? MID : v < 0.82 ? LIGHT : WHITE
        if (look.tint) col = lerp(col, look.tint[0], look.tint[1])
        if (lit[y * w + x] > 0) col = lerp(col, lerp(MID, WARM, 0.5), Math.min(1, lit[y * w + x] * glow * 0.9))
        c.set(x, y, col)
      }
    }
    for (let i = 0; i < lanterns.length; i++) {
      for (let y = lanternTop; y < lanternTop + lanternH; y++) for (let x = 0; x < lanternW; x++) c.set(lanterns[i] + x - (lanternW >> 1), y, lerp(WARM, LANTERN, clamp01(glow - 0.6)))
    }
    // falling petals, turning over as they fall; in the gale they streak, and each gust front
    // carries them up and along as it passes
    const inAir = (IDLE + (WORK - IDLE) * gust + (STORM - WORK) * storm) / STORM
    for (let i = 0; i < petals.length; i++) {
      const p = petals[i]
      if (p.active > inAir) continue
      let y = (((p.y + fall * (h / 7) * p.speed) % (h + 4)) + h + 4) % (h + 4) - 2
      let x = (((p.x + drift * h * 0.6 * p.speed + Math.sin(t / 600 * p.speed + p.phase) * 1.2) % (w + 8)) + w + 8) % (w + 8) - 4
      y += Math.sin(t / 380 * p.speed + p.phase) * storm * 1.2 * u
      const kk = kick(x)
      x += kk * 3 * u; y -= kk * 1.5 * u
      const col = Math.sin(t / 220 * p.speed + i * 1.7) > 0.3 ? WHITE : MID
      const X = Math.round(x), Y = Math.round(y)
      c.mix(X, Y, col, 0.95)
      const trail = Math.round((storm * 1.6 * p.speed + kk * 2.5) * u)
      for (let j = 1; j <= trail; j++) c.mix(X - j, Y, col, 0.55 * (1 - j / (trail + 1)))
    }
    // spring rain, slanting with the wind and heavier while Claude works
    if (look.rain) {
      const drops = Math.round((w * h) / 36 * (0.5 + gust * 1.1 + storm * 0.6))
      const slant = 0.25 + gust * 0.4 + storm * 0.5, len = Math.max(2, Math.round(2 * u))
      for (let i = 0; i < drops; i++) {
        const span = h + len, y = ((hash(i, 2, 205) * span + (t / 1000) * h * (2.2 + hash(i, 1, 205) * 1.2)) % span) - len
        const x = hash(i, 3, 205) * (w + h * slant) - h * slant + y * slant
        for (let j = 0; j < len; j++) c.mix(Math.round(x - j * slant), Math.round(y - j), RAIN, 0.48 * (1 - j / len))
      }
    }
    // an idle breeze lifts a small puff of petals off one clump
    if (breeze > 0) {
      const cl = clumps[bi % clumps.length]
      for (let j = 0; j < 4 + Math.round(cl.r); j++) {
        const sx = cl.x + (hash(j, 1, 193) - 0.5) * cl.r * 1.6, sy = cl.y + (hash(j, 2, 193) - 0.5) * cl.r
        const x = sx + bk * w * (0.12 + hash(j, 3, 193) * 0.2), y = sy + bk * h * (0.15 + hash(j, 4, 193) * 0.35) + Math.sin(bk * 7 + j) * u
        c.mix(Math.round(x), Math.round(y), hash(j, 5, 193) < 0.5 ? WHITE : LIGHT, 0.9 * breeze + 0.1)
      }
    }
    // each gust front shakes a puff of petals loose from the clumps as it passes
    if (gust > 0.2) {
      for (let ci = 0; ci < clumps.length; ci++) {
        const cl = clumps[ci]
        const passed = (((((t % P) / P - (cl.x + w * 0.3) / (w * 1.6)) % 1) + 1) % 1) * P
        if (passed > 1500) continue
        const k = passed / 1500
        for (let j = 0; j < 2 + Math.round(cl.r * 0.4); j++) {
          const x = cl.x + (hash(j, ci, 195) - 0.5) * cl.r + k * w * (0.15 + hash(j, ci, 196) * 0.25)
          const y = cl.y + (hash(j, ci, 197) - 0.3) * cl.r + k * h * (0.1 + hash(j, ci, 198) * 0.4) + Math.sin(k * 8 + j) * u
          c.mix(Math.round(x), Math.round(y), hash(j, ci, 199) < 0.5 ? WHITE : LIGHT, (1 - k) * gust)
        }
      }
    }
    // a finished turn: a gust tears a cloud of petals off the tree and across the sky
    if (flash !== null && flash < FLASH_MS) {
      const k = flash / FLASH_MS
      const burst = Math.max(6, Math.round((w * h) / 20))
      for (let j = 0; j < burst; j++) {
        if (hash(j, 6, 179) > f * 1.3) continue // the cloud thins out as it goes
        const cl = clumps[j % clumps.length]
        const sx = cl.x + (hash(j, 1, 179) - 0.5) * cl.r * 2, sy = cl.y + (hash(j, 2, 179) - 0.5) * cl.r * 2
        const x = sx + k * (w * 0.4 + hash(j, 3, 179) * w * 0.6)
        const y = sy + k * h * (0.1 + hash(j, 4, 179) * 0.4) + Math.sin(k * 9 + j) * 1.5
        c.set(Math.round(x), Math.round(y), hash(j, 5, 179) < 0.5 ? WHITE : LIGHT)
      }
    }
    return c.pack()
  }
}

// ---------------------------------------------------------------------------------------------
// Sprites for the scenes below: rows of characters, each looked up in a palette ('.' and unknown
// characters are left clear).

function sprite(c: Canvas, rows: readonly string[], x0: number, y0: number, pal: Record<string, Rgb>, scale = 1) {
  for (let y = 0; y < rows.length; y++) {
    for (let x = 0; x < rows[y].length; x++) {
      const col = pal[rows[y][x]]
      if (col) for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) c.set(x0 + x * scale + sx, y0 + y * scale + sy, col)
    }
  }
}

/** Sprites are drawn at double size in tall bands (and fine pixels), so they don't shrink to specks. */
const spriteScale = (h: number) => (h >= 32 ? 2 : 1)

/** A "!" over a startled head, and the "Z" of a sleeper. */
const BANG: readonly string[] = ['Y', 'Y', '.', 'Y']
const ZED: readonly string[] = ['YYYY', '..Y.', '.Y..', 'YYYY']

/** Just enough of a 3×5 font for the scenes' captions. */
const GLYPHS: Record<string, readonly string[]> = {
  L: ['Y..', 'Y..', 'Y..', 'Y..', 'YYY'], V: ['Y.Y', 'Y.Y', 'Y.Y', 'Y.Y', '.Y.'],
  U: ['Y.Y', 'Y.Y', 'Y.Y', 'Y.Y', 'YYY'], P: ['YY.', 'Y.Y', 'YY.', 'Y..', 'Y..'], ' ': ['.', '.', '.', '.', '.'],
  // the ×N beside an achievement flag
  x: ['...', 'Y.Y', '.Y.', 'Y.Y', '...'], '+': ['...', '.Y.', 'YYY', '.Y.', '...'],
  1: ['.Y', 'YY', '.Y', '.Y', '.Y'], 2: ['YY.', '..Y', '.Y.', 'Y..', 'YYY'], 3: ['YY.', '..Y', '.Y.', '..Y', 'YY.'],
  4: ['Y.Y', 'Y.Y', 'YYY', '..Y', '..Y'], 5: ['YYY', 'Y..', 'YY.', '..Y', 'YY.'], 6: ['.YY', 'Y..', 'YYY', 'Y.Y', 'YYY'],
  7: ['YYY', '..Y', '.Y.', '.Y.', '.Y.'], 8: ['YYY', 'Y.Y', 'YYY', 'Y.Y', 'YYY'], 9: ['YYY', 'Y.Y', 'YYY', '..Y', 'YY.'],
}

function caption(c: Canvas, text: string, x0: number, y0: number, col: Rgb, scale: number) {
  let x = x0
  for (const ch of text) {
    const g = GLYPHS[ch] ?? GLYPHS[' ']
    sprite(c, g, x, y0, { Y: col }, scale)
    x += (g[0].length + 1) * scale
  }
}

// ---------------------------------------------------------------------------------------------
// The turn as a scene sees it. pixelband passes only `energy` (0 idle .. 1 working, eased) and a
// short `flash` when a turn finishes, so these scenes work out the rest for themselves: when the
// turn began and how long it has run, whether it finished or was stopped, and how long it's been quiet.

/** How long a scene's own finish plays: longer than pixelband's flash, so the scene keeps the time itself. */
const CELEBRATE_MS = 3200
/** How long a turn that stopped without finishing (an error, or Esc) takes to settle. */
const SETTLE_MS = 1800
/** The departure at the start of a turn. */
const START_MS = 1600
/** Quiet this long and the scene falls asleep. */
const SLEEP_MS = 60000

type TurnPhase = 'idle' | 'start' | 'work' | 'done' | 'stopped'
interface Turn {
  phase: TurnPhase
  /** ms into the phase; 'start' and 'work' both count from the start of the turn. */
  at: number
  /** While working: 1 for the first 12 s, 2 until 30 s, 3 after that. */
  stage: number
  /** When done: 0 for a short turn (under 8 s), 1 a normal one, 2 a long one (30 s or more). */
  size: number
}

function turnTracker() {
  let last = 0, workStart = -1, doneStart = -1, doneLen = 0, stopStart = -1
  return (t: number, energy: number, flash: number | null): Turn => {
    const rising = energy > 0.01 && (energy > last + 1e-6 || energy > 0.97)
    last = energy
    if (flash !== null) {
      // a finish we haven't seen yet (a later turn's, or a demo's)
      if (doneStart < 0 || doneStart < t - flash - FRAME_GAP) { doneStart = t - flash; doneLen = workStart >= 0 ? doneStart - workStart : 0; workStart = -1 }
    } else if (rising) {
      if (workStart < 0) { workStart = t; doneStart = -1; stopStart = -1 }
    } else if (workStart >= 0) {
      workStart = -1; stopStart = t // it ended without a finish
    }
    if (doneStart >= 0 && t - doneStart < CELEBRATE_MS) return { phase: 'done', at: t - doneStart, stage: 0, size: doneLen < 8000 ? 0 : doneLen < 30000 ? 1 : 2 }
    if (workStart >= 0) {
      const at = t - workStart
      return { phase: at < START_MS ? 'start' : 'work', at, stage: at < 12000 ? 1 : at < 30000 ? 2 : 3, size: 0 }
    }
    if (stopStart >= 0 && t - stopStart < SETTLE_MS) return { phase: 'stopped', at: t - stopStart, stage: 0, size: 0 }
    const quietSince = Math.max(0, doneStart >= 0 ? doneStart + CELEBRATE_MS : 0, stopStart >= 0 ? stopStart + SETTLE_MS : 0)
    return { phase: 'idle', at: t - quietSince, stage: 0, size: 0 }
  }
}
/** Slack when matching a flash to the finish already seen: one frame and change. */
const FRAME_GAP = 100

/** A quiet scene's little happenings: one every 9 s, taking turns, until it falls asleep. */
function idleEvent(at: number): { kind: number; p: number } | null {
  if (at >= SLEEP_MS) return null
  const cycle = Math.floor(at / 9000), local = at - cycle * 9000
  return local >= 3000 && local < 6500 ? { kind: cycle % 4, p: (local - 3000) / 3500 } : null
}

// ---------------------------------------------------------------------------------------------
// quest: pixelband クエスト's hero on a night journey. Camped by a fire when idle; sets off at a prompt
// and runs through his chapter's land slaying its foes; a treasure at the finish. The game's view
// (`SceneInput.game`) picks the land and its foes (chapter 1 始まりの街と草原, 2 ささやきの森, 3 雪原の峠, 4 砂漠の遺跡;
// 5 and 6 by the region the route took, lands.ts: 海辺の洞窟 / 珊瑚の入り江, 火山 / 灰の荒野),
// brings the chapter boss in the last fifth before its gate (a shadow behind the camp while idle, a fight with an
// HP bar = the EXP left while Claude works), plays its fall and the LV UP when a saved turn brings them, the
// mid-boss of a turn past 2 minutes, the knock-down of a turn that ends in an error, and the prologue on a fresh
// game. Every sprite comes from the kit (sprites.ts); text never shows in the band.

/** Without the game (it is off): chapter 1 at its start. */
const NO_GAME: GameView = { level: 1, expFrac: 0, chapter: 1, bossHp: 1, events: [], prologueAt: null }
/** The boss shows once its HP (a share of the chapter's EXP) is this low; its bar is the rest of that fifth. */
const BOSS_FROM = 0.2
/** The chapters drawn so far: 1–4 here, 5–6 from lands.ts (v0.7.1). Later chapters keep chapter 6's land until drawn. */
const DRAWN = 6
/** A chapter's first region in lands.ts (both of a chapter's regions share its foes and boss). */
const landOf = (chapter: number) => Object.values(REGION_LANDS).find((l) => l.chapter === chapter) as LandDef
/** The chapters whose boss is drawn (chapter 2's 大コウモリ is not drawn yet), and the colour each one's eye or crown
 *  catches the light with in its shadow, and its sparks when it falls. */
const BOSSES: Readonly<Record<number, SpriteId>> = { 1: 'kingSlime', 3: 'iceGiant', 4: 'sandGolem', 5: landOf(5).boss!, 6: landOf(6).boss! }
const BOSS_LIGHT: Readonly<Record<string, { mark: Rgb; spark: Rgb }>> = {
  kingSlime: { mark: PALETTE.gold, spark: PALETTE.slimeLight },
  iceGiant: { mark: PALETTE.white, spark: PALETTE.crystal },
  sandGolem: { mark: PALETTE.gemBlue, spark: PALETTE.sandstone },
  kraken: { mark: PALETTE.white, spark: PALETTE.jelly },
  flameDragon: { mark: PALETTE.goldLight, spark: PALETTE.flame },
}
/** Each chapter's road foes (WORLD-MAP §2; chapter 1's 角ウサギ and 2's きのこ兵 are not drawn yet). Those that live in
 *  the air (bats, jellyfish, fireballs) fly. */
export const CHAPTER_FOES: readonly (readonly SpriteId[])[] = [['slime'], ['bat'], ['iceSlime', 'snowWolf'], ['scorpion', 'sandMummy'], landOf(5).foes, landOf(6).foes]
export const foesOf = (chapter: number) => CHAPTER_FOES[Math.min(CHAPTER_FOES.length, Math.max(1, chapter)) - 1]
const flies = (id: SpriteId) => (SPRITES[id] as SpriteDef).lives === 'air'
/** The burst a foe leaves when it is slain. */
const FOE_SPARK: Readonly<Record<string, Rgb>> = {
  slime: PALETTE.slimeLight, bat: PALETTE.bat, iceSlime: PALETTE.crystal, snowWolf: PALETTE.wolfGrey, scorpion: PALETTE.goldLight, sandMummy: PALETTE.paper,
  crab: PALETTE.crab, jellyfish: PALETTE.jelly, fireball: PALETTE.flame, lavaLizard: PALETTE.ember,
}
/** The mid-boss (GAME-DESIGN §5.1): a road foe at twice the size with horns, from 2 minutes into a turn; its fall. */
const MID_AFTER = 120_000, MID_FALL_MS = 1800
/** The knock-down (GAME-DESIGN §5.2): he falls, help comes (the priest's light, or the campfire flares), he gets up. */
const DOWN_MS = 3000, DOWN_HELP = 1000, DOWN_RISE = 2400
const FALL_MS = 3000
/** On the gate turn the LV UP waits for the boss to fall. */
const FALL_LEAD = 1200
const LVUP_MS = 3000
/** The prologue: he stands in his home town, raises his sword, walks off and makes his first camp. */
const PROLOGUE_MS = 10000
const P_RAISE = 2000, P_WALK = 2700, P_STOP = 8000, P_LIT = 8600

const WHITE: Rgb = PALETTE.white
/** A drop: the chest opens and the item rises out of it. */
const DROP_MS = 3200
/** An achievement unlocked (ACHIEVEMENTS §8): a small flag planted ahead of the camp, waving, then gone. Its colour is
 *  the highest tier unlocked (bronze, silver, gold, platinum, violet; rose for specials only). Never a toast. */
const FLAG_MS = 5600, FLAG_PLANT = 350, FLAG_FADE = 600
const FLAG_COLORS: readonly Rgb[] = [[255, 120, 170], [205, 127, 50], [206, 212, 222], PALETTE.gemGold, [190, 240, 244], [176, 110, 255]]
const FLAG_A: readonly string[] = ['G.....', 'PYYYY.', 'PYYYYY', 'PYYYy.', 'P.....', 'P.....', 'P.....', 'P.....', 'P.....']
const FLAG_B: readonly string[] = ['G.....', 'PYYY..', 'PYYYYY', 'PYYYYy', 'P.....', 'P.....', 'P.....', 'P.....', 'P.....']
/** A companion who joined on this turn steps in once the boss has fallen, with sparkles for a while. */
const JOIN_IN = 1500, JOIN_GLOW = 2500
/** How often each companion's attack look plays while he fights, and for how long (offset by place in line). */
const ATTACK_EVERY = 2100, ATTACK_MS = 350

/** Companions drawn behind him (GAME-DESIGN §6.1): 3 from 120 px wide, 1 from 60, none below; none under 12 px bands. */
export function partyCount(w: number, h: number): number {
  return h < 12 ? 0 : w >= 120 ? 3 : w >= 60 ? 1 : 0
}

/** Each chapter's gear material (journey.ts: 銅 鉄 鋼 銀 蒼鉄 紅鋼 霧銀 黒鋼): the colour a gear sprite's `M` takes. */
const MATERIAL: readonly Rgb[] = [PALETTE.woodLight, PALETTE.iron, PALETTE.steel, PALETTE.snow, PALETTE.gemBlue, PALETTE.armorRed, PALETTE.crystal, PALETTE.batDark]
const gearId = (g: GearLook) => (g.rare ? `${g.shape}Rare` : g.shape) as SpriteId

/** A gear sprite in its chapter's material (a rare one is its `Rare` form, with the gem pixel); `k` fades it. */
function gearKit(c: Canvas, g: GearLook, x0: number, y0: number, scale: number, k = 1) {
  const id = gearId(g)
  if (!(id in SPRITES)) return
  const sp = compileSprite(id, 0), key = (SPRITES[id] as SpriteDef).pal.M
  const m = key ? PALETTE[key] : null, mat = MATERIAL[Math.min(MATERIAL.length, Math.max(1, g.chapter)) - 1]
  for (let y = 0; y < sp.h; y++) {
    for (let x = 0; x < sp.w; x++) {
      const col = sp.px[y * sp.w + x]
      if (!col) continue
      const out = col === m ? mat : col
      for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) c.mix(x0 + x * scale + sx, y0 + y * scale + sy, out, k)
    }
  }
}

/** A kit sprite at `scale`; with `tint` its colours are pulled toward it by `k`. */
function kit(c: Canvas, id: SpriteId, frame: number, x0: number, y0: number, scale: number, tint?: Rgb, k = 1) {
  const sp = compileSprite(id, frame)
  for (let y = 0; y < sp.h; y++) {
    for (let x = 0; x < sp.w; x++) {
      const col = sp.px[y * sp.w + x]
      if (!col) continue
      const out = tint ? lerp(col, tint, k) : col
      for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) c.set(x0 + x * scale + sx, y0 + y * scale + sy, out)
    }
  }
}
const kitH = (id: SpriteId) => compileSprite(id, 0).h
const kitW = (id: SpriteId) => compileSprite(id, 0).w

interface Land { grass: Rgb; grass2: Rgb; dirt: Rgb; pebble: Rgb; pine: Rgb; mount: Rgb; edge: Rgb; sky0: Rgb; sky1: Rgb }
const NIGHT_SKY = { sky0: PALETTE.sky0, sky1: PALETTE.sky1 }
/** Each chapter's land, fixed (GAME-DESIGN §14 #6): 1 meadow, 2 forest, 3 the snow pass (its night ground is
 *  PALETTE.snowNight, which the sprite lint holds its foes to), 4 the desert ruins (PALETTE.sandNight); chapters 5–6
 *  are their region's (`regionLand`). `pine` is the trees' colour, or the ruins' broken pillars, or the rocks. */
const LANDS: readonly Land[] = [
  { grass: PALETTE.grass, grass2: PALETTE.grassDark, dirt: PALETTE.dirt, pebble: [84, 68, 60], pine: [14, 26, 34], mount: [34, 30, 66], edge: [52, 46, 92], ...NIGHT_SKY },
  { grass: [30, 74, 44], grass2: [22, 56, 34], dirt: [38, 28, 26], pebble: [62, 50, 42], pine: [8, 30, 22], mount: [22, 34, 46], edge: [36, 52, 64], ...NIGHT_SKY },
  { grass: PALETTE.snowNight, grass2: [124, 136, 176], dirt: [70, 80, 116], pebble: [104, 116, 154], pine: [14, 30, 44], mount: [46, 56, 96], edge: [118, 130, 176], ...NIGHT_SKY },
  { grass: PALETTE.sandNight, grass2: [112, 90, 62], dirt: [86, 66, 46], pebble: [108, 84, 58], pine: [96, 74, 60], mount: [66, 50, 66], edge: [98, 76, 82], ...NIGHT_SKY },
]
const SNOWCAP: Rgb = [214, 222, 240]
const sameRgb = (a: Rgb, b: Rgb) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
/** Chapters 5–6's things: the cave roof's rock, falling ash, embers, the volcano's smoke, stars set in squares. */
const ASH: Rgb = [176, 166, 162], EMBER: Rgb = PALETTE.ember, SMOKE: Rgb = [92, 80, 84], SQUARE_STAR: Rgb = [255, 232, 186]

/** The region chapter `ch` (5 or 6; later ones are 6's) is drawn as: the route's, else the chapter's first in lands.ts. */
function regionAt(ch: number, regions?: readonly string[]): string {
  const c = Math.min(DRAWN, ch), id = regions?.[c - 1]
  return id && REGION_LANDS[id]?.chapter === c ? id : (Object.keys(REGION_LANDS).find((k) => REGION_LANDS[k].chapter === c) as string)
}
/** Chapter `ch`'s land (1-based): LANDS for 1–4, its region's colours (lands.ts) from 5 on. */
const landOfChapter = (ch: number, regions?: readonly string[]): Land => (ch <= LANDS.length ? LANDS[ch - 1] : REGION_LANDS[regionAt(ch, regions)].colors)

/** The land at `b` (0 meadow, 1 forest, 2 snow, 3 sand, 4 and 5 chapters 5–6), blended while he crosses from one to the next. */
function landAt(b: number, regions?: readonly string[]): Land {
  const i = Math.min(DRAWN - 2, Math.max(0, Math.floor(b))), k = clamp01(b - i), a = landOfChapter(i + 1, regions), z = landOfChapter(i + 2, regions)
  return {
    grass: lerp(a.grass, z.grass, k), grass2: lerp(a.grass2, z.grass2, k), dirt: lerp(a.dirt, z.dirt, k), pebble: lerp(a.pebble, z.pebble, k),
    pine: lerp(a.pine, z.pine, k), mount: lerp(a.mount, z.mount, k), edge: lerp(a.edge, z.edge, k), sky0: lerp(a.sky0, z.sky0, k), sky1: lerp(a.sky1, z.sky1, k),
  }
}

function quest(w: number, h: number): Renderer {
  const ground = Math.min(h - 1, Math.max(1, Math.round(h * 0.82)))
  const heroX = Math.round(w * 0.28), s = spriteScale(h)
  const GOLD: Rgb = PALETTE.gemGold, FIRELIGHT: Rgb = [255, 150, 60], WOOD: Rgb = PALETTE.hairBrown, WINDOW: Rgb = [255, 200, 110]
  const enemyGap = Math.max(24, w * 0.45) // world pixels between enemies
  const pineGap = Math.max(4, h * 0.45)
  const reach = heroX + 8 * s // where a foe in front of him gets the sword
  const turn = turnTracker()
  // run: 0 standing .. 1 at a sprint; dist: world pixels travelled; b: the land shown, easing toward the chapter's
  let run = 0, dist = 0, lastT = 0, fire = 1, campAt = 0, b = -1, wasIdle = true
  // the boss fight: where the boss stands (screen x at dist 0; null: no fight this turn); its bar eases to the HP
  let bossAt: number | null = null, bar = -1
  // where the prologue's home town stands
  let townAt: number | null = null
  // the night sky never moves: its rows (again only when the land's sky changes), its stars and the moon are worked out once
  let skyRows: Rgb[] = [], skyOf: Rgb[] = []
  const skyFor = (ld: Land) => {
    if (!skyOf.length || !sameRgb(skyOf[0], ld.sky0) || !sameRgb(skyOf[1], ld.sky1)) {
      skyRows = Array.from({ length: ground }, (_, y) => lerp(ld.sky0, ld.sky1, y / ground)); skyOf = [ld.sky0, ld.sky1]
    }
    return skyRows
  }
  const stars: number[] = []
  for (let y = 0; y < ground * 0.6; y++) for (let x = 0; x < w; x++) if (hash(x, y, 181) < 0.025) stars.push(x, y)
  const moonX = Math.round(w * 0.82), moonY = Math.round(h * 0.2), moonR = Math.max(1, h * 0.07), MOON: Rgb = [255, 240, 200]

  return ({ t, energy, flash, game }) => {
    const g = game ?? NO_GAME
    const c = new Canvas(w, h)
    const st = turn(t, energy, flash)
    const dt = Math.max(0, Math.min(200, t - lastT)); lastT = t
    const idle = st.phase === 'idle'

    // what the saved turns brought and is still playing: the boss's fall, then the LV UP; a mid-boss's fall; a knock-down
    let fallT = -1, fallCh = 0, lvT = -1, midT = -1, downT = -1, midFell: SpriteId = 'slime', downWho = 'fire'
    for (const ev of g.events) {
      const et = t - ev.at
      if (et < 0) continue
      if (ev.k === 'bossDefeated' && BOSSES[ev.chapter ?? 0] && et < FALL_MS) { fallT = et; fallCh = ev.chapter ?? 1 }
      else if (ev.k === 'midBoss' && et < MID_FALL_MS) { midT = et; midFell = (ev.who && ev.who in SPRITES ? ev.who : foesOf(ev.chapter ?? g.chapter)[0]) as SpriteId }
      else if (ev.k === 'down' && et < DOWN_MS) { downT = et; downWho = ev.who ?? 'fire' }
    }
    for (const ev of g.events) {
      if (ev.k !== 'levelUp') continue
      const lead = g.events.some((e) => e.k === 'bossDefeated' && e.at === ev.at && BOSSES[e.chapter ?? 0]) ? FALL_LEAD : 0
      if (t - ev.at - lead >= 0 && t - ev.at - lead < LVUP_MS) lvT = t - ev.at - lead
    }
    const pt = g.prologueAt !== null && idle ? t - g.prologueAt : -1
    const prologue = pt >= 0 && pt < PROLOGUE_MS
    if (prologue && townAt === null) townAt = dist

    // the boss: close once its HP is low; fought on every turn until the gate. Without it, a turn past 2 minutes brings
    // the mid-boss (a road foe at twice the size, horned), fought the same way; it falls when the long turn is saved.
    const bossId = BOSSES[g.chapter]
    const bossNear = bossId !== undefined && g.bossHp <= BOSS_FROM && h >= 12 && fallT < 0
    const midId = (g.midFoe && g.midFoe in SPRITES ? g.midFoe : foesOf(g.chapter)[0]) as SpriteId
    const midNear = !bossNear && h >= 12 && midT < 0 && st.phase === 'work' && st.at >= (g.midBossAfter ?? MID_AFTER)
    const falling = fallT >= 0 || midT >= 0
    if ((bossNear || midNear) && !idle && bossAt === null) bossAt = dist + w + 2 // it comes in from the right as he runs
    if ((idle && !falling) || (!bossNear && !midNear && !falling && st.phase !== 'done')) bossAt = null
    const engaged = bossAt !== null && bossAt - dist <= reach + 0.5
    const target = bossNear ? clamp01(g.bossHp / BOSS_FROM) : 0
    bar = bar < 0 ? target : bar + (target - bar) * 0.06

    const walking = prologue && pt >= P_WALK && pt < P_STOP
    if (prologue) run = walking ? 0.45 : 0
    else if (downT >= 0) run = 0 // knocked down: he stops where he fell
    else run += ((st.phase === 'work' && !engaged ? 1 : 0) - run) * 0.08
    dist += (dt / 1000) * run * h * 2.5
    if (bossAt !== null) dist = Math.min(dist, bossAt - reach)
    const landTarget = Math.min(DRAWN - 1, Math.max(0, (fallT >= 0 ? fallCh : g.chapter) - 1))
    b = b < 0 ? landTarget : b + (landTarget - b) * 0.03

    if (idle && !wasIdle) campAt = dist // he makes camp wherever he stopped
    if (prologue && pt < P_LIT) { campAt = dist; fire = 0 }
    wasIdle = idle
    const asleep = idle && st.at >= SLEEP_MS
    const ev = idle && !prologue ? idleEvent(st.at) : null
    // knocked down: the camp is where he fell; without the priest, the campfire flares up to help him
    if (downT >= 0 && downT < DOWN_HELP) campAt = dist
    const fireHelps = downT >= DOWN_HELP * 0.6 && downT < DOWN_RISE && downWho !== 'priest'
    const fireTarget = fireHelps ? 1.8 : idle ? (asleep ? 0.35 : ev?.kind === 0 && ev.p > 0.18 && ev.p < 0.6 ? 1.8 : 1) : 0
    fire += (fireTarget - fire) * (fireTarget > fire ? (fireHelps ? 0.15 : 0.05) : st.phase === 'start' ? 0.15 : 0.08)
    const ld = landAt(b, g.regions)
    const meadow = clamp01(1 - b), forest = clamp01(1 - Math.abs(b - 1)), snow = clamp01(1 - Math.abs(b - 2)), sand = clamp01(1 - Math.abs(b - 3))
    // chapters 5–6 by region: the sea cave (a rock roof) or the coral bay (the sea far off); the volcano or the ash field
    const ch5 = clamp01(1 - Math.abs(b - 4)), ch6 = clamp01(b - 4), r5 = regionAt(5, g.regions), r6 = regionAt(6, g.regions)
    const cave = r5 === 'seacave' ? ch5 : 0, bay = r5 === 'coralbay' ? ch5 : 0, volc = r6 === 'volcano' ? ch6 : 0, ash = r6 === 'ashfield' ? ch6 : 0
    const rocky = ch5 + ch6, open = 1 - cave * 0.85

    // night sky, stars, a small moon (the cave's roof hides most of them)
    const sky = skyFor(ld)
    for (let y = 0; y < ground; y++) for (let x = 0; x < w; x++) c.set(x, y, sky[y])
    for (let i = 0; i < stars.length; i += 2) c.mix(stars[i], stars[i + 1], WHITE, (0.3 + 0.3 * Math.sin(t / 500 + stars[i] * 2.7 + stars[i + 1])) * open)
    const moonK = 1 - cave
    for (let y = Math.max(0, Math.floor(moonY - moonR * 3)); moonK > 0 && y < Math.min(ground, moonY + moonR * 3 + 1); y++) {
      for (let x = Math.max(0, Math.floor(moonX - moonR * 3)); x < Math.min(w, moonX + moonR * 3 + 1); x++) {
        const d = Math.hypot(x - moonX, y - moonY)
        if (d <= moonR) { if (moonK >= 1) c.set(x, y, MOON); else c.mix(x, y, MOON, moonK) }
        else if (d < moonR * 3) c.mix(x, y, MOON, (1 - d / (moonR * 3)) ** 2 * 0.3 * moonK)
      }
    }
    // from chapter 5: two little squares of stars, like lit windows, twinkling together (STORY §1; easy to miss)
    const squares = clamp01(b - 3) * open
    if (squares > 0) {
      const k = (0.32 + 0.14 * Math.sin(t / 900)) * squares, gap = s + 1
      for (const [fx, fy] of [[0.38, 0.1], [0.64, 0.2]]) {
        const x0 = Math.round(w * fx), y0 = Math.round(ground * fy)
        for (let j = 0; j < 4; j++) c.mix(x0 + (j % 2) * gap, y0 + (j >> 1) * gap, SQUARE_STAR, k)
      }
    }
    // the sea cave: its roof of rock over the run, stalactites hanging toward the floor (slow, like the pines)
    if (cave > 0) {
      const rock = lerp(ld.mount, [0, 0, 0], 0.35), gap = Math.max(5, h * 0.4)
      for (let x = 0; x < w; x++) {
        const wx = x + dist * 0.3, k = Math.round(wx / gap), d = Math.abs(wx - k * gap - hash(k, 1, 261) * gap * 0.3)
        const spike = hash(k, 2, 261) < 0.7 ? h * (0.12 + hash(k, 3, 261) * 0.22) * Math.max(0, 1 - d / (gap * 0.22)) : 0
        const len = Math.round(h * (0.04 + noise(wx * 0.08, 1, 263) * 0.1) + spike)
        for (let y = 0; y < Math.min(ground, len); y++) c.mix(x, y, y === len - 1 ? ld.edge : rock, cave)
      }
    }
    // idle: a shooting star
    if (ev?.kind === 2 && ev.p < 0.35) {
      const k = ev.p / 0.35
      for (let i = 0; i < 6 * s; i++) {
        const kk = k - i * 0.025
        if (kk < 0) break
        c.mix(Math.round(w * 0.12 + w * 0.45 * kk), Math.round(h * 0.05 + h * 0.3 * kk), WHITE, (1 - i / (6 * s)) * (1 - k * 0.6) * open)
      }
    }
    // far hills drift by slowly, pines faster, the ground fastest. The coral bay's hills flatten into the sea; the
    // volcano rises among them, far off, drifting slowest of all
    const seaTop = Math.round(ground - h * 0.2)
    const span = w * 1.5, coneX = (((w * 0.66 - dist * 0.03) % span) + span) % span - w * 0.25, coneH = h * 0.6, peak = Math.round(ground - coneH * volc)
    for (let x = 0; x < w; x++) {
      let top = Math.round(ground - h * (0.22 + noise((x + dist * 0.08) * 0.06, 0, 183) * 0.3) * (1 - sand * 0.3))
      if (bay > 0) top = Math.round(top + (seaTop - top) * bay)
      if (volc > 0) top = Math.min(top, Math.round(ground - (coneH - Math.max(0, Math.abs(x - coneX) - s) / 1.4) * volc))
      for (let y = Math.max(0, top); y < ground; y++) c.set(x, y, y === top ? ld.edge : ld.mount)
    }
    if (bay > 0) { // the sea: moonlight on the waves, and the moon's path across them
      for (let y = seaTop + 1; y < ground; y++) {
        for (let x = 0; x < w; x++) if (hash(x + Math.floor(dist * 0.08), y, 271 + Math.floor(t / 400)) < 0.025) c.mix(x, y, MOON, 0.45 * bay)
        if (hash(y, Math.floor(t / 250), 273) < 0.7) for (let d = 0; d < s; d++) c.mix(moonX + d + Math.round(Math.sin(t / 300 + y) * s), y, MOON, 0.55 * bay)
      }
    }
    if (volc > 0) { // the crater's glow, a thin line of lava down its side, and smoke rising slowly
      const cx = Math.round(coneX), r = 4 * s
      for (let y = peak - r; y <= peak + r; y++) for (let x = cx - r; x <= cx + r; x++) { const d = Math.hypot(x - cx, y - peak); if (d < r) c.mix(x, y, EMBER, (1 - d / r) ** 2 * 0.6 * volc) }
      for (let y = peak; y < peak + coneH * 0.45 * volc; y++) c.mix(cx + Math.round(Math.sin((y - peak) * 0.4) * 0.6) + Math.round((y - peak) * 0.35), y, PALETTE.flame, 0.55 * volc)
      for (let i = 0; i < 6; i++) {
        const p = ((t / 5000 + i / 6) % 1), x0 = Math.round(cx + Math.sin(p * 4 + i) * 2 * s + p * 6 * s), y0 = Math.round(peak - 1 - p * h * 0.4), rr = s + Math.round(p * s)
        for (let y = y0 - rr; y <= y0 + rr; y++) for (let x = x0 - rr; x <= x0 + rr; x++) if (Math.hypot(x - x0, y - y0) <= rr) c.mix(x, y, SMOKE, (1 - p) * 0.5 * volc)
      }
    }
    // chapter 1: the lights of his home town, far behind the camp (STORY §0.5, stage 0)
    if (meadow > 0 && !prologue) {
      const shade = lerp(ld.mount, [0, 0, 0], 0.35)
      for (let i = 0; i < 5; i++) {
        const x0 = Math.round(w * 0.04) + i * 3 * s, tall = Math.round((1.5 + hash(i, 1, 241) * 2) * s)
        for (let y = ground - tall; y < ground; y++) for (let x = x0; x < x0 + 2 * s; x++) c.mix(x, y, shade, meadow)
        if (Math.sin(t / 700 + i * 1.7) > -0.6) for (let d = 0; d < s; d++) c.mix(x0 + (i % 2) * s + d, ground - tall + s, WINDOW, meadow * (0.8 + 0.2 * Math.sin(t / 300 + i)))
      }
    }
    // the boss waits behind the camp: a big shadow that hops now and then, its crown (or eyes) catching the light
    if (bossNear && bossId && idle) {
      const shade = lerp(ld.mount, [0, 0, 0], 0.45), bw = kitW(bossId), bh = kitH(bossId), mark = BOSS_LIGHT[bossId]?.mark ?? PALETTE.gold
      const p = t % 4000, hop = p < 500 ? Math.round(Math.sin((p / 500) * Math.PI) * 2 * s) : 0
      const sp = compileSprite(bossId, p < 120 || (p > 380 && p < 500) ? 1 : 0), x0 = Math.round(w * 0.58), y0 = ground - bh * s - hop
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const col = sp.px[y * bw + x]
        if (!col) continue
        for (let sy = 0; sy < s; sy++) for (let sx = 0; sx < s; sx++) {
          c.set(x0 + x * s + sx, y0 + y * s + sy, shade)
          if (col === mark) c.mix(x0 + x * s + sx, y0 + y * s + sy, mark, 0.45)
        }
      }
    }
    const pineShift = dist * 0.3
    for (let k = Math.floor(pineShift / pineGap) - 2; k <= Math.ceil((pineShift + w) / pineGap) + 1; k++) {
      if (hash(k, 1, 185) < 0.35 - forest * 0.25 + sand * 0.2 + rocky * 0.2) continue // the forest grows thick; the desert's ruins and the rocks thin out
      const px = Math.round(k * pineGap + hash(k, 2, 185) * pineGap * 0.6 - pineShift)
      const tall = Math.max(2, Math.round(h * (0.2 + hash(k, 3, 185) * 0.2) * (1 + forest * 0.35)))
      if (rocky > 0.5) { // chapters 5–6: rocks — round-topped stacks and boulders, some with a notch out of the top
        const rt = Math.max(2, Math.round(tall * (0.35 + hash(k, 4, 185) * 0.55))), wide = s + Math.floor(hash(k, 5, 185) * 3) * s
        const notch = hash(k, 6, 185) < 0.35 ? Math.round((hash(k, 7, 185) - 0.5) * wide) : null
        for (let r = 0; r < rt; r++) {
          const half = Math.min(wide, r + 1)
          for (let dx = -half; dx <= half; dx++) if (!(notch !== null && r < 2 && Math.abs(dx - notch) < 1)) c.set(px + dx, ground - rt + r, ld.pine)
        }
        continue
      }
      if (sand > 0.5) { // the ruins: broken pillars, a capital on the whole ones
        const pw = s + (k & 1), pt = ground - Math.round(tall * (0.6 + hash(k, 4, 185) * 0.5))
        for (let y = pt; y < ground; y++) for (let dx = 0; dx < pw; dx++) c.set(px + dx, y, ld.pine)
        if (hash(k, 5, 185) < 0.5) for (let dx = -1; dx <= pw; dx++) c.set(px + dx, pt, ld.pine)
        continue
      }
      const cap = snow > 0.05 ? lerp(ld.pine, SNOWCAP, snow) : ld.pine // the snow pass: snow on the tips
      for (let r = 0; r < tall; r++) {
        const half = Math.floor(r / 2), snowy = r < 2 || r % 3 === 1
        for (let dx = -half; dx <= half; dx++) c.set(px + dx, ground - tall + r, snowy && (r < 2 || dx === -half || dx === half) ? cap : ld.pine)
      }
    }
    for (let x = 0; x < w; x++) {
      const wx = Math.floor(x + dist)
      if (hash(wx, 1, 191) < 0.15) c.set(x, ground - 1, ld.grass2)
      for (let y = ground; y < h; y++) {
        c.set(x, y, y === ground ? (hash(wx, 0, 187) < 0.3 ? ld.grass2 : ld.grass) : hash(wx, y, 189) < 0.08 ? ld.pebble : ld.dirt)
      }
    }
    // chapters 5–6: the region's props along the road (lands.ts: about `per100` every 100 px), the land he is mostly in;
    // a lava vent glows and puffs
    const propCh = Math.round(b) + 1
    if (propCh > LANDS.length) {
      const propShift = dist * 0.6
      REGION_LANDS[regionAt(propCh, g.regions)].props.forEach((p, j) => {
        const gap = (100 / p.per100) * s, pw = kitW(p.id) * s, ph = kitH(p.id) * s, frames = (SPRITES[p.id] as SpriteDef).frames.length
        for (let k = Math.floor((propShift - pw) / gap) - 1; k <= Math.ceil((propShift + w) / gap); k++) {
          const x0 = Math.round(k * gap + hash(k, j, 197) * gap * 0.6 - propShift)
          if (x0 <= -pw || x0 >= w) continue
          if (p.id === 'lavaVent') {
            const gx = x0 + pw / 2, gy = ground - ph, r = 3 * s
            for (let y = gy - r; y <= gy + r; y++) for (let x = Math.floor(gx - r); x <= gx + r; x++) { const d = Math.hypot(x - gx, y - gy); if (d < r) c.mix(x, y, EMBER, (1 - d / r) ** 2 * 0.45) }
          }
          kit(c, p.id, frames > 1 ? Math.floor(t / 600 + k) % frames : 0, x0, ground - ph, s)
        }
      })
    }
    // the volcano: embers rising off the ground; the ash field: grey ash falling slowly
    for (let i = 0, n = Math.round(((w * h) / 260) * volc); i < n; i++) {
      const v = 1 + hash(i, 3, 281), p = ((t * 0.00018 * v + hash(i, 2, 281)) % 1)
      const x = (((hash(i, 1, 281) * w - dist * 0.6 + Math.sin(t / 700 + i) * 2) % w) + w) % w
      c.mix(Math.round(x), Math.round(ground - 1 - p * ground * 0.8), i % 3 ? EMBER : PALETTE.goldLight, (1 - p) * 0.85 * volc)
    }
    for (let i = 0, n = Math.round(((w * h) / 140) * ash); i < n; i++) {
      const v = 1 + hash(i, 3, 283)
      const x = (((hash(i, 1, 283) * w - dist * 0.6 - t * 0.002 * v) % w) + w) % w
      const y = (hash(i, 2, 283) * h + t * 0.00025 * v * h) % h
      c.mix(Math.round(x), Math.round(y), ASH, (0.5 + 0.35 * hash(i, 4, 283)) * ash)
    }
    // the forest's fireflies
    for (let i = 0, n = Math.round((w * h) / 220 * forest); i < n; i++) {
      const x = ((hash(i, 1, 221) * (w + 20) - dist * 0.5) % (w + 20) + w + 20) % (w + 20) - 10 + Math.sin(t / 1500 + i) * 3
      const y = ground - 2 - hash(i, 2, 221) * h * 0.5 + Math.sin(t / 900 + i) * 1.5
      if (Math.sin(t / 400 + i * 2.1) > 0.2) c.mix(Math.round(x), Math.round(y), [220, 255, 120], 0.8)
    }
    // the snow pass: flakes falling slowly, drifting against his way
    for (let i = 0, n = Math.round(((w * h) / 160) * snow); i < n; i++) {
      const v = 1 + hash(i, 3, 251)
      const x = (((hash(i, 1, 251) * w - dist * 0.6 - t * 0.004 * v) % w) + w) % w
      const y = (hash(i, 2, 251) * h + t * 0.0004 * v * h) % h
      c.mix(Math.round(x), Math.round(y), WHITE, (0.5 + 0.3 * hash(i, 4, 251)) * snow)
    }
    // the prologue's home town: a house either side and the windmill, left behind as he walks off
    if (townAt !== null) {
      const tx = Math.round(townAt - dist)
      if (tx > -heroX - 30 * s && tx < w) {
        const town: [SpriteId, number, number][] = [['house', heroX - 23 * s, 0], ['windmill', heroX - 13 * s, Math.floor(t / 450) % 2], ['house', heroX + 9 * s, 0]]
        for (const [id, x, f] of town) {
          const x0 = tx + x, y0 = ground - kitH(id) * s
          if (id === 'house') { // the window's glow
            const gx = x0 + 2 * s, gy = y0 + 4 * s, r = 5 * s
            for (let y = gy - r; y <= gy + r; y++) for (let x = gx - r; x <= gx + r; x++) { const d = Math.hypot(x - gx, y - gy); if (d < r) c.mix(x, y, WINDOW, (1 - d / r) ** 2 * 0.3) }
          }
          kit(c, id, f, x0, y0, s)
        }
      }
    }
    // the campfire: lit while he rests, stamped out when he sets off, its logs left behind as he runs
    const fx = Math.round(heroX + 7 * s + campAt - dist)
    if (fx > -8 * s && fx < w + 8 * s && (!prologue || pt >= P_LIT)) {
      const glow = Math.min(1, fire)
      if (fire > 0.02) {
        const rad = Math.max(2, h * 0.5) * Math.min(1.3, fire)
        for (let y = Math.max(0, Math.floor(ground - rad)); y < h; y++) {
          for (let x = Math.floor(fx - rad); x <= fx + rad; x++) {
            const d = Math.hypot(x - fx, (y - ground) * 1.3)
            if (d < rad) c.mix(x, y, FIRELIGHT, (1 - d / rad) ** 2 * 0.35 * glow)
          }
        }
      }
      for (let dx = -s; dx <= s; dx++) for (let dy = 1; dy <= s; dy++) c.set(fx + dx, ground - dy, dx === 0 ? [90, 54, 30] : WOOD)
      if (fire > 0.05) {
        for (let dx = -s; dx <= s; dx++) {
          const tall = Math.round(fire * Math.max(1, h * 0.12) * (dx === 0 ? 1.3 : 0.8) * (0.6 + hash(dx, Math.floor(t / 110), 193) * 0.6))
          for (let k = 0; k < tall; k++) c.set(fx + dx, ground - 1 - s - k, k === tall - 1 ? [255, 240, 170] : k === 0 ? [255, 120, 30] : [255, 190, 60])
        }
        for (let i = 0, n = fire > 1.2 ? 9 : 3; i < n; i++) {
          const p = ((t + i * (1200 / n)) % 1200) / 1200
          c.mix(fx + Math.round(Math.sin(p * 6 + i) * (fire > 1.2 ? 3 : 1.5) * s), ground - 2 - Math.round(p * h * 0.35 * Math.min(1.5, fire)), [255, 170, 80], (1 - p) * glow)
        }
      }
      if (st.phase === 'start' && st.at > 300) {
        for (let i = 0; i < 4; i++) {
          const p = ((st.at - 300) / 1300 + i * 0.25) % 1
          c.mix(fx + Math.round(Math.sin(p * 5 + i) * 1.5 * s), ground - 2 * s - Math.round(p * h * 0.45), [150, 150, 164], (1 - p) * 0.6)
        }
      }
    }
    // idle: a log tossed onto the fire
    if (ev?.kind === 0 && ev.p < 0.2) {
      const k = ev.p / 0.2
      const x = Math.round(heroX + 4 * s + (fx - heroX - 4 * s) * k), y = Math.round(ground - 4 * s + 2 * s * k - Math.sin(k * Math.PI) * h * 0.2)
      for (let d = 0; d < 2 * s; d++) c.set(x + d, y, WOOD)
    }
    // the road's foes, the chapter's (CHAPTER_FOES; none while a boss or mid-boss bars the way).
    // Each one in reach gets a sword stroke and bursts into sparkles.
    let swing = false
    const road = foesOf(Math.round(b) + 1)
    for (let k = Math.max(1, Math.floor((dist - heroX) / enemyGap) - 1); bossAt === null && k <= Math.ceil((dist + w) / enemyGap) + 1; k++) {
      const sx = Math.round(k * enemyGap + hash(k, 1, 195) * enemyGap * 0.5 - dist + heroX)
      const ahead = sx - (heroX + 5 * s)
      const id = road[road.length > 1 && hash(k, 4, 195) < 0.5 ? 1 : 0], air = flies(id)
      const cy = air ? ground - 3 * s - Math.ceil(kitH(id) / 2) * s : ground - 2 * s
      if (ahead > 0) {
        if (air) kit(c, id, Math.floor(t / 150 + k) % 2, sx, ground - 3 * s - kitH(id) * s - Math.round(Math.sin(t / 250 + k) * s), s)
        else kit(c, id, Math.floor(t / 300 + k) % 2, sx, ground - kitH(id) * s, s)
        if (ahead < 3 * s && run > 0.12) swing = true
      } else if (ahead > -10 * s && run > 0.15) {
        const p = -ahead / (10 * s)
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2
          c.mix(Math.round(sx + 2 * s + Math.cos(a) * p * 4 * s), Math.round(cy + Math.sin(a) * p * 3 * s), i % 2 ? FOE_SPARK[id] ?? WHITE : WHITE, 1 - p)
        }
      }
    }
    // idle: one of the land's foes comes up to the camp, has a look, and goes off again
    if (ev?.kind === 3) {
      const goal = heroX + 14 * s, p = ev.p
      const x = p < 0.35 ? w + 4 + (goal - w - 4) * (p / 0.35) : p < 0.65 ? goal : goal + (w + 4 - goal) * ((p - 0.65) / 0.3)
      const hop = p < 0.35 || p >= 0.65 ? Math.round(Math.abs(Math.sin(p * 40)) * 2 * s) : 0
      if (flies(road[0])) kit(c, road[0], Math.floor(t / 150) % 2, Math.round(x), ground - 3 * s - kitH(road[0]) * s - Math.round(Math.sin(t / 250) * s), s)
      else kit(c, road[0], 0, Math.round(x), ground - kitH(road[0]) * s - hop, s)
    }
    // the boss in the fight: it hops in place, flashing at each stroke; its HP bar (the EXP left) above it
    const strike = engaged && st.phase === 'work' && t % 700 < 175
    const bossX = bossAt !== null ? Math.round(bossAt - dist) : heroX + 14 * s
    const drawBar = (id: SpriteId, y0: number, frac: number) => {
      const bw = kitW(id) * s, by = Math.max(0, y0 - 2 * s)
      for (let y = by; y < by + s; y++) for (let x = bossX; x < bossX + bw; x++) {
        c.set(x, y, x - bossX < Math.round(bw * frac) ? (frac > 0.5 ? PALETTE.slime : frac > 0.25 ? PALETTE.gold : PALETTE.eyeRed) : PALETTE.ink)
      }
    }
    if (bossNear && bossId && bossAt !== null) {
      const y0 = ground - kitH(bossId) * s
      kit(c, bossId, Math.floor(t / 400) % 2, bossX, y0, s, WHITE, strike ? 0.35 : 0)
      if (strike) for (let i = 0; i < 4; i++) c.mix(bossX + Math.round(hash(i, Math.floor(t / 700), 243) * 2 * s), y0 + Math.round((4 + hash(i, 2, 243) * 5) * s), WHITE, 0.9)
      drawBar(bossId, y0, bar)
    }
    // the boss falls on the gate turn: a last flash, down it goes, sparkles, and it fades away
    if (fallT >= 0) {
      const id = BOSSES[fallCh], y0 = ground - kitH(id) * s
      if (fallT < 500) { kit(c, id, 0, bossX, y0, s, WHITE, 0.4 + 0.4 * Math.sin(fallT / 40)); drawBar(id, y0, 0) }
      else if (fallT < 2400 || Math.floor(fallT / 100) % 2 === 0) kit(c, id, 2, bossX + (fallT < 900 ? Math.round(Math.sin(fallT / 30) * s * 0.6) : 0), y0, s)
      const p = (fallT - 500) / 1200
      if (p > 0 && p < 1) {
        const cx = bossX + (kitW(id) * s) / 2, cy = ground - 4 * s
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2
          c.mix(Math.round(cx + Math.cos(a) * p * 9 * s), Math.round(cy + Math.sin(a) * p * 5 * s), i % 3 === 0 ? GOLD : i % 3 === 1 ? BOSS_LIGHT[id]?.spark ?? WHITE : WHITE, 1 - p)
        }
      }
    }
    // the mid-boss: twice the size with horns, hopping in place and flashing at each stroke; its fall on the saved turn:
    // a last flash, it blinks out, its horns fly off and sparkles burst
    const m = 2 * s, hornW = kitW('midBossHorns') * s
    // a flier floats 3 px·s up, less where a tall one (a fireball) would leave the band
    const midY = (id: SpriteId) => ground - kitH(id) * m - (flies(id) ? Math.min(3 * s, Math.max(0, ground - kitH(id) * m - s)) + Math.round(Math.sin(t / 250) * s) : 0)
    if (midNear && bossAt !== null) {
      const y0 = midY(midId) - (Math.floor(t / 350) % 2) * s
      kit(c, midId, Math.floor(t / 300) % 2, bossX, y0, m, WHITE, strike ? 0.35 : 0)
      kit(c, 'midBossHorns', 0, bossX + Math.round((kitW(midId) * m - hornW) / 2), y0 - s, s)
      if (strike) for (let i = 0; i < 4; i++) c.mix(bossX + Math.round(hash(i, Math.floor(t / 700), 247) * 2 * s), y0 + Math.round((2 + hash(i, 2, 247) * 4) * s), WHITE, 0.9)
    }
    if (midT >= 0) {
      const y0 = midY(midFell), hx = bossX + Math.round((kitW(midFell) * m - hornW) / 2)
      if (midT < 500) kit(c, midFell, 0, bossX, y0, m, WHITE, 0.4 + 0.4 * Math.sin(midT / 40))
      else if (midT < 1300 && Math.floor(midT / 100) % 2 === 0) kit(c, midFell, 0, bossX, y0, m, ld.mount, (midT - 500) / 800)
      if (midT < 1400) kit(c, 'midBossHorns', 0, hx + (midT > 500 ? Math.round(((midT - 500) / 900) * 3 * s) : 0), y0 - s - Math.round(clamp01((midT - 500) / 900) * h * 0.35), s)
      const p = (midT - 500) / 1200
      if (p > 0 && p < 1) {
        const cx = bossX + (kitW(midFell) * m) / 2, cy = y0 + (kitH(midFell) * m) / 2
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2
          c.mix(Math.round(cx + Math.cos(a) * p * 8 * s), Math.round(cy + Math.sin(a) * p * 5 * s), i % 2 ? FOE_SPARK[midFell] ?? GOLD : GOLD, 1 - p)
        }
      }
    }
    // the party: up to three companions behind him (the latest to join nearest), resting by the camp, running along,
    // and each with its one attack look while he fights; one who joined on this turn steps in after the boss falls
    const crew = prologue ? [] : (g.party ?? []).slice(0, partyCount(w, h))
    const fighting = st.phase === 'work' && (run > 0.12 || engaged)
    for (let i = 0; i < crew.length; i++) {
      const id = crew[i]
      if (!(id in SPRITES)) continue
      const joinAt = g.events.find((e) => e.k === 'join' && e.who === id)?.at
      const jt = joinAt === undefined ? -1 : t - joinAt
      if (jt >= 0 && jt < JOIN_IN) continue
      const helping = id === 'priest' && downWho === 'priest' && downT >= DOWN_HELP && downT < DOWN_RISE
      const x = heroX - (i + 1) * 7 * s, cyc = helping ? 100 : (t + i * 700) % ATTACK_EVERY, attack = helping || (fighting && cyc < ATTACK_MS)
      let sid = id as SpriteId, frame = 1, y0 = ground - 7 * s
      if (attack) { sid = `${id}Attack` as SpriteId; y0 = ground - kitH(sid) * s }
      else if (idle) { sid = `${id}Rest` as SpriteId; y0 = ground - kitH(sid) * s }
      else if (run > 0.12) { frame = (Math.floor(dist / Math.max(2, h * 0.18)) + i) % 2; y0 = ground - (7 + frame) * s }
      kit(c, sid, frame, x + (attack && id === 'warrior' ? s : 0), y0, s)
      if (attack) {
        const p = cyc / ATTACK_MS
        if (id === 'mage') { // a bolt of light from the wand toward the foe
          const bx = Math.round(x + 4 * s + p * (heroX + 12 * s - x - 4 * s)), by = y0 + s
          for (let d = 0; d < 3 * s; d++) c.mix(bx - d, by, d < s ? WHITE : PALETTE.robePurple, 1 - d / (3 * s))
        } else if (id === 'priest') { // the light above the raised hands
          const gx = x + 4 * s, r = 3 * s
          for (let yy = y0 - r; yy <= y0 + r; yy++) for (let xx = gx - r; xx <= gx + r; xx++) { const d = Math.hypot(xx - gx, yy - y0); if (d < r) c.mix(xx, yy, GOLD, (1 - d / r) * 0.6 * (1 - p)) }
        } else if (id === 'warrior') { // the lunge's thrust
          for (let k = 0; k < 2 * s; k++) c.mix(x + s + 5 * s + k, y0 + 2 * s, WHITE, 1 - p)
        }
      }
      if (jt >= JOIN_IN && jt < JOIN_IN + JOIN_GLOW) kit(c, 'sparkle', Math.floor(jt / 200) % 2, x + s, y0 - 4 * s, s)
    }
    // the hero, wearing his best sword and shield at the pose's hand (none under 12 px bands)
    const top = (id: SpriteId) => ground - kitH(id) * s
    const heroKit = (id: SpriteId, frame: number, x: number, y0: number) => {
      kit(c, id, frame, x, y0, s)
      const hand = (SPRITES[id] as SpriteDef).anchors?.[frame]?.hand
      if (!hand || h < 12 || !g.gear) return
      const { sword, shield } = g.gear
      if (shield) gearKit(c, shield, x + (hand[0] - 2) * s, y0 + hand[1] * s, s)
      if (sword) gearKit(c, sword, x + hand[0] * s, y0 + (hand[1] - kitH(gearId(sword)) + 1) * s, s)
    }
    const glint = (x: number, y: number, k: number) => { c.mix(x, y, WHITE, k); c.mix(x - 1, y, WHITE, k * 0.5); c.mix(x + 1, y, WHITE, k * 0.5); c.mix(x, y - 1, WHITE, k * 0.5); c.mix(x, y + 1, WHITE, k * 0.5) }
    const stroke = (x: number, y0: number) => {
      for (let k = 5 * s; k < 8 * s; k++) for (let d = 0; d < s; d++) c.set(x + k, y0 + 3 * s + d, WHITE)
      c.mix(x + 8 * s - 1, y0 + 3 * s - 1, WHITE, 0.7); c.mix(x + 8 * s - 1, y0 + 4 * s, WHITE, 0.7)
    }
    if (downT >= 0 && downT < DOWN_RISE) { // knocked down: a bead of sweat, then the help (the priest's light over him)
      kit(c, 'heroFall', 0, heroX - 2 * s, ground - kitH('heroFall') * s, s) // clear of the campfire's logs
      if (downT < DOWN_HELP) c.set(heroX + 7 * s, ground - 4 * s - Math.round((downT / DOWN_HELP) * 2 * s), [140, 200, 255])
      else if (downWho === 'priest') {
        const k = Math.sin((Math.PI * (downT - DOWN_HELP)) / (DOWN_RISE - DOWN_HELP)), gx = heroX + 2 * s, gy = ground - 2 * s, r = 5 * s
        for (let y = gy - r; y <= gy + r; y++) for (let x = gx - r; x <= gx + r; x++) { const d = Math.hypot(x - gx, y - gy); if (d < r) c.mix(x, y, GOLD, (1 - d / r) * 0.55 * k) }
        for (let j = 0; j < 3; j++) c.mix(gx - 2 * s + j * 2 * s, gy - 3 * s + Math.round((((downT / 6) + j * 7) % (4 * s))), WHITE, 0.8 * k)
      }
    } else if (downT >= DOWN_RISE) { // up again
      heroKit('heroStand', 0, heroX, top('heroStand'))
      glint(heroX + 2 * s, top('heroStand') - s, 1 - (downT - DOWN_RISE) / (DOWN_MS - DOWN_RISE))
    } else if (prologue && pt < P_WALK) {
      if (pt >= P_RAISE) { kit(c, 'heroRaise', 0, heroX, top('heroRaise'), s); glint(heroX + 4 * s, top('heroRaise'), Math.sin((Math.PI * (pt - P_RAISE)) / (P_WALK - P_RAISE))) }
      else heroKit('heroStand', 0, heroX, top('heroStand'))
    } else if (prologue && pt >= P_STOP && pt < P_LIT + 400) {
      heroKit('heroStand', 0, heroX, top('heroStand'))
    } else if (st.phase === 'done') {
      if (st.size === 0) heroKit('heroStand', 0, heroX, top('heroStand'))
      else { kit(c, 'heroRaise', 0, heroX, top('heroRaise'), s); glint(heroX + 4 * s, top('heroRaise'), 0.5 + 0.5 * Math.sin(t / 120)) }
    } else if (st.phase === 'stopped') {
      if (st.at < 1000) {
        kit(c, 'heroFall', 0, heroX - s, ground - kitH('heroFall') * s, s)
        c.set(heroX + 7 * s, ground - 4 * s - Math.round((st.at / 1000) * 2 * s), [140, 200, 255]) // a bead of sweat
      } else heroKit('heroStand', 0, heroX, top('heroStand'))
    } else if (st.phase === 'start') {
      if (st.at >= 400 && st.at < 1100) {
        kit(c, 'heroRaise', 0, heroX, top('heroRaise'), s)
        if (st.at > 600) glint(heroX + 4 * s, top('heroRaise'), Math.sin(Math.PI * (st.at - 600) / 500))
      } else heroKit('heroStand', 0, heroX, top('heroStand'))
    } else if (engaged && st.phase === 'work') {
      const x = heroX + (strike ? s : 0)
      heroKit('heroStand', 0, x, top('heroStand'))
      if (strike) stroke(x, top('heroStand'))
    } else if (run > 0.12) {
      const frame = Math.floor(dist / Math.max(2, h * 0.18)) % 2
      const y0 = ground - (7 + frame) * s
      heroKit('heroRun', frame, heroX, y0)
      if (swing) stroke(heroX, y0)
    } else if (st.phase === 'work') {
      heroKit('heroStand', 0, heroX, top('heroStand'))
    } else if (ev?.kind === 1 && ev.p > 0.1 && ev.p < 0.7) {
      kit(c, 'heroStretch', 0, heroX, top('heroStretch'), s)
    } else {
      heroKit('heroSit', 0, heroX, top('heroSit'))
      if (ev?.kind === 3 && ev.p > 0.3 && ev.p < 0.65) sprite(c, BANG, heroX + 2 * s, top('heroSit') - 5 * s, { Y: WHITE }, s)
      if (asleep) {
        const p = (st.at % 2400) / 2400
        sprite(c, ZED, heroX + 5 * s + Math.round(p * 3 * s), top('heroSit') - 4 * s - Math.round(p * h * 0.3), { Y: lerp([60, 60, 96], [230, 230, 255], 1 - p) }, s)
      }
    }
    // a drop: a chest opens at the finish (behind him while a boss bars the way), the item rises out of it with
    // sparkles (a rare one shows its gem); one already owned glints and fades away
    const drop = fallT < 0 ? g.events.find((e) => e.k === 'drop' && e.item && t - e.at >= 0 && t - e.at < DROP_MS) : undefined
    if (drop?.item) {
      const dt2 = t - drop.at, it = drop.item, open = dt2 > 300, beam = open ? 1 - dt2 / DROP_MS : 0
      const cx = bossAt !== null ? heroX - 6 * s : heroX + 12 * s, chestTop = ground - kitH('chest') * s
      for (let y = 0; y < chestTop; y++) for (let x = cx; x < cx + 4 * s; x++) c.mix(x, y, GOLD, beam * (0.15 + 0.35 * (y / ground)))
      kit(c, open ? 'chestOpen' : 'chest', 0, cx, chestTop, s)
      if (open) {
        const id = gearId(it), p = smooth(clamp01((dt2 - 300) / 800))
        const iy = chestTop - Math.round((kitH(id) + 1 + p * 2) * s), ix = cx + Math.round(((4 - kitW(id)) * s) / 2)
        const fade = it.dup ? clamp01(1 - (dt2 - 1700) / 500) : 1
        if (fade > 0) gearKit(c, it, ix, iy, s, fade)
        for (let j = 0; fade > 0 && dt2 < 2600 && j < (it.rare ? 3 : 2); j++) kit(c, 'sparkle', (Math.floor(dt2 / 180) + j) % 2, ix - 4 * s + j * 5 * s, iy - 2 * s + (j % 2) * 3 * s, s)
      }
    }
    // the finish: coins for a short turn, a treasure chest for a longer one (a falling boss is finish enough)
    else if (st.phase === 'done' && fallT < 0) {
      const k = st.at / CELEBRATE_MS
      if (st.size === 0) {
        for (let i = 0; i < 3; i++) {
          const kk = clamp01((st.at - i * 150) / 1100)
          if (kk <= 0 || k > 0.85) continue
          const y = ground - 3 * s - Math.round(Math.sin(Math.PI * Math.min(1, kk)) * h * 0.35)
          kit(c, 'coin', 0, Math.round(heroX + 8 * s + i * 4 * s * kk), y, s)
        }
      } else if (bossAt === null) {
        const cx = heroX + 12 * s, open = st.at > 300, beam = open ? 1 - k : 0
        for (let y = 0; y < ground - 3 * s; y++) for (let x = cx; x < cx + 4 * s; x++) c.mix(x, y, GOLD, beam * (0.25 + 0.5 * (y / ground)))
        kit(c, 'chest', open ? 1 : 0, cx, ground - kitH('chest') * s, s)
        for (let i = 0; open && i < (st.size === 2 ? 18 : 10); i++) {
          const p = (k * 2 + hash(i, 1, 197)) % 1
          c.mix(cx + Math.floor(hash(i, 2, 197) * 6 * s) - s, Math.round(ground - 3 * s - p * ground), i % 2 ? GOLD : WHITE, beam)
        }
      }
    }
    // an achievement flag: planted ahead of the camp, ×N beside it for several
    const flag = h >= 10 ? g.events.filter((e) => e.k === 'ach' && t - e.at >= 0 && t - e.at < FLAG_MS).pop() : undefined
    if (flag) {
      const ft = t - flag.at
      const col = FLAG_COLORS[Math.max(0, Math.min(5, flag.tier ?? 0))]
      const shade: Rgb = [col[0] * 0.7, col[1] * 0.7, col[2] * 0.7]
      const fx = Math.min(w - 14 * s, heroX + 24 * s) // clear of the party behind him, the fire, the coins and the chest
      const k = Math.min(1, ft / FLAG_PLANT) * Math.min(1, (FLAG_MS - ft) / FLAG_FADE)
      const top = ground - FLAG_A.length * s - Math.round((1 - Math.min(1, ft / FLAG_PLANT)) * 4 * s)
      const pal: Record<string, Rgb> = { P: WOOD, G: GOLD, Y: col, y: shade }
      const rows = Math.floor(ft / 320) % 2 ? FLAG_B : FLAG_A
      for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[y].length; x++) {
        const pc = pal[rows[y][x]]
        if (pc) for (let sy = 0; sy < s; sy++) for (let sx = 0; sx < s; sx++) c.mix(fx + x * s + sx, top + y * s + sy, pc, k)
      }
      if (ft < 900) for (let i = 0; i < 6; i++) { // planted: a few sparks
        const a = (i / 6) * Math.PI * 2, r = (ft / 900) * 6 * s
        c.mix(Math.round(fx + 3 * s + Math.cos(a) * r), Math.round(top + 2 * s + Math.sin(a) * r * 0.6), i % 2 ? GOLD : WHITE, 1 - ft / 900)
      }
      const n = Math.max(1, Math.floor(flag.n ?? 1))
      if (n > 1 && h >= 14) { // a dark shadow keeps silver and platinum readable on snow
        const label = `x${n > 9 ? '9+' : n}`
        caption(c, label, fx + 7 * s + 1, top + s + 1, PALETTE.ink, 1)
        caption(c, label, fx + 7 * s, top + s, col, 1)
      }
    }
    // LV UP, only when a saved turn brought one: a ring of gold light from him, stars bursting, the letters rising
    if (lvT >= 0) {
      if (lvT < 1200) {
        const r = (lvT / 1200) * w * 0.35
        for (let a = 0; a < 64; a++) c.mix(Math.round(heroX + 2 * s + Math.cos((a / 64) * Math.PI * 2) * r), Math.round(ground - 4 * s + Math.sin((a / 64) * Math.PI * 2) * r * 0.5), GOLD, 1 - lvT / 1200)
      }
      for (let j = 0; j < 3; j++) {
        const bt = lvT - (400 + j * 600)
        if (bt < 0 || bt > 900) continue
        const bx = w * (0.45 + j * 0.15), by = h * (0.12 + hash(j, 1, 229) * 0.2), r = (bt / 900) * h * 0.25
        for (let a = 0; a < 8; a++) c.mix(Math.round(bx + Math.cos((a / 8) * Math.PI * 2) * r), Math.round(by + Math.sin((a / 8) * Math.PI * 2) * r), j % 2 ? GOLD : [255, 160, 200], 1 - bt / 900)
      }
      if (h >= 14) caption(c, 'LV UP', heroX + 7 * s, Math.max(0, ground - 13 * s) + 2 * s - Math.round(Math.min(1, lvT / 600) * 2 * s), GOLD, s)
    }
    return c.pack()
  }
}

// ---------------------------------------------------------------------------------------------
// lofi: a desk on a rainy night. Idle, the cat sleeps and the screen dozes; at a prompt the screen
// boots and the cat sits up; long work brings the dawn; a tick on the screen at the finish.

const CAT_PAL: Record<string, Rgb> = { K: [214, 128, 60], k: [244, 172, 100], E: [120, 230, 120] }
const MUG_PAL: Record<string, Rgb> = { L: [236, 110, 96], D: [200, 80, 72], h: [180, 70, 64] }
const MUG: readonly string[] = ['LLh', 'DD.']
const CAT_LOAF: readonly string[] = ['....K.K', '.kKKKKK', 'KKKKKKK']
const CAT_SIT: readonly string[] = ['.K.K', '.KKE', '.kKK', 'KKK.', 'KKk.', 'KKKK']
const CAT_PAW: readonly string[] = ['.K.K.', '.KKE.', '.kKKK', 'KKK..', 'KKk..', 'KKKK.']
const CAT_STRETCH: readonly string[] = ['KK.....K.K', 'kKKKKKKKKE', 'K.K...KKKK']
const MARK_PAL: Record<string, Rgb> = { G: [110, 240, 130], R: [255, 90, 90] }
const CHECK: readonly string[] = ['....G', '...G.', 'G.G..', '.G...']
const CHECK_SMALL: readonly string[] = ['...G', 'G.G.', '.G..']
const CROSS: readonly string[] = ['R...R', '.R.R.', '..R..', '.R.R.', 'R...R']
const CROSS_SMALL: readonly string[] = ['R.R', '.R.', 'R.R']

function lofi(w: number, h: number): Renderer {
  const desk = Math.min(h - 1, Math.max(1, Math.round(h * 0.74)))
  const WALL_TOP: Rgb = [28, 22, 38], WALL_LOW: Rgb = [46, 34, 48], FRAME: Rgb = [74, 56, 62], NIGHT: Rgb = [14, 20, 44], TOWN: Rgb = [20, 24, 40]
  const DESK: Rgb = [104, 68, 50], DESK_EDGE: Rgb = [140, 96, 68], DESK_DARK: Rgb = [50, 34, 30]
  const SCREEN_OFF: Rgb = [14, 22, 40], SCREEN_ON: Rgb = [22, 28, 44], BEZEL: Rgb = [40, 40, 50]
  const LAMP: Rgb = [255, 200, 120], GLOW: Rgb = [120, 170, 255], SUN: Rgb = [255, 220, 166]
  const CODE: Rgb[] = [[120, 200, 255], [255, 170, 120], [180, 240, 150], [200, 196, 230]]
  const BULBS: Rgb[] = [[255, 196, 110], [255, 140, 120], [255, 230, 160], [190, 220, 255]]
  const BOOKS: Rgb[] = [[170, 70, 70], [70, 110, 170], [200, 170, 80], [90, 140, 100], [150, 100, 170]]
  const s = spriteScale(h)
  // the window on the left
  const wx0 = Math.round(w * 0.04), wx1 = Math.min(w - 1, wx0 + Math.max(6, Math.round(h * 1.3)))
  const wy0 = Math.round(h * 0.12), wy1 = Math.max(wy0 + 2, Math.round(h * 0.6))
  const midX = Math.round((wx0 + wx1) / 2), midY = Math.round((wy0 + wy1) / 2)
  // the monitor in the middle, the cat to its left, mug and lamp to its right, a bookshelf far right
  const mw = Math.max(6, Math.round(h * 1.1)), mh = Math.max(3, Math.round(h * 0.36))
  const mx = Math.round(w * 0.5 - mw / 2), my = desk - mh - Math.max(1, Math.round(h * 0.06))
  const catX = mx - 9 * s, mugX = mx + mw + 2, lampX = mx + mw + Math.max(5, Math.round(h * 0.6))
  const shelf0 = Math.round(w * 0.97) - Math.max(6, Math.round(h * 1.2)), shelf1 = Math.round(w * 0.97)
  const turn = turnTracker()
  // busy: how hard the screen is working; dawn: 0 night .. 1 morning, which only a long turn brings
  let busy = 0, code = 0, rain = 0, lastT = 0, dawn = 0

  return ({ t, energy, flash }) => {
    const c = new Canvas(w, h)
    const st = turn(t, energy, flash)
    const dt = Math.max(0, Math.min(200, t - lastT)); lastT = t
    const idle = st.phase === 'idle', asleep = idle && st.at >= SLEEP_MS
    const ev = idle ? idleEvent(st.at) : null
    const typing = st.phase === 'work' || (st.phase === 'start' && st.at >= 1000)
    busy += ((typing ? 1 : 0) - busy) * 0.07
    code += (dt / 1000) * busy * 7 // lines scrolled
    const dawnTarget = st.phase === 'work' && st.stage === 3 ? 1 : st.phase === 'done' ? dawn : 0
    dawn += (dawnTarget - dawn) * (dawnTarget > dawn ? 0.005 : 0.002)
    const heavy = st.phase === 'work' ? (st.stage >= 2 ? 0.6 : 0.3) : 0
    rain += (dt / 1000) * (1 + heavy)
    const wet = (0.35 + heavy * 0.6) * (1 - dawn * 0.9) // the share of the glass with rain running down it
    const k = st.phase === 'done' ? st.at / CELEBRATE_MS : 0
    const sunbeams = st.phase === 'done' && st.size === 2 ? Math.sin(Math.PI * k) : 0
    const lamp = asleep ? 0.06 : st.phase === 'done' ? (st.size === 0 ? (st.at < 500 ? 0.9 : 0.3) : 0.3 + 0.6 * (1 - k)) : 0.3
    const lightning = ev?.kind === 1 && ((ev.p >= 0.08 && ev.p < 0.12) || (ev.p >= 0.18 && ev.p < 0.21))
    const townOff = asleep ? clamp01((st.at - SLEEP_MS) / 30000) : dawn

    // wall, and fairy lights strung along its top
    for (let y = 0; y < desk; y++) {
      for (let x = 0; x < w; x++) {
        c.set(x, y, lerp(WALL_TOP, WALL_LOW, y / desk))
        if (lightning) c.mix(x, y, [200, 210, 255], 0.06)
        if (dawn > 0.02 && x > wx1) c.mix(x, y, [255, 190, 150], dawn * 0.18 * clamp01(1 - (x - wx1) / (h * 3)))
      }
    }
    const swag = Math.max(8, w / 4), sag = Math.max(1, h * 0.06)
    for (let x = 0; x < w; x++) {
      const u = (x % swag) / swag * 2 - 1
      const y = Math.round(h * 0.03 + sag * (1 - u * u))
      c.set(x, y, [60, 48, 60])
      if (x % 5 === 2) {
        const i = Math.floor(x / 5)
        let lit = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t / (500 - busy * 250) + i * 1.9))
        if (asleep) lit *= 0.4
        if (ev?.kind === 2) lit = Math.max(lit, Math.exp(-((x / w - (ev.p * 1.3 - 0.15)) ** 2) / 0.004))
        if (sunbeams > 0) lit = Math.max(lit, sunbeams)
        c.set(x, y + 1, lerp([60, 48, 60], BULBS[i % BULBS.length], lit))
      }
    }
    // the window: rain on the glass over a sleeping town; dawn in a long turn; idle lightning and cars
    for (let y = wy0; y <= wy1; y++) {
      for (let x = wx0; x <= wx1; x++) {
        if (x === wx0 || x === wx1 || y === wy0 || y === wy1 || x === midX || y === midY) { c.set(x, y, FRAME); continue }
        const v = (y - wy0) / (wy1 - wy0)
        const townTop = wy1 - Math.round((wy1 - wy0) * (0.15 + hash(Math.floor(x / 3), 0, 201) * 0.25))
        const sky = lerp(lerp(NIGHT, [34, 30, 64], v), lerp([120, 110, 180], [255, 176, 126], v), dawn)
        c.set(x, y, y >= townTop ? lerp(TOWN, [70, 56, 86], dawn) : sky)
        if (y >= townTop && hash(x, y, 203) < 0.12 && hash(x, y, 231) >= townOff) c.mix(x, y, [255, 200, 110], 0.6)
        if (lightning && y < townTop) c.mix(x, y, [235, 240, 255], 0.8)
      }
    }
    if (ev?.kind === 3) { // a car's headlights along the street
      const x = Math.round(wx0 + 1 + ev.p * (wx1 - wx0 - 2))
      for (const d of [0, -2]) if (x + d > wx0 && x + d < wx1 && x + d !== midX) c.mix(x + d, wy1 - 1, [255, 240, 180], 0.9)
    }
    const span = wy1 - wy0 + 6
    for (let x = wx0 + 1; x < wx1; x++) {
      if (x === midX || hash(x, 1, 205) > wet) continue
      const head = (hash(x, 2, 205) * span + rain * span * (0.5 + hash(x, 3, 205))) % span + wy0 - 3
      for (let j = 0; j < 2; j++) {
        const y = Math.round(head) - j
        if (y > wy0 && y < wy1 && y !== midY) c.mix(x, y, [150, 180, 230], j ? 0.25 : 0.55)
      }
    }
    // the bookshelf
    for (const sy of [Math.round(h * 0.3), Math.round(h * 0.55)]) {
      for (let x = shelf0; x < shelf1; x++) {
        c.set(x, sy, [86, 60, 50])
        const tall = 2 + Math.floor(hash(x, sy, 207) * Math.max(1, h * 0.14))
        if (hash(x, sy, 209) < 0.15) continue
        for (let j = 1; j <= tall; j++) c.set(x, sy - j, BOOKS[Math.floor(hash(x, sy, 211) * BOOKS.length)])
      }
    }
    // desk
    for (let y = desk; y < h; y++) for (let x = 0; x < w; x++) c.set(x, y, y === desk ? DESK_EDGE : y < desk + Math.max(1, h * 0.1) ? DESK : DESK_DARK)
    // the monitor: what it shows follows the turn
    type Screen = 'off' | 'saver' | 'flash' | 'boot' | 'code' | 'check' | 'cross'
    const screen: Screen =
      idle ? (asleep ? 'off' : 'saver')
        : st.phase === 'start' ? (st.at < 200 ? 'flash' : st.at < 1000 ? 'boot' : 'code')
          : st.phase === 'work' ? 'code'
            : st.phase === 'done' ? (st.at < 2600 ? 'check' : 'saver')
              : st.at < 1200 ? 'cross' : 'saver'
    const glowCol: Rgb = screen === 'check' ? [120, 240, 140] : screen === 'cross' ? [255, 100, 100] : GLOW
    const glowAmt = { off: 0, saver: 0.08, flash: 0.45, boot: 0.2, code: 0.08 + busy * 0.22, check: 0.28, cross: 0.28 }[screen]
    const gx = mx + mw / 2, gy = my + mh / 2, gr = mw * 0.9
    for (let y = Math.max(0, Math.floor(gy - gr)); y < Math.min(h, gy + gr); y++) {
      for (let x = Math.floor(gx - gr); x < gx + gr; x++) {
        const d = Math.hypot(x - gx, (y - gy) * 1.4)
        if (d < gr) c.mix(x, y, glowCol, (1 - d / gr) ** 2 * glowAmt)
      }
    }
    const ix0 = mx + 1, ix1 = mx + mw - 2, iy0 = my + 1, iy1 = my + mh - 2 // the screen inside the bezel
    const bar = screen === 'code' && st.stage >= 2 && iy1 > iy0 // a progress bar on the bottom row, past 12 s
    for (let y = my; y < my + mh; y++) {
      for (let x = mx; x < mx + mw; x++) {
        if (y < iy0 || y > iy1 || x < ix0 || x > ix1) { c.set(x, y, BEZEL); continue }
        if (screen === 'off') { c.set(x, y, [6, 8, 14]); continue }
        if (screen === 'flash') { c.set(x, y, [230, 236, 255]); continue }
        c.set(x, y, screen === 'saver' ? SCREEN_OFF : SCREEN_ON)
        if (screen === 'boot') {
          if (y === Math.round((iy0 + iy1) / 2) && x - ix0 < ((st.at - 200) / 800) * (ix1 - ix0 + 1)) c.set(x, y, [200, 210, 240])
          continue
        }
        if (screen === 'cross' && Math.floor(st.at / 90) % 3 === 0 && hash(x, Math.floor(st.at / 90), 233) < 0.3) { c.mix(x, y, [255, 120, 120], 0.5); continue }
        if (bar && y === iy1) {
          c.set(x, y, (x - ix0) / (ix1 - ix0 + 1) < 0.05 + 0.95 * clamp01((st.at - 12000) / 40000) ? [110, 240, 130] : [40, 50, 70])
          continue
        }
        if (screen !== 'code' && screen !== 'saver') continue
        const line = y - my + Math.floor(code)
        const indent = 1 + Math.floor(hash(line, 2, 213) * 3), len = Math.floor(hash(line, 1, 213) * (mw - 4))
        const col = x - mx - indent
        if (col >= 0 && col < len && hash(line, x, 215) > 0.15) c.mix(x, y, CODE[Math.floor(hash(line, 3, 213) * CODE.length)], screen === 'saver' ? 0.15 : 0.15 + busy * 0.75)
      }
    }
    if (screen === 'saver') c.set(ix0 + 1 + Math.floor((t / 700) % Math.max(1, ix1 - ix0 - 1)), iy1, [60, 90, 140]) // a lazy screensaver
    const ch = iy1 - iy0 + 1
    if (screen === 'check') { const m = ch >= 4 * s ? CHECK : CHECK_SMALL; sprite(c, m, Math.round(gx - (m[0].length * s) / 2), Math.round(gy - (m.length * s) / 2), MARK_PAL, s) }
    if (screen === 'cross') { const m = ch >= 5 * s ? CROSS : CROSS_SMALL; sprite(c, m, Math.round(gx - (m[0].length * s) / 2), Math.round(gy - (m.length * s) / 2), MARK_PAL, s) }
    // stage 2: a cursor darting about the screen, which the cat tries to catch
    const cursorX = ix0 + 1 + Math.floor((Math.sin(t / 700) * 0.5 + 0.5) * Math.max(1, ix1 - ix0 - 2))
    if (screen === 'code' && st.stage === 2 && Math.floor(t / 300) % 2 === 0) c.set(cursorX, Math.max(iy0, iy1 - 1), [240, 240, 250])
    for (let y = my + mh; y < desk; y++) c.set(Math.round(gx), y, BEZEL)
    // keyboard: keys light up as they're typed
    for (let x = mx + 1; x < mx + mw - 1; x++) c.set(x, desk, hash(x, Math.floor(t / 90), 217) < busy * 0.3 ? [230, 230, 240] : [150, 150, 164])
    // mug: steaming, until a long turn lets the coffee go cold
    sprite(c, MUG, mugX, desk - 2 * s, MUG_PAL, s)
    if (!asleep && !(st.phase === 'work' && st.stage === 3)) {
      for (let i = 0; i < 3; i++) {
        const p = ((t / 1600 + i / 3) % 1)
        c.mix(mugX + s + Math.round(Math.sin(p * 6 + i) * s), desk - 2 * s - 1 - Math.round(p * h * 0.25), [210, 210, 230], (1 - p) * 0.5)
      }
    }
    // the lamp
    const lampTop = Math.max(1, Math.round(desk - h * 0.45))
    for (let y = lampTop; y < desk; y++) c.set(lampX, y, [70, 64, 70])
    for (let dx = -3; dx <= 1; dx++) c.set(lampX + dx, lampTop, [200, 150, 90])
    for (let dx = -2; dx <= 0; dx++) c.set(lampX + dx, lampTop + 1, lerp([120, 90, 60], [255, 214, 150], Math.min(1, lamp * 2)))
    const lr = Math.max(4, h * 0.6)
    for (let y = lampTop + 1; y <= desk; y++) {
      for (let x = Math.floor(lampX - lr); x <= lampX + 2; x++) {
        const d = Math.hypot(x - (lampX - 1), y - lampTop)
        if (d < lr) c.mix(x, y, LAMP, (1 - d / lr) * lamp * 0.6)
      }
    }
    // a big finish: morning sun pours in through the window
    if (sunbeams > 0) {
      for (let y = 0; y < h; y++) {
        for (let x = wx1 + 1; x < w; x++) {
          if ((((x + y * 2) % 16) + 16) % 16 < 5) c.mix(x, y, SUN, sunbeams * 0.22 * clamp01(1 - (x - wx1) / (w * 0.6)))
        }
      }
    }
    // the cat
    const blink = hash(Math.floor(t / 250), 1, 219) < 0.08
    const eye: Record<string, Rgb> = { ...CAT_PAL, E: blink ? CAT_PAL.K : CAT_PAL.E }
    const sitTop = desk - CAT_SIT.length * s
    const sit = (lift: number, rows: readonly string[] = CAT_SIT) => {
      sprite(c, rows, catX + 3 * s, sitTop - lift, eye, s)
      sprite(c, ['K'], catX + 2 * s, desk - (Math.sin(t / 300) > 0 ? 2 : 1) * s - lift, CAT_PAL, s) // the tail swishes
    }
    const loaf = () => {
      sprite(c, CAT_LOAF, catX, desk - CAT_LOAF.length * s, CAT_PAL, s)
      sprite(c, ['K'], catX - s, desk - (Math.sin(t / 700) > 0.6 ? 2 : 1) * s, CAT_PAL, s) // the tail twitches
    }
    const stretch = () => sprite(c, CAT_STRETCH, catX - s, desk - CAT_STRETCH.length * s, eye, s)
    const bang = (lift: number) => sprite(c, BANG, catX + 7 * s, sitTop - lift - 5 * s, { Y: [255, 240, 160] }, s)
    const zzz = (x: number, y: number) => {
      const p = (t % 2400) / 2400
      sprite(c, ZED, x + Math.round(p * 3 * s), y - Math.round(p * h * 0.25), { Y: lerp([70, 60, 90], [230, 230, 255], 1 - p) }, s)
    }
    if (idle) {
      if (ev?.kind === 0 && ev.p > 0.1 && ev.p < 0.6) stretch()
      else loaf()
      if (asleep) zzz(catX + s, desk - 7 * s)
    } else if (st.phase === 'start') {
      const lift = st.at < 500 ? Math.round(Math.sin((Math.PI * st.at) / 500) * s) : 0
      sit(lift)
      if (st.at < 900) bang(lift)
    } else if (st.phase === 'work') {
      if (st.stage === 1) sit(0)
      else if (st.stage === 2) sit(0, Math.floor(t / 350) % 2 ? CAT_PAW : CAT_SIT) // paws at the cursor
      else { loaf(); zzz(catX + s, desk - 7 * s) } // bored, asleep by the keyboard
    } else if (st.phase === 'done') {
      if (st.size === 0) sit(0, st.at > 200 && st.at < 500 ? ['...K', '.KKE', '.kKK', 'KKK.', 'KKk.', 'KKKK'] : CAT_SIT) // an ear twitches
      else if (st.size === 2 && st.at < 800) stretch()
      else {
        const j0 = st.size === 2 ? 800 : 0, jt = st.at - j0
        sit(jt >= 0 && jt < 900 ? Math.round(Math.sin((Math.PI * jt) / 900) * h * 0.3) : 0)
      }
    } else { // stopped: startled
      const lift = st.at < 700 ? Math.round(Math.sin((Math.PI * st.at) / 700) * h * 0.2) : 0
      sit(lift)
      if (st.at < 1000) bang(lift)
    }
    return c.pack()
  }
}

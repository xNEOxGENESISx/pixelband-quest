/**
 * The 冒険の書's graphical cards (docs/design-system/ DS02 月夜 / DS01 手帳), for surfaces that draw `Svg` (the desktop).
 * The pane's Text can't pick a size, a font or a bar's thickness, so the 冒険 tab draws as one SVG image: a scene card
 * with the level and EXP, the chapter and its boss, today, gear and party, the nearest goals, and what happened.
 * Pure: it takes a ready model (hero.ts `adventureModel`) and returns markup. Every text is escaped.
 */
import { svgFor } from './svg'
import { compileSprite, SPRITES, type SpriteId } from './sprites'
import type { Art } from './pixelate'
import type { ThemeId } from './themes'

export interface Bar { value: number; max: number }

export interface AdventureModel {
  theme: ThemeId
  name: string
  /** Under the name: the origin, else nothing. */
  title: string
  level: number
  /** null at the level cap. */
  exp: (Bar & { text: string; pct: string }) | null
  chapter: { label: string; land: string }
  /** null once part 1 is cleared. */
  boss: (Bar & { name: string; sprite: SpriteId | null; text: string }) | null
  today: Bar & { text: string; over: boolean }
  rested: { text: string; on: boolean }
  gear: { name: string; sprite: SpriteId | null }[]
  party: { name: string; cls: string; sprite: SpriteId | null }[]
  goals: (Bar & { name: string; text: string })[]
  recent: string[]
  /** The quest scene, one still frame, for the top of the card; null draws a plain night strip. */
  scene: Art | null
  /** A paused game says so under the level. */
  paused: boolean
}

/** The look's colours for the cards (DS02 / DS01 tokens). */
export interface Look {
  card: string; stroke: string; text: string; sub: string; accent: string; label: string
  fillA: string; fillB: string; track: string; hpA: string; hpB: string; good: string; goodTrack: string
  chip: string; rule: string; corner: string | null; night: string
}

export const LOOKS: Record<ThemeId, Look> = {
  moonlit: {
    card: '#131B2E', stroke: '#2A3550', text: '#F8F1D9', sub: '#9CA3B8', accent: '#E7C680', label: '#9CA3B8',
    fillA: '#F3DDA8', fillB: '#E7C680', track: '#222C47', hpA: '#FB8A8A', hpB: '#F06262', good: '#6FCF7A', goodTrack: '#1E3326',
    chip: 'rgba(231,198,128,0.12)', rule: '#2A3550', corner: null, night: '#0B1020',
  },
  journal: {
    card: '#F4E6C8', stroke: '#B89968', text: '#2C2418', sub: '#6B5B47', accent: '#8A5A12', label: '#6B5B47',
    fillA: '#E2B33A', fillB: '#C99412', track: '#DCC79F', hpA: '#D25A4F', hpB: '#B23C33', good: '#4F6E2B', goodTrack: '#D5D3A6',
    chip: 'rgba(138,90,18,0.10)', rule: '#C9B48C', corner: '#B8873A', night: '#1B2440',
  },
}

const W = 320
const PAD = 14
const GAP = 10
const SERIF = "'Hiragino Mincho ProN','Yu Mincho','Noto Serif JP',serif"
const SANS = "'Hiragino Sans','Hiragino Kaku Gothic ProN','Noto Sans JP',system-ui,sans-serif"

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/
/** About how wide `s` draws at `size` px: full-width characters a square, the rest a bit over half. */
export const measure = (s: string, size: number) => [...s].reduce((n, ch) => n + (WIDE.test(ch) ? size : size * 0.58), 0)

/** `s` in lines no wider than `max` px, at most `lines` of them (the last cut with …). */
export function wrap(s: string, size: number, max: number, lines = 2): string[] {
  const out: string[] = []
  let cur = ''
  for (const ch of s) {
    if (measure(cur + ch, size) > max) { out.push(cur); cur = ch.trim() ? ch : '' } else cur += ch
  }
  if (cur) out.push(cur)
  if (out.length <= lines) return out
  const keep = out.slice(0, lines)
  let last = keep[lines - 1]
  while (last && measure(last + '…', size) > max) last = last.slice(0, -1)
  keep[lines - 1] = last + '…'
  return keep
}

const txt = (x: number, y: number, s: string, size: number, fill: string, opts: { font?: string; weight?: number; anchor?: 'start' | 'end' | 'middle'; spacing?: number } = {}) =>
  `<text x="${x}" y="${y}" font-family="${opts.font ?? SANS}" font-size="${size}" fill="${fill}"${opts.weight ? ` font-weight="${opts.weight}"` : ''}${opts.anchor && opts.anchor !== 'start' ? ` text-anchor="${opts.anchor}"` : ''}${opts.spacing ? ` letter-spacing="${opts.spacing}"` : ''}>${esc(s)}</text>`

/** A sprite at (x, y), `s` px per pixel, as rects (one per run of a colour in a row). */
export function sprite(id: SpriteId | null, x: number, y: number, s: number): string {
  if (!id || !(id in SPRITES)) return ''
  const c = compileSprite(id)
  let out = ''
  for (let r = 0; r < c.h; r++) {
    let i = 0
    while (i < c.w) {
      const p = c.px[r * c.w + i]
      let n = 1
      while (i + n < c.w && c.px[r * c.w + i + n] && p && c.px[r * c.w + i + n]!.join() === p.join()) n++
      if (p) out += `<rect x="${x + i * s}" y="${y + r * s}" width="${n * s + 0.05}" height="${s + 0.05}" fill="rgb(${p.join(',')})"/>`
      i += n
    }
  }
  return `<g shape-rendering="crispEdges">${out}</g>`
}

/** A sprite's size at `s` px per pixel. */
export const spriteSize = (id: SpriteId | null, s: number) => (id && id in SPRITES ? (({ w, h }) => ({ w: w * s, h: h * s }))(compileSprite(id)) : { w: 0, h: 0 })

/** The delay (s) the next animated thing starts at; each drawing resets it (`doc`), so a card's parts play in order. */
let clock = 0
const next = (step = 0.07) => (clock += step) - step
/**
 * Whether this drawing plays the open-time motion. The desktop reloads an Svg's image on every draw of the pane (a click,
 * a focus change), and the motion would start again each time, the cards fading out and back in. So the pane asks for
 * it only on the first draw after the content changed (hero.ts `cardsOnce`), and gets the still drawing otherwise.
 */
let motion = true

/**
 * A thick, rounded bar: a track and a two-stop fill that grows from the left when the pane opens. `shine` adds a soft
 * light that crosses the fill every few seconds (the EXP bar, the 実績 total).
 */
function bar(id: string, x: number, y: number, w: number, h: number, b: Bar, a: string, z: string, track: string, shine = false): string {
  const f = b.max > 0 ? Math.max(0, Math.min(1, b.value / b.max)) : 0
  const fw = f > 0 ? Math.max(h, Math.round(w * f)) : 0
  const d = next(0.08).toFixed(2)
  const fill = `<rect x="${x}" y="${y}" width="${fw}" height="${h}" rx="${h / 2}" fill="url(#${id})"/>`
    + `<rect x="${x + h / 2}" y="${y + 1}" width="${Math.max(0, fw - h)}" height="${Math.max(1, Math.round(h / 4))}" rx="1" fill="#ffffff" opacity="0.28"/>`
  const glint = shine && fw > 2 * h
    ? `<clipPath id="${id}c"><rect x="${x}" y="${y}" width="${fw}" height="${h}" rx="${h / 2}"/></clipPath>`
      + `<g clip-path="url(#${id}c)"><rect class="s" x="${x - 50}" y="${y}" width="40" height="${h}" fill="url(#glint)"/></g>`
    : ''
  return `<defs><linearGradient id="${id}" x1="0" x2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${z}"/></linearGradient></defs>`
    + `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${track}"/>`
    + (fw ? `<g class="g" style="animation-delay:${d}s">${fill}</g>${glint}` : '')
}

/**
 * A text whose first number counts up from 0 as the pane opens: the steps show one after another, then the final
 * text stays. Reduced motion: the final text only.
 */
function counted(x: number, y: number, text: string, size: number, fill: string, opts: Parameters<typeof txt>[5] = {}): string {
  const m = /\d[\d,]*/.exec(text)
  const value = m ? Number(m[0].replace(/,/g, '')) : 0
  const start = next(0.05), steps = 9, dur = 0.06
  if (!motion || !m || !(value > 0)) return txt(x, y, text, size, fill, opts)
  let out = ''
  for (let k = 0; k < steps; k++) {
    const v = Math.floor((value * k) / steps).toLocaleString('en-US')
    out += txt(x, y, text.slice(0, m.index) + v + text.slice(m.index + m[0].length), size, fill, opts)
      .replace('<text ', `<text class="n" style="animation-delay:${(start + k * dur).toFixed(2)}s" `)
  }
  return out + txt(x, y, text, size, fill, opts).replace('<text ', `<text class="f" style="animation-delay:${(start + steps * dur).toFixed(2)}s" `)
}

/** Wraps what was pushed since `from` into one group that rises in at `delay` (s) when the pane opens. */
function rise(parts: string[], from: number, delay: number) {
  const inner = parts.splice(from).join('')
  parts.push(`<g class="c" style="animation-delay:${delay.toFixed(2)}s">${inner}</g>`)
}
/** Starts a card's group: where its parts begin, and its own delay (taken before its bars and numbers). */
const begin = (parts: string[]) => ({ from: parts.length, delay: next(0.06) })

/** The motion: bars grow, numbers count, cards rise in once on open; a glint crosses the main bars; medals pop. */
const STYLE = `<style>
@keyframes grow{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes rise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@keyframes blink{0%,100%{opacity:1}}
@keyframes appear{from{opacity:0}to{opacity:1}}
@keyframes shine{0%,62%{transform:translateX(0)}100%{transform:translateX(380px)}}
@keyframes pop{0%{opacity:0;transform:scale(.3)}70%{opacity:1;transform:scale(1.18)}100%{transform:scale(1)}}
@keyframes twinkle{0%,100%{opacity:1}50%{opacity:.35}}
.g{transform-box:fill-box;transform-origin:0 50%;animation:grow .9s cubic-bezier(.2,.8,.2,1) both}
.c{animation:rise .45s ease-out both}
.n{opacity:0;animation:blink .06s linear}
.f{animation:appear .01s linear both}
.s{animation:shine 5s ease-in-out 1.4s infinite}
.p{transform-box:fill-box;transform-origin:50% 50%;animation:pop .5s cubic-bezier(.3,1.5,.5,1) both}
.t{animation:twinkle 2.6s ease-in-out infinite}
@media (prefers-reduced-motion:reduce){.g,.c,.f,.s,.p,.t{animation:none!important}.n{display:none}}
</style><defs><linearGradient id="glint" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>`

/** Small pixel marks for headings and rows (7×7, `#` = the colour). */
const MARKS: Record<string, string[]> = {
  star: ['...#...', '...#...', '.#####.', '#######', '.#####.', '.##.##.', '#.....#'],
  book: ['##...##', '#.#.#.#', '#.#.#.#', '#.#.#.#', '#.#.#.#', '##.#.##', '...#...'],
  skull: ['.#####.', '#######', '#.#.#.#', '#######', '.##.##.', '.#.#.#.', '.......'],
  sun: ['...#...', '.#.#.#.', '..###..', '#######', '..###..', '.#.#.#.', '...#...'],
  dot: ['..###..', '.#####.', '#######', '#######', '#######', '.#####.', '..###..'],
  scroll: ['.#####.', '#.....#', '.#####.', '.#...#.', '.#####.', '.#...#.', '.#####.'],
}
const mark = (name: keyof typeof MARKS, x: number, y: number, s: number, fill: string) => {
  let out = ''
  MARKS[name].forEach((row, r) => { for (let i = 0; i < row.length; i++) if (row[i] === '#') out += `<rect x="${x + i * s}" y="${y + r * s}" width="${s}" height="${s}"/>` })
  return `<g fill="${fill}" shape-rendering="crispEdges">${out}</g>`
}

/** A card: a rounded panel, and the journal's brass corners. */
function card(L: Look, y: number, h: number): string {
  const r = L.corner ? 3 : 10
  let out = `<rect x="0.5" y="${y + 0.5}" width="${W - 1}" height="${h - 1}" rx="${r}" fill="${L.card}" stroke="${L.stroke}"/>`
  if (L.corner) {
    const k = 7
    for (const [cx, cy, sx, sy] of [[1, y + 1, 1, 1], [W - 1, y + 1, -1, 1], [1, y + h - 1, 1, -1], [W - 1, y + h - 1, -1, -1]] as const)
      out += `<path d="M${cx} ${cy + sy * k}V${cy}H${cx + sx * k}" fill="none" stroke="${L.corner}" stroke-width="2.5"/>`
  }
  return out
}

/** A section heading outside the cards: a mark, the title, a hairline to the edge. */
function heading(L: Look, y: number, title: string, m: keyof typeof MARKS): string {
  const tw = measure(title, 14)
  return mark(m, 2, y - 10, 1.6, L.accent)
    + txt(18, y, title, 14, L.accent, { font: SERIF, weight: 600, spacing: 1 })
    + `<line x1="${24 + tw}" y1="${y - 4.5}" x2="${W - 2}" y2="${y - 4.5}" stroke="${L.rule}"/>`
    + `<rect x="${24 + tw - 2}" y="${y - 7}" width="4" height="4" transform="rotate(45 ${24 + tw} ${y - 5})" fill="${L.rule}"/>`
}

/** 「もうすぐ届く」: a heading, then one card with a row per goal (name, numbers, a bar). Returns the next y. */
function goalsBlock(L: Look, parts: string[], y: number, goals: AdventureModel['goals']): number {
  y += 14
  const g0 = begin(parts)
  parts.push(heading(L, y, 'もうすぐ届く', 'star'))
  y += 10
  const top = y, rowH = 40, h = PAD - 2 + goals.length * rowH
  parts.push(card(L, top, h))
  goals.forEach((g, i) => {
    const gy = top + PAD - 2 + i * rowH
    if (i) parts.push(`<line x1="${PAD}" y1="${gy - 4}" x2="${W - PAD}" y2="${gy - 4}" stroke="${L.rule}"/>`)
    parts.push(txt(PAD, gy + 12, wrap(g.name, 12.5, W - PAD * 2 - 96, 1)[0] ?? '', 12.5, L.text, { weight: 600 }))
    parts.push(counted(W - PAD, gy + 12, g.text, 11.5, L.sub, { anchor: 'end' }))
    parts.push(bar(`gGoal${i}`, PAD, gy + 20, W - PAD * 2, 6, g, L.fillA, L.fillB, L.track))
  })
  rise(parts, g0.from, g0.delay)
  return top + h + GAP + 6
}

/** The parts as one SVG document, `W` px wide and `y` tall; the motion's style only when it plays (the still has none). */
const doc = (parts: string[], y: number) => {
  const H = Math.ceil(y + 1)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${motion ? STYLE : ''}${parts.join('')}</svg>`
}

export interface AchModel {
  theme: ThemeId
  /** Unlocked and open in this version. */
  done: number
  open: number
  /** Unlocked per medal, 銅 to 伝説. */
  medals: readonly number[]
  specials: { done: number; open: number }
  goals: AdventureModel['goals']
}

export const MEDAL_NAMES = ['銅', '銀', '金', '白金', '伝説']
export const MEDAL_COLORS = ['#C0824A', '#B8C2CF', '#E7C680', '#D9E8F2', '#B79CFF']

/** The top of the 実績 tab: how many are unlocked, the medals by tier (shape and name, not colour alone), and the goals. */
export function achSvg(m: AchModel, play = true): string {
  const L = LOOKS[m.theme]
  const parts: string[] = []
  clock = 0
  motion = play
  const top = 0, h = 112
  const c0 = begin(parts)
  parts.push(card(L, top, h))
  parts.push(mark('star', PAD, top + PAD + 2, 1.6, L.accent))
  parts.push(txt(PAD + 16, top + PAD + 11, '実績', 11.5, L.accent, { weight: 700, spacing: 1 }))
  parts.push(counted(PAD, top + PAD + 42, String(m.done), 28, L.accent, { font: SERIF, weight: 700 }))
  parts.push(txt(PAD + 4 + measure(String(m.done), 28), top + PAD + 42, ` / ${m.open} 解除`, 13, L.sub))
  parts.push(txt(W - PAD, top + PAD + 42, `特別 ${m.specials.done} / ${m.specials.open}`, 12.5, L.text, { anchor: 'end', weight: 600 }))
  parts.push(bar('gAch', PAD, top + PAD + 52, W - PAD * 2, 8, { value: m.done, max: m.open }, L.fillA, L.fillB, L.track, true))
  const cw = (W - PAD * 2) / 5
  MEDAL_NAMES.forEach((name, i) => {
    const cx = PAD + cw * i + cw / 2, cy = top + PAD + 80
    const got = (m.medals[i] ?? 0) > 0
    const label = `${name} ${m.medals[i] ?? 0}`
    const start = cx - (10 + 4 + measure(label, 11)) / 2
    parts.push(`<circle${got ? ` class="p" style="animation-delay:${next(0.09).toFixed(2)}s"` : ''} cx="${start + 5}" cy="${cy}" r="5" fill="${got ? MEDAL_COLORS[i] : 'none'}" stroke="${got ? MEDAL_COLORS[i] : L.rule}" stroke-width="1.5"/>`)
    parts.push(txt(start + 14, cy + 4, label, 11, got ? L.text : L.sub, { weight: got ? 700 : 400 }))
  })
  rise(parts, c0.from, c0.delay)
  let y = top + h + GAP
  if (m.goals.length) y = goalsBlock(L, parts, y, m.goals)
  return doc(parts, y - GAP - 6)
}

export type AchView = 'overview' | 'progress' | 'special' | 'done'
export interface AchRow {
  name: string
  /** 1–5 = 銅…伝説; 0 = a special. */
  tier: number
  done: boolean
  /** 10/22: when it was unlocked (概要). */
  day?: string
  /** 進行中: how far to the next tier. */
  value?: number
  max?: number
  text?: string
}
export interface AchViewModel { theme: ThemeId; view: AchView; title: string; rows: AchRow[]; empty: string }

/** A medal: a coloured disc for 銅…伝説 (its name beside it says which), a diamond for a special; outlined if not yet. */
function medal(L: Look, cx: number, cy: number, tier: number, got: boolean, delay: number | null): string {
  const cls = delay === null ? '' : ` class="p" style="animation-delay:${delay.toFixed(2)}s"`
  if (tier === 0) {
    return `<g${cls}><rect x="${cx - 5}" y="${cy - 5}" width="10" height="10" transform="rotate(45 ${cx} ${cy})" fill="${got ? L.accent : 'none'}" stroke="${got ? L.accent : L.sub}" stroke-width="1.4"/>`
      + (got ? `<rect x="${cx - 1.5}" y="${cy - 1.5}" width="3" height="3" transform="rotate(45 ${cx} ${cy})" fill="${L.card}"/>` : '') + '</g>'
  }
  const c = MEDAL_COLORS[tier - 1]
  return `<g${cls}><circle cx="${cx}" cy="${cy}" r="7" fill="${got ? c : 'none'}" stroke="${c}" stroke-width="1.5"/>`
    + (got ? `<circle cx="${cx - 2}" cy="${cy - 2}" r="2" fill="#ffffff" opacity="0.45"/>` : '') + '</g>'
}

/** One view of the 実績 tab (概要 / 進行中 / 特別 / 解除済み) as a card under its buttons. */
export function achViewSvg(m: AchViewModel, play = true): string {
  const L = LOOKS[m.theme]
  const parts: string[] = []
  clock = 0.1
  motion = play
  let y = 16
  const c = begin(parts)
  parts.push(heading(L, y, m.title, m.view === 'special' ? 'star' : m.view === 'progress' ? 'sun' : 'scroll'))
  y += 10
  const top = y
  if (!m.rows.length) {
    const h = 48
    parts.push(card(L, top, h))
    parts.push(txt(W / 2, top + 29, m.empty, 12.5, L.sub, { anchor: 'middle' }))
    rise(parts, c.from, c.delay)
    return doc(parts, top + h)
  }
  if (m.view === 'special') {
    const cols = 2, tw = (W - PAD * 2 - 8) / cols, th = 34, rows = Math.ceil(m.rows.length / cols)
    const h = PAD * 2 + rows * th + (rows - 1) * 8
    parts.push(card(L, top, h))
    m.rows.forEach((r, i) => {
      const tx = PAD + (i % cols) * (tw + 8), ty = top + PAD + Math.floor(i / cols) * (th + 8)
      parts.push(`<rect x="${tx}" y="${ty}" width="${tw}" height="${th}" rx="${L.corner ? 2 : 8}" fill="${r.done ? L.chip : 'none'}" stroke="${r.done ? L.accent : L.rule}"${r.done ? '' : ' stroke-dasharray="3 3"'}/>`)
      parts.push(medal(L, tx + 16, ty + th / 2, 0, r.done, r.done ? next(0.06) : null))
      parts.push(txt(tx + 30, ty + th / 2 + 4.5, wrap(r.done ? r.name : r.name, 12, tw - 38, 1)[0] ?? '', 12, r.done ? L.text : L.sub, { weight: r.done ? 700 : 400 }))
    })
    rise(parts, c.from, c.delay)
    return doc(parts, top + h)
  }
  const rowH = m.view === 'progress' ? 46 : 32
  const h = PAD - 4 + m.rows.length * rowH + 2
  parts.push(card(L, top, h))
  m.rows.forEach((r, i) => {
    const ry = top + PAD - 4 + i * rowH
    if (i) parts.push(`<line x1="${PAD}" y1="${ry}" x2="${W - PAD}" y2="${ry}" stroke="${L.rule}"/>`)
    const mid = ry + (m.view === 'progress' ? 17 : rowH / 2)
    parts.push(medal(L, PAD + 7, mid, r.tier, r.done, r.done ? next(0.05) : null))
    if (m.view === 'progress') {
      parts.push(txt(PAD + 22, mid + 4.5, wrap(r.name, 12.5, W - PAD * 2 - 22 - 96, 1)[0] ?? '', 12.5, L.text, { weight: 600 }))
      parts.push(counted(W - PAD, mid + 4.5, r.text ?? '', 11.5, L.sub, { anchor: 'end' }))
      parts.push(bar(`gV${i}`, PAD + 22, mid + 12, W - PAD * 2 - 22, 6, { value: r.value ?? 0, max: r.max ?? 1 }, L.fillA, L.fillB, L.track))
    } else {
      const right = m.view === 'overview' ? r.day ?? '' : r.tier ? MEDAL_NAMES[r.tier - 1] : '特別'
      const rw = measure(right, 11) + (m.view === 'overview' ? 14 : 0)
      parts.push(txt(PAD + 22, mid + 4.5, wrap(r.name, 12.5, W - PAD * 2 - 30 - rw, 1)[0] ?? '', 12.5, L.text, { weight: 600 }))
      if (m.view === 'overview' && right) {
        parts.push(`<rect x="${W - PAD - rw}" y="${mid - 9}" width="${rw}" height="18" rx="9" fill="${L.chip}"/>`)
        parts.push(txt(W - PAD - rw / 2, mid + 4, right, 11, L.accent, { anchor: 'middle', weight: 700 }))
      } else parts.push(txt(W - PAD, mid + 4, right, 11, L.sub, { anchor: 'end' }))
    }
  })
  rise(parts, c.from, c.delay)
  return doc(parts, top + h)
}

/** The 冒険 tab as one SVG document, `W` px wide, as tall as its content. */
export function adventureSvg(m: AdventureModel, play = true): string {
  const L = LOOKS[m.theme]
  const parts: string[] = []
  clock = 0
  motion = play
  let y = 0

  // ---- the hero card: the scene, then Lv, name and EXP ----
  {
    const c = begin(parts)
    const sceneH = 92, top = y
    const h = PAD + sceneH + 12 + 34 + 30 + (m.paused ? 18 : 0) + 6
    parts.push(card(L, top, h))
    const sx = PAD, sy = top + PAD, sw = W - PAD * 2
    parts.push(`<clipPath id="sc"><rect x="${sx}" y="${sy}" width="${sw}" height="${sceneH}" rx="${L.corner ? 2 : 7}"/></clipPath>`)
    parts.push(`<rect x="${sx}" y="${sy}" width="${sw}" height="${sceneH}" rx="${L.corner ? 2 : 7}" fill="${L.night}"/>`)
    if (m.scene) {
      const doc = svgFor(m.scene)
      const scale = Math.max(sw / m.scene.w, sceneH / m.scene.h)
      const dw = m.scene.w * scale, dh = m.scene.h * scale
      parts.push(`<g clip-path="url(#sc)">${doc.replace('<svg ', `<svg x="${sx + (sw - dw) / 2}" y="${sy + (sceneH - dh)}" width="${dw}" height="${dh}" preserveAspectRatio="none" `)
        .replace(/ width="\d+" height="\d+" viewBox/, ' viewBox')}</g>`)
    }
    parts.push(`<rect x="${sx}" y="${sy}" width="${sw}" height="${sceneH}" rx="${L.corner ? 2 : 7}" fill="none" stroke="${L.stroke}"/>`)
    let ly = sy + sceneH + 12 + 26
    parts.push(txt(PAD, ly, 'Lv', 13, L.label, { font: SERIF }))
    parts.push(counted(PAD + 20, ly, String(m.level), 28, L.accent, { font: SERIF, weight: 700 }))
    const nameX = W - PAD
    parts.push(txt(nameX, ly - 13, m.name, 14, L.text, { weight: 600, anchor: 'end' }))
    if (m.title) parts.push(txt(nameX, ly + 3, m.title, 11.5, L.sub, { anchor: 'end' }))
    ly += 18
    if (m.exp) {
      parts.push(txt(PAD, ly + 9, 'EXP', 11, L.label, { weight: 700, spacing: 1 }))
      parts.push(bar('gExp', PAD + 34, ly, W - PAD * 2 - 34 - 96, 10, m.exp, L.fillA, L.fillB, L.track, true))
      parts.push(counted(W - PAD - 36, ly + 9.5, m.exp.text, 12.5, L.text, { anchor: 'end', weight: 600 }))
      parts.push(counted(W - PAD, ly + 9.5, m.exp.pct, 11.5, L.accent, { anchor: 'end', weight: 700 }))
    } else {
      parts.push(txt(PAD, ly + 9, 'EXP  MAX', 12, L.accent, { weight: 700 }))
    }
    if (m.paused) parts.push(txt(PAD, ly + 32, 'ゲームは止まっている', 11.5, L.sub))
    rise(parts, c.from, c.delay)
    y = top + h + GAP
  }

  // ---- the chapter, then its boss with the HP bar ----
  {
    const c = begin(parts)
    const top = y, h = m.boss ? 128 : 62
    parts.push(card(L, top, h))
    parts.push(mark('book', PAD, top + PAD + 2, 1.6, L.accent))
    parts.push(txt(PAD + 16, top + PAD + 11, m.chapter.label, 11.5, L.accent, { weight: 700, spacing: 1 }))
    parts.push(txt(PAD, top + PAD + 34, wrap(m.chapter.land, 16, W - PAD * 2, 1)[0] ?? '', 16, L.text, { font: SERIF, weight: 600 }))
    if (m.boss) {
      const by = top + 62
      parts.push(`<line x1="${PAD}" y1="${by - 6}" x2="${W - PAD}" y2="${by - 6}" stroke="${L.rule}"/>`)
      const box = 50
      parts.push(`<rect x="${PAD}" y="${by + 2}" width="${box}" height="${box}" rx="${L.corner ? 2 : 8}" fill="${L.night}" stroke="${L.stroke}"/>`)
      const raw = spriteSize(m.boss.sprite, 1)
      const s = Math.max(1, Math.floor((box - 12) / Math.max(1, raw.w, raw.h)))
      const fs = spriteSize(m.boss.sprite, s)
      parts.push(sprite(m.boss.sprite, PAD + box / 2 - fs.w / 2, by + 2 + box / 2 - fs.h / 2, s))
      const bx = PAD + box + 12, bw = W - PAD - bx
      parts.push(mark('skull', bx, by + 4, 1.6, L.hpB))
      parts.push(txt(bx + 16, by + 13, 'ボス', 11.5, L.hpB, { weight: 700, spacing: 1 }))
      parts.push(txt(bx + 52, by + 13.5, wrap(m.boss.name, 14, bw - 52, 1)[0] ?? '', 14, L.text, { font: SERIF, weight: 600 }))
      parts.push(bar('gHp', bx, by + 24, bw, 10, m.boss, L.hpA, L.hpB, L.track))
      parts.push(counted(W - PAD, by + 52, m.boss.text, 11.5, L.sub, { anchor: 'end' }))
      parts.push(txt(bx, by + 52, 'HP', 11, L.label, { weight: 700, spacing: 1 }))
    }
    rise(parts, c.from, c.delay)
    y = top + h + GAP
  }

  // ---- today: the daily guide, rested turns, gear and party ----
  {
    const c = begin(parts)
    const top = y
    const rows = (m.gear.length ? 1 : 0) + (m.party.length ? 1 : 0)
    const h = PAD + 18 + 22 + (rows ? 12 + rows * 30 : 0) + PAD - 4
    parts.push(card(L, top, h))
    parts.push(mark('sun', PAD, top + PAD + 2, 1.6, L.accent))
    parts.push(txt(PAD + 16, top + PAD + 11, '今日', 11.5, L.accent, { weight: 700, spacing: 1 }))
    parts.push(counted(W - PAD, top + PAD + 11, m.today.text, 12.5, L.text, { anchor: 'end', weight: 600 }))
    parts.push(bar('gDay', PAD, top + PAD + 20, W - PAD * 2, 8, m.today, L.good, L.good, L.goodTrack))
    const chipY = top + PAD + 36
    const cw = measure(m.rested.text, 11.5) + 18
    parts.push(`<rect x="${PAD}" y="${chipY}" width="${cw}" height="20" rx="10" fill="${m.rested.on ? L.chip : 'none'}" stroke="${m.rested.on ? L.accent : L.rule}"/>`)
    parts.push(txt(PAD + 9, chipY + 14, m.rested.text, 11.5, m.rested.on ? L.accent : L.sub, { weight: m.rested.on ? 700 : 400 }))
    let ry = chipY + 20 + 12
    const rowOf = (label: string, items: { name: string; sprite: SpriteId | null }[]) => {
      parts.push(`<line x1="${PAD}" y1="${ry - 6}" x2="${W - PAD}" y2="${ry - 6}" stroke="${L.rule}" stroke-dasharray="2 3"/>`)
      parts.push(txt(PAD, ry + 15, label, 11, L.label, { weight: 700, spacing: 1 }))
      let x = PAD + 34
      for (const it of items) {
        const sz = spriteSize(it.sprite, 2)
        const s = sz.h > 18 ? 1 : 2
        const fs = spriteSize(it.sprite, s)
        parts.push(sprite(it.sprite, x, ry + 11 - fs.h / 2, s))
        x += fs.w + 4
        const name = wrap(it.name, 11.5, Math.max(40, (W - PAD - x) / Math.max(1, items.length) - 6), 1)[0] ?? ''
        parts.push(txt(x, ry + 15, name, 11.5, L.text))
        x += measure(name, 11.5) + 10
      }
      ry += 30
    }
    if (m.gear.length) rowOf('装備', m.gear)
    if (m.party.length) rowOf('仲間', m.party)
    rise(parts, c.from, c.delay)
    y = top + h + GAP + 6
  }

  // ---- もうすぐ届く ----
  if (m.goals.length) y = goalsBlock(L, parts, y, m.goals)

  // ---- 最近の出来事 ----
  if (m.recent.length) {
    y += 14
    const c = begin(parts)
    parts.push(heading(L, y, '最近の出来事', 'scroll'))
    y += 10
    const items = m.recent.slice(0, 5).map((r) => wrap(r, 12, W - PAD * 2 - 22, 2))
    const h = PAD + items.reduce((n, l) => n + l.length * 17 + 10, 0) + 2
    const top = y
    parts.push(card(L, top, h))
    let iy = top + PAD + 2
    const lineX = PAD + 5
    const last = items.length - 1
    items.forEach((ls, i) => {
      if (i < last) parts.push(`<line x1="${lineX}" y1="${iy + 6}" x2="${lineX}" y2="${iy + ls.length * 17 + 14}" stroke="${L.rule}"/>`)
      parts.push(`<g${i === 0 ? ` class="p" style="animation-delay:${next(0.1).toFixed(2)}s"` : ''}><rect x="${lineX - 3.5}" y="${iy + 1}" width="7" height="7" transform="rotate(45 ${lineX} ${iy + 4.5})" fill="${i === 0 ? L.accent : L.card}" stroke="${i === 0 ? L.accent : L.sub}"/></g>`)
      ls.forEach((l, k) => parts.push(txt(PAD + 20, iy + 9 + k * 17, l, 12, i === 0 ? L.text : L.sub)))
      iy += ls.length * 17 + 10
    })
    rise(parts, c.from, c.delay)
    y = top + h
  }

  return doc(parts, y)
}

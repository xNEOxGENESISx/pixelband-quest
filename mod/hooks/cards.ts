/**
 * The 冒険の書's cards as a tree of plain blocks, for the desktop's `Client` (cards-client.tsx). The desktop reloads an
 * `Svg` image each time it redraws the pane, and while the pane holds the focus it redraws on its own, so the Svg cards
 * flickered without end (PLAN 29). A Client instance is kept across redraws: the same cards, drawn with Box and Text,
 * never reload, and the motion (bars fill, numbers count, the camp fire flickers) runs inside it. Pure: models in,
 * JSON out (no `undefined` anywhere: a Client refuses it).
 */
import { LOOKS, MEDAL_COLORS, MEDAL_NAMES, type AchViewModel, type AchModel, type AdventureModel, type Look } from './panel-svg'
import { TRANSPARENT, type Art } from './pixelate'
import { compileSprite, SPRITES, type SpriteId } from './sprites'

/** A run of text; `n`: the number its first number counts up to while the cards open; `bg`: a chip behind it. */
export type Span = { text: string; color?: string; bold?: boolean; n?: number; bg?: string }
/** One row of cells: runs of [count, top colour, bottom colour] (half blocks; '' = the card's ground). */
export type PixelRow = [number, string, string][]
export type Row =
  | { t: 'line'; left: Span[]; right?: Span[] }
  /** A bar a cell tall: the fill shades from `from` to `to` with a lighter top half (gloss); `w` cells wide. */
  | { t: 'bar'; w: number; value: number; max: number; from: string; to: string; track: string }
  /** Pixel art; with several `frames`, the Client steps through them (the camp fire, the stars). */
  | { t: 'pixels'; rows: PixelRow[]; frames?: PixelRow[][] }
  | { t: 'cols'; parts: { w?: number; rows: Row[] }[] }
  /** A hairline across the card, in `color`. */
  | { t: 'rule'; w: number; color: string }
  /** Tiles two to a row: a bordered box each, lit (`on`) or dashed-looking (dim). */
  | { t: 'tiles'; w: number; items: { text: string; on: boolean }[]; on: string; off: string; ground: string }
  /** A mark on a tinted square, two rows tall: the icon beside a card's title. */
  | { t: 'badge'; mark: string; color: string; bg: string }
  | { t: 'gap' }
export type Block =
  | { t: 'heading'; mark: string; badge: string; text: string; color: string; w: number; rule: string }
  | { t: 'card'; key: string; bg: string; border: string; style: 'round' | 'double'; rows: Row[] }
export interface CardsProps {
  /** Changes when what the cards show changes: the Client plays the opening motion again then, and only then. */
  sig: string
  cols: number
  blocks: Block[]
  /** The same facts as lines (the terminal's), for a reader that can't see the cards. */
  alt?: string[]
}

const WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/
export const width = (s: string) => [...s].reduce((n, ch) => n + (WIDE.test(ch) ? 2 : 1), 0)
const cut = (s: string, cols: number) => {
  if (width(s) <= cols) return s
  let out = ''
  for (const ch of s) { if (width(out + ch) > cols - 1) break; out += ch }
  return out + '…'
}
const hex = (c: number) => '#' + (c & 0xffffff).toString(16).padStart(6, '0')
const rgb = (p: readonly number[]) => '#' + p.map((v) => v.toString(16).padStart(2, '0')).join('')
const lead = (text: string) => { const m = /\d[\d,]*/.exec(text); return m ? Number(m[0].replace(/,/g, '')) : undefined }

/** Pixel art (`w` × `h`, read through `at`) as half-block rows: each cell is two pixels, top and bottom. */
export function pixelRows(w: number, h: number, at: (x: number, y: number) => string): PixelRow[] {
  const rows: PixelRow[] = []
  for (let y = 0; y < h; y += 2) {
    const runs: PixelRow = []
    for (let x = 0; x < w; x++) {
      const top = at(x, y), bottom = y + 1 < h ? at(x, y + 1) : ''
      const last = runs[runs.length - 1]
      if (last && last[1] === top && last[2] === bottom) last[0]++
      else runs.push([1, top, bottom])
    }
    rows.push(runs)
  }
  return rows
}
const artRows = (art: Art) => pixelRows(art.w, art.h - (art.h % 2), (x, y) => { const c = art.px[y * art.w + x]; return c === TRANSPARENT ? '' : hex(c) })
function spriteRows(id: SpriteId | null, box: number, bg: string): PixelRow[] {
  if (!id || !(id in SPRITES)) return pixelRows(box, box, () => bg)
  const c = compileSprite(id)
  const ox = Math.floor((box - c.w) / 2), oy = Math.floor((box - c.h) / 2)
  return pixelRows(box, box + (box % 2), (x, y) => {
    const sx = x - ox, sy = y - oy
    const p = sx >= 0 && sy >= 0 && sx < c.w && sy < c.h ? c.px[sy * c.w + sx] : null
    return p ? rgb(p) : bg
  })
}

/** Small pixel icons for headings and card titles (6×6; `#` the colour, `o` a darker shade). */
const ICONS: Record<string, string[]> = {
  star: ['..#...', '.###..', '######', '.###..', '.#.#..', '......'],
  book: ['##.##.', '#o#o#.', '#o#o#.', '#o#o#.', '##.##.', '......'],
  skull: ['.####.', '#o##o#', '######', '.#..#.', '.####.', '......'],
  sun: ['#.#.#.', '.###..', '#####.', '.###..', '#.#.#.', '......'],
  scroll: ['.####.', '#o..o#', '.#..#.', '.#..#.', '.####.', '......'],
  gem: ['.###..', '#ooo#.', '.#o#..', '..#...', '......', '......'],
  heart: ['##.##.', '#####.', '.###..', '..#...', '......', '......'],
}
export function icon(name: keyof typeof ICONS, color: string, shade: string): PixelRow[] {
  const rows = ICONS[name]
  return pixelRows(6, 6, (x, y) => (rows[y][x] === '#' ? color : rows[y][x] === 'o' ? shade : ''))
}

/** Big digits for the level and the 実績 count: 3×5 pixels each, with a one-pixel shadow down and right. */
const DIGITS: Record<string, string[]> = {
  0: ['###', '#.#', '#.#', '#.#', '###'], 1: ['.#.', '##.', '.#.', '.#.', '###'], 2: ['###', '..#', '###', '#..', '###'],
  3: ['###', '..#', '###', '..#', '###'], 4: ['#.#', '#.#', '###', '..#', '..#'], 5: ['###', '#..', '###', '..#', '###'],
  6: ['###', '#..', '###', '#.#', '###'], 7: ['###', '..#', '.#.', '.#.', '.#.'], 8: ['###', '#.#', '###', '#.#', '###'],
  9: ['###', '#.#', '###', '..#', '###'],
}
export function bigNumber(n: number, color: string, shadow: string): { w: number; rows: PixelRow[] } {
  const ds = String(n).split('')
  const w = ds.length * 4
  const on = (x: number, y: number) => { const d = Math.floor(x / 4), col = x % 4; return x >= 0 && y >= 0 && col < 3 && y < 5 && DIGITS[ds[d]]?.[y][col] === '#' }
  return { w, rows: pixelRows(w, 6, (x, y) => (on(x, y) ? color : on(x - 1, y - 1) ? shadow : '')) }
}

/** A colour `k` of the way from `a` to `b` (both #rrggbb); used for shadows and shades. */
export function mix(a: string, b: string, k: number): string {
  const p = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16))
  if (!/^#[0-9a-fA-F]{6}$/.test(a) || !/^#[0-9a-fA-F]{6}$/.test(b)) return a
  const x = p(a), y = p(b)
  return rgb(x.map((v, i) => Math.round(v + (y[i] - v) * k)))
}

const sp = (text: string, color: string, bold = false, count = false, bg?: string): Span => {
  const n = count ? lead(text) : undefined
  return { text, color, ...(bold ? { bold } : {}), ...(n !== undefined && n > 0 ? { n } : {}), ...(bg ? { bg } : {}) }
}
/** A chip: a short label on a tinted ground, a space of padding each side. */
const chip = (text: string, color: string, bg: string, bold = true): Span => sp(` ${text} `, color, bold, false, bg)

/** The card style per look: the journal is a double brass rule, the night a round hairline. */
const frame = (L: Look) => (L.corner ? { style: 'double' as const, border: L.corner } : { style: 'round' as const, border: L.stroke })
/** A tint of the accent on the card's ground, for chips (Text grounds take a solid colour). */
const tint = (L: Look) => mix(L.card, L.accent, 0.18)

/** The marks the headings and titles carry: plain text a cell wide, in the accent (DS02: moon gold on deep night). */
const MARKS: Record<keyof typeof ICONS, string> = { star: '★', book: '❖', skull: '☠', sun: '☀', scroll: '✎', gem: '◆', heart: '♥' }
function heading(blocks: Block[], L: Look, name: keyof typeof ICONS, text: string, inner: number) {
  blocks.push({ t: 'heading', mark: MARKS[name], badge: '', text, color: L.accent, w: inner + 6, rule: L.rule })
}
/** A card's title row: the mark and a small label in the accent, an optional chip on the right. */
const title = (L: Look, name: keyof typeof ICONS, label: string, right: Span[] = []): Row =>
  ({ t: 'line', left: [sp(`${MARKS[name]} `, L.accent), sp(label, L.accent, true)], ...(right.length ? { right } : {}) })

/**
 * The card's text width in columns: the pane less the border (1 each side) and the padding (2 each side, ≈ 16 px,
 * DS02's card padding). Rows are the only vertical unit the pane has, so the rhythm is a blank row between groups.
 */
const innerOf = (cols: number) => Math.max(16, cols - 6)

/** The 冒険 tab. */
export function adventureCards(m: AdventureModel, cols: number, frames: Art[] = []): CardsProps {
  const L = LOOKS[m.theme], inner = innerOf(cols)
  const blocks: Block[] = []
  const card = (key: string, rows: Row[]) => blocks.push({ t: 'card', key, bg: L.card, ...frame(L), rows })
  const bar = (value: number, max: number, color: string, w = inner): Row => ({ t: 'bar', w, value, max, from: color, to: color, track: L.track })

  // the hero: the band's scene (the fire and the stars move), then Lv and the name, then EXP
  const hero: Row[] = []
  if (m.scene) {
    const scene: Row = { t: 'pixels', rows: artRows(m.scene) }
    if (frames.length > 1) scene.frames = frames.map(artRows)
    hero.push(scene, { t: 'gap' })
  }
  hero.push({ t: 'line', left: [sp('Lv ', L.label, true), sp(String(m.level), L.accent, true, true)], right: [sp(cut(m.name, inner - 10), L.text, true)] })
  hero.push({ t: 'line', left: m.paused ? [chip('一時停止中', L.sub, mix(L.card, L.sub, 0.2), false)] : [], right: [sp(cut(m.title, inner - 12), L.sub)] })
  hero.push({ t: 'gap' })
  if (m.exp) {
    hero.push({ t: 'line', left: [sp('EXP', L.label, true)], right: [sp(m.exp.text, L.text, true, true), sp('  ', L.text), sp(m.exp.pct, L.accent, true, true)] })
    hero.push(bar(m.exp.value, m.exp.max, L.fillB))
  } else hero.push({ t: 'line', left: [chip('EXP MAX', L.accent, tint(L))] })
  card('hero', hero)

  // the chapter, then its boss: the name, the sprite on a night stage as wide as the card, the HP bar. One under the
  // other: beside the big sprites a 32-column pane left no cells for the name (PLAN 34)
  const ch: Row[] = [title(L, 'book', m.chapter.label), { t: 'line', left: [sp(cut(m.chapter.land, inner), L.text, true)] }]
  if (m.boss) {
    const stage = bossStage(m.boss.sprite, inner, L.night)
    ch.push({ t: 'gap' }, { t: 'line', left: [chip('ボス', L.card, L.hpB), sp(' ', L.text), sp(cut(m.boss.name, inner - 7), L.text, true)] })
    if (stage.length) ch.push({ t: 'pixels', rows: stage })
    ch.push(bar(m.boss.value, m.boss.max, L.hpB), { t: 'line', left: [sp('残り EXP', L.label, true)], right: [sp(m.boss.text, L.sub, false, true)] })
  }
  card('chapter', ch)

  // today, then gear and party
  const day: Row[] = [
    title(L, 'sun', '今日', [sp(m.today.text, L.text, true, true)]),
    bar(m.today.value, m.today.max, L.good),
    { t: 'line', left: [m.rested.on ? chip(`✦ ${m.rested.text}`, L.accent, tint(L)) : sp(`◇ ${m.rested.text}`, L.sub)] },
  ]
  if (m.gear.length || m.party.length) day.push({ t: 'gap' })
  if (m.gear.length) day.push({ t: 'line', left: [sp('装備  ', L.label, true), sp(cut(m.gear.map((g) => g.name).join('・'), inner - 6), L.text)] })
  if (m.party.length) day.push({ t: 'line', left: [sp('仲間  ', L.label, true), sp(cut(m.party.map((p) => p.name).join('・'), inner - 6), L.text)] })
  card('today', day)

  if (m.goals.length) goals(blocks, L, m.goals, inner)
  if (m.recent.length) {
    heading(blocks, L, 'scroll', '最近の出来事', inner)
    card('recent', m.recent.slice(0, 5).map((r, i) => ({ t: 'line', left: [sp(i === 0 ? '◆ ' : '◇ ', i === 0 ? L.accent : L.sub), sp(cut(r, inner - 2), i === 0 ? L.text : L.sub, i === 0)] }) as Row))
  }
  return { sig: sigOf(blocks.map((b) => (b.t === 'card' && b.key === 'hero' ? { ...b, rows: b.rows.slice(1) } : b))), cols, blocks }
}

/** A sprite in the middle of a night stage `w` cells wide, two pixels above and below; twice its size when small. */
function bossStage(id: SpriteId | null, w: number, night: string): PixelRow[] {
  if (!id || !(id in SPRITES)) return []
  const c = compileSprite(id)
  const k = c.w * 2 + 4 <= w && c.h * 2 + 4 <= 16 ? 2 : 1
  const h = c.h * k + 4 + ((c.h * k) % 2), ox = Math.floor((w - c.w * k) / 2)
  return pixelRows(w, h, (x, y) => {
    const sx = Math.floor((x - ox) / k), sy = Math.floor((y - 2) / k)
    const p = sx >= 0 && sy >= 0 && sx < c.w && sy < c.h ? c.px[sy * c.w + sx] : null
    return p ? rgb(p) : night
  })
}

function goals(blocks: Block[], L: Look, gs: AdventureModel['goals'], inner: number) {
  heading(blocks, L, 'star', 'もうすぐ届く', inner)
  blocks.push({ t: 'card', key: 'goals', bg: L.card, ...frame(L), rows: gs.flatMap((g, i) => [
    ...(i ? [{ t: 'gap' } as Row] : []),
    { t: 'line', left: [sp(cut(g.name, inner - width(g.text) - 1), L.text, true)], right: [sp(g.text, L.sub, false, true)] } as Row,
    { t: 'bar', w: inner, value: g.value, max: g.max, from: L.fillB, to: L.fillB, track: L.track } as Row,
  ]) })
}

/** The top of the 実績 tab: the count, a bar, the medals by tier (a mark, the name and the count), then the goals. */
export function achCards(m: AchModel, cols: number): CardsProps {
  const L = LOOKS[m.theme], inner = innerOf(cols)
  const blocks: Block[] = []
  // the medals, two cells apart, on as many rows as the pane needs
  const medals: Span[][] = [[]]
  let used = 0
  MEDAL_NAMES.forEach((name, i) => {
    const got = (m.medals[i] ?? 0) > 0, text = ` ${name} ${m.medals[i] ?? 0}`, w = 1 + width(text)
    if (used && used + 2 + w > inner) { medals.push([]); used = 0 }
    const row = medals[medals.length - 1]
    if (used) { row.push(sp('  ', L.text)); used += 2 }
    row.push(sp(got ? '●' : '○', got ? MEDAL_COLORS[i] : L.sub), sp(text, got ? L.text : L.sub, got))
    used += w
  })
  blocks.push({ t: 'card', key: 'ach', bg: L.card, ...frame(L), rows: [
    title(L, 'gem', '実績', [chip(`特別 ${m.specials.done} / ${m.specials.open}`, L.accent, tint(L))]),
    { t: 'line', left: [sp(String(m.done), L.accent, true, true), sp(` / ${m.open} 解除`, L.sub)], right: [sp(`${m.open ? Math.floor((m.done / m.open) * 100) : 0}%`, L.accent, true, true)] },
    { t: 'bar', w: inner, value: m.done, max: m.open, from: L.fillB, to: L.fillB, track: L.track },
    { t: 'gap' },
    ...medals.map((left): Row => ({ t: 'line', left })),
  ] })
  if (m.goals.length) goals(blocks, L, m.goals, inner)
  return { sig: sigOf(blocks), cols, blocks }
}

/** One 実績 view (概要 / 進行中 / 特別 / 解除済み) as a card under its heading. */
export function achViewCards(m: AchViewModel, cols: number): CardsProps {
  const L = LOOKS[m.theme], inner = innerOf(cols)
  const mark = (tier: number, done: boolean): Span => tier === 0
    ? sp(done ? '◆' : '◇', done ? L.accent : L.sub)
    : sp(done ? '●' : '○', MEDAL_COLORS[tier - 1])
  const rows: Row[] = []
  if (!m.rows.length) rows.push({ t: 'line', left: [sp(m.empty, L.sub)] })
  else if (m.view === 'special') {
    rows.push({ t: 'tiles', w: inner, items: m.rows.map((r) => ({ text: `${r.done ? '◆' : '◇'} ${r.name}`, on: r.done })), on: L.accent, off: L.rule, ground: tint(L) })
  } else {
    m.rows.forEach((r, i) => {
      if (m.view === 'progress') {
        if (i) rows.push({ t: 'gap' })
        rows.push({ t: 'line', left: [mark(r.tier, false), sp(` ${cut(r.name, inner - width(r.text ?? '') - 3)}`, L.text, true)], right: [sp(r.text ?? '', L.sub, false, true)] })
        rows.push({ t: 'bar', w: inner, value: r.value ?? 0, max: r.max ?? 1, from: L.fillB, to: L.fillB, track: L.track })
      } else {
        const right = m.view === 'overview' ? r.day ?? '' : r.tier ? MEDAL_NAMES[r.tier - 1] : '特別'
        rows.push({
          t: 'line', left: [mark(r.tier, r.done), sp(` ${cut(r.name, inner - width(right) - 5)}`, r.done ? L.text : L.sub, r.done)],
          ...(right ? { right: [m.view === 'overview' ? sp(right, L.accent, true) : sp(right, r.tier ? MEDAL_COLORS[r.tier - 1] : L.accent, true)] } : {}),
        })
      }
    })
  }
  const name = m.view === 'special' ? 'gem' : m.view === 'progress' ? 'sun' : m.view === 'done' ? 'heart' : 'scroll'
  const blocks: Block[] = []
  heading(blocks, L, name, m.title, inner)
  blocks.push({ t: 'card', key: `view-${m.view}`, bg: L.card, ...frame(L), rows })
  return { sig: sigOf(blocks), cols, blocks }
}

/** A short hash of the blocks: what the Client compares to know the cards changed (the moving scene left out). */
function sigOf(blocks: unknown[]): string {
  const s = JSON.stringify(blocks)
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return (h >>> 0).toString(36)
}

/** The text a reader (and a test) gets for the cards: every line, left then right. */
export function cardsText(p: CardsProps): string[] {
  const out: string[] = []
  const rowText = (r: Row) => {
    if (r.t === 'line') out.push([...r.left, ...(r.right ?? [])].map((s) => s.text).join('').trim())
    else if (r.t === 'cols') r.parts.forEach((p) => p.rows.forEach(rowText))
    else if (r.t === 'tiles') r.items.forEach((x) => out.push(x.text))
  }
  for (const b of p.blocks) b.t === 'heading' ? out.push(b.text) : b.rows.forEach(rowText)
  return out.filter(Boolean)
}

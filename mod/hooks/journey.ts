/**
 * pixelband クエスト: each player's journey (docs/JOURNEY.md, W2-a).
 *
 * Pure: no `$`, no clock, no `Math.random`, no drawing. The world seed is made once from a time and a session id
 * passed in; every story part (world name, origin, party, regions, item names, which item a drop gives, rare foes,
 * idle events) is picked from the seed + a tag + numbers, so the same seed is the same world.
 *
 * Fairness (JOURNEY §0, §3): the seed changes what things are, never how fast anyone moves. EXP, level and chapter
 * never read the seed. Drops land on a fixed beat for everyone: the deck position moves 4 a finished turn (1 past the
 * daily target), and every 32 is a drop, so every 8th finished turn under the target, every 32nd past it. Which item
 * comes is a seeded order of the chapter's items with the unowned ones first, so N drops in a chapter always own
 * min(N, 4) items. Rare foes and idle events are decks of 50 and 12 turns with the hit at a seeded place.
 */
import { chapterOf, DAY_TARGET, levelOf, type GameState } from './game'
import { ITEM_PARTS } from './texts'

// ---- tables ------------------------------------------------------------------------------------

export interface Region { id: string; name: string }

export const ORIGINS = [
  { id: 'smith', name: '鍛冶屋の子' },
  { id: 'bard', name: '旅の吟遊詩人' },
  { id: 'squire', name: '元見習い騎士' },
  { id: 'hermit', name: '森の隠者' },
  { id: 'sailor', name: '港の水夫' },
]

/** In table order; the first three are the ones that join in chapters 1–3 (RELEASES §2.6 W2-b), in a seeded order. */
export const COMPANIONS = [
  { id: 'mage', name: '魔法使い', names: ['リリカ', 'ミルテ', 'セレス', 'ノエル', 'ルゥ'] },
  { id: 'priest', name: '僧侶', names: ['アメリ', 'シオン', 'フィオナ', 'エルザ', 'マリエ'] },
  { id: 'warrior', name: '戦士', names: ['ガルド', 'ブラム', 'ドルフ', 'レオン', 'ザック'] },
  { id: 'archer', name: '弓使い', names: ['ユーリ', 'ティア', 'ロビン', 'カイ', 'ネネ'] },
  { id: 'dancer', name: '踊り子', names: ['ララ', 'ミーナ', 'サラ', 'ベル', 'ニナ'] },
  { id: 'dragoon', name: '竜騎士', names: ['ジーク', 'ヴァル', 'リュウ', 'アッシュ', 'カイン'] },
  { id: 'sage', name: '賢者', names: ['オーリン', 'メル', 'ソフィ', 'イリス', 'バルド'] },
]
const FIRST_JOINERS = 3

/** Part 1, two regions a chapter (the first is WORLD-MAP §2's). Add regions only at the end of a chapter's list. */
export const REGIONS: Region[][] = [
  [{ id: 'meadow', name: '始まりの街と草原' }, { id: 'windhill', name: '風車の丘' }],
  [{ id: 'whisperwood', name: 'ささやきの森' }, { id: 'mistmarsh', name: '霧の沼' }],
  [{ id: 'snowpass', name: '雪原の峠' }, { id: 'icelake', name: '氷の湖' }],
  [{ id: 'ruins', name: '砂漠の遺跡' }, { id: 'oasis', name: '蜃気楼のオアシス' }],
  [{ id: 'seacave', name: '海辺の洞窟' }, { id: 'coralbay', name: '珊瑚の入り江' }],
  [{ id: 'volcano', name: '火山' }, { id: 'ashfield', name: '灰の荒野' }],
  [{ id: 'mistmoor', name: '霧の湿原' }, { id: 'deadwood', name: '枯れ木の谷' }],
  [{ id: 'loopcastle', name: '無限ループ城' }, { id: 'mirrorhall', name: '鏡の回廊' }],
]

/** A chapter's material (the same for everyone, JOURNEY §2.5) and the epithets: one source, texts.ts ITEM_PARTS. */
const { materials: MATERIALS, epithets: EPITHETS, rareEpithets: RARE_EPITHETS } = ITEM_PARTS
/** A chapter's items: common sword and shield, rare sword and shield. */
const CARDS = [
  { kind: 'sword', rare: false }, { kind: 'shield', rare: false }, { kind: 'sword', rare: true }, { kind: 'shield', rare: true },
] as const

export const IDLE_EVENTS = [
  { id: 'merchant', name: '行商人' }, { id: 'traveler', name: '旅人' }, { id: 'fairy', name: '妖精' },
  { id: 'star', name: '流れ星' }, { id: 'cat', name: '迷い猫' }, { id: 'letter', name: '風の手紙' },
]

const WORLD_A = ['霧の', '星降る', '風の', '月影の', '花咲く', '黄昏の', '琥珀の', '蒼の']
const WORLD_B = ['群島', '高原', '王国', '谷', '大河', '森', '砂丘', '湖']

// ---- decks -------------------------------------------------------------------------------------

const STEP = 4 // deck points a finished turn under the daily target (1 past it)
const DROP_EVERY = 8 * STEP
const RARE_EVERY = 50 * STEP
const IDLE_EVERY = 12 * STEP

// ---- seeded picks ------------------------------------------------------------------------------

const fmix = (h: number) => {
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}
const fnv = (s: string) => {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return h >>> 0
}

/** A number in [0, 1) from the seed, a use and its numbers: the only source of variety. */
export function rand(seed: number, use: string, ...n: number[]): number {
  let h = fmix(seed ^ fnv(use))
  for (const x of n) h = fmix(h ^ Math.imul(x + 1, 0x9e3779b1))
  return h / 4_294_967_296
}

const pick = (len: number, seed: number, use: string, ...n: number[]) => Math.floor(rand(seed, use, ...n) * len)

function shuffled<T>(xs: readonly T[], seed: number, use: string, ...n: number[]): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = pick(i + 1, seed, use, ...n, i)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** The world seed from when the first adventure starts and its session (never 0). */
export function makeSeed(now: number, sessionId: string): number {
  const lo = now >>> 0, hi = Math.floor(now / 4_294_967_296) >>> 0
  return fmix(fnv(sessionId) ^ fmix(lo ^ fmix(hi))) || 1
}

// ---- the world ---------------------------------------------------------------------------------

/** 「霧の群島の世界 #7F3A」 */
export function worldName(seed: number): string {
  const mark = (fmix(seed ^ 0x5eed) & 0xffff).toString(16).toUpperCase().padStart(4, '0')
  return `${WORLD_A[pick(WORLD_A.length, seed, 'world-a')]}${WORLD_B[pick(WORLD_B.length, seed, 'world-b')]}の世界 #${mark}`
}

const validOrder = (p: number[]) => p.length === COMPANIONS.length && new Set(p).size === p.length && p.every((i) => i < p.length)

function partyOrderOf(seed: number): number[] {
  const all = COMPANIONS.map((_, i) => i)
  return [
    ...shuffled(all.slice(0, FIRST_JOINERS), seed, 'party-first'),
    ...shuffled(all.slice(FIRST_JOINERS), seed, 'party-rest'),
  ]
}

/** The companions in the order they join, with this world's names. */
export function party(s: GameState): { id: string; cls: string; name: string }[] {
  return s.partyOrder.map((i) => {
    const c = COMPANIONS[i]
    return { id: c.id, cls: c.name, name: c.names[pick(c.names.length, s.seed, 'name', i)] }
  })
}

/** The companions with the hero now: one a chapter boss of chapters 1–3 (a gate passed), in the order they joined. */
export function joined(s: GameState): { id: string; cls: string; name: string }[] {
  return party(s).slice(0, Math.min(FIRST_JOINERS, chapterOf(levelOf(s.exp)) - 1))
}

/** The region of a chapter: the saved one, else the one the seed would choose now. */
export function regionOf(s: GameState, chapter: number, regions = REGIONS): Region {
  const rs = regions[Math.min(regions.length, Math.max(1, chapter)) - 1]
  const saved = s.route[chapter - 1]
  return rs[(saved ?? pick(rs.length, s.seed, 'region', chapter)) % rs.length]
}

const chapterNow = (s: GameState) => chapterOf(levelOf(s.exp))

/** Save a region for every chapter entered so far that has none (saved ones never change). */
function fillRoute(s: GameState, regions: Region[][]): { route: number[]; entered: number[] } {
  const route = [...s.route]
  const entered: number[] = []
  const upTo = Math.min(chapterNow(s), regions.length)
  for (let c = route.length + 1; c <= upTo; c++) {
    route.push(pick(regions[c - 1].length, s.seed, 'region', c))
    entered.push(c)
  }
  return { route, entered }
}

/**
 * Give a save its world if it has none: the seed (once, from `now` and `sessionId`), origin, party order, and the
 * regions of the chapters it has entered. A save that already has them comes back unchanged.
 */
export function ensureWorld(s: GameState, now: number, sessionId: string, regions = REGIONS): GameState {
  const seed = s.seed || makeSeed(now, sessionId)
  const w: GameState = { ...s, seed }
  if (w.origin < 0 || w.origin >= ORIGINS.length) w.origin = pick(ORIGINS.length, seed, 'origin')
  if (!validOrder(w.partyOrder)) w.partyOrder = partyOrderOf(seed)
  const { route, entered } = fillRoute(w, regions)
  if (entered.length) w.route = route
  const same = w.seed === s.seed && w.origin === s.origin && w.partyOrder === s.partyOrder && w.route === s.route
  return same ? s : w
}

// ---- items -------------------------------------------------------------------------------------

export type GearShape = keyof typeof ITEM_PARTS.nouns
export interface Item {
  chapter: number; kind: 'sword' | 'shield'; rare: boolean; name: string; dup: boolean
  /** Its gear sprite's shape (sprites.ts; a rare one is drawn with the `Rare` form). */
  shape: GearShape
}

/** The shape a chapter's sword or shield takes (ART-PIPELINE §4): short sword and small shield first, bigger later. */
export function gearShape(kind: 'sword' | 'shield', chapter: number): GearShape {
  if (kind === 'shield') return chapter >= 4 ? 'shield' : 'shieldSmall'
  return chapter >= 5 ? 'swordGreat' : chapter >= 2 ? 'sword' : 'swordShort'
}

/** The `n`-th item (from 0) a drop gives in `chapter`: a seeded order of its 4 items, so the unowned come first. */
export function itemOf(seed: number, chapter: number, n: number): Item {
  const round = Math.floor(n / CARDS.length)
  const card = shuffled(CARDS, seed, 'items', chapter, round)[n % CARDS.length]
  const eps = card.rare ? RARE_EPITHETS : EPITHETS
  const ep = eps[pick(eps.length, seed, 'epithet', chapter, CARDS.indexOf(card))]
  const material = MATERIALS[Math.min(MATERIALS.length, Math.max(1, chapter)) - 1]
  const shape = gearShape(card.kind, chapter)
  return { chapter, kind: card.kind, rare: card.rare, name: `${ep}${material}${ITEM_PARTS.nouns[shape]}`, dup: round > 0, shape }
}

/** Whether `a` is better gear than `b` (GAME-DESIGN §7.1): a later chapter, then rare over common. */
export const better = (a: Item, b: Item | null) => !b || a.chapter > b.chapter || (a.chapter === b.chapter && a.rare && !b.rare)

/** What the hero wears: the best owned sword and shield (auto-equip; nothing is chosen by hand in v0.7.0). */
export function equipped(s: GameState): { sword: Item | null; shield: Item | null } {
  const out: { sword: Item | null; shield: Item | null } = { sword: null, shield: null }
  for (const it of ownedItems(s)) if (better(it, out[it.kind])) out[it.kind] = it
  return out
}

/** Every item owned, chapter by chapter, in the order found. */
export function ownedItems(s: GameState): Item[] {
  return s.decks.items.flatMap((n, c) => Array.from({ length: Math.min(n, CARDS.length) }, (_, k) => itemOf(s.seed, c + 1, k)))
}

export function ownedCount(s: GameState): number {
  return s.decks.items.reduce((a, n) => a + Math.min(n, CARDS.length), 0)
}

// ---- a turn ------------------------------------------------------------------------------------

export type JourneyEvent =
  | { k: 'region'; chapter: number; region: string }
  | { k: 'drop'; item: Item }
  | { k: 'join'; chapter: number; companion: { id: string; cls: string; name: string } }
  | { k: 'rare'; chapter: number }
  | { k: 'idle'; event: string }

/** Hits of a deck of `every` points with one hit at a seeded place in each round, for a move from `a` to `b`. */
function seededHits(seed: number, use: string, every: number, a: number, b: number): number[] {
  const hits: number[] = []
  for (let r = Math.floor(a / every); r * every < b; r++) {
    const at = r * every + STEP * (1 + pick(every / STEP, seed, use, r))
    if (a < at && at <= b) hits.push(r)
  }
  return hits
}

/**
 * After `applyTurn` took `before` to `after`: a companion joins for each chapter 1–3 boss that fell, the regions of
 * chapters just entered are saved, and on a finished turn the decks move (drop, rare foe, idle event). Needs a world
 * (`ensureWorld`) first.
 */
export function stepJourney(before: GameState, after: GameState, regions = REGIONS): { state: GameState; events: JourneyEvent[] } {
  if (!after.seed) throw new Error('journey: no world yet (call ensureWorld first)')
  const s: GameState = { ...after, decks: { ...after.decks, items: [...after.decks.items] } }
  const events: JourneyEvent[] = []

  const from = chapterNow(before), to = chapterNow(s), all = party(s)
  for (let c = from; c < to && c <= FIRST_JOINERS; c++) events.push({ k: 'join', chapter: c, companion: all[c - 1] })
  const { route, entered } = fillRoute(s, regions)
  if (entered.length) s.route = route
  for (const c of entered) events.push({ k: 'region', chapter: c, region: regionOf(s, c, regions).id })

  if (after.n.turns <= before.n.turns) return { state: s, events }
  const dayExp = after.day === before.day ? before.dayExp : 0
  const a = s.decks.pts
  const b = a + (dayExp >= DAY_TARGET ? 1 : STEP)
  s.decks.pts = b

  const chapter = chapterNow(s)
  for (let d = Math.floor(a / DROP_EVERY); d < Math.floor(b / DROP_EVERY); d++) {
    while (s.decks.items.length < chapter) s.decks.items.push(0)
    events.push({ k: 'drop', item: itemOf(s.seed, chapter, s.decks.items[chapter - 1]++) })
  }
  if (seededHits(s.seed, 'rare', RARE_EVERY, a, b).length) events.push({ k: 'rare', chapter }) // at most one a turn
  for (const r of seededHits(s.seed, 'idle', IDLE_EVERY, a, b)) {
    const round = Math.floor(r / IDLE_EVENTS.length)
    events.push({ k: 'idle', event: shuffled(IDLE_EVENTS, s.seed, 'idle-kind', round)[r % IDLE_EVENTS.length].id })
  }
  return { state: s, events }
}

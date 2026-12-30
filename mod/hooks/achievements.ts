/**
 * pixelband クエスト: achievements (docs/ACHIEVEMENTS.md §3–7, §12 thresholds).
 *
 * Pure: no `$`, no clock, no drawing, no import from the game. The hooks module turns hooks and game
 * outcomes into one `AchInput` (a finished turn, a session, a plan step, or a single user action) and
 * `applyAch` returns the next saved `ach` state plus the entries it unlocked.
 *
 * - The catalog is data: 16 tracks × 5 tiers + 20 specials. Ids never change, and the order of
 *   `TRACKS` and `SPECIALS` is append-only, because an entry's place is its bit in `done`.
 * - Each event kind is indexed to the tracks and specials it can move; a track only checks its next
 *   locked tier and climbs while the value holds (9 → 250 unlocks I, II, III once each).
 * - Availability is per tier and per version; `planned` never unlocks and never shows.
 * - Unlocks return data only. They never become events, EXP or drops. Two entries look at other
 *   entries (`cosmetics_unlocked`, `first_legendary_achievement`): they run once after an input's
 *   unlocks and look only at entries that are not themselves derived, so nothing can chain.
 * - Inputs carrying a turn, session or task id are dropped when that id is among the last 32 seen.
 */

// ---- catalog -----------------------------------------------------------------------------------

/** The version a tier becomes reachable in (major.minor), or never yet. */
export type Avail = '0.7' | '0.8' | '0.9' | 'planned'

/** Cosmetic only: a badge, or a title / colour / frame / aura. */
export type Reward = 'badge' | `${'title' | 'cape' | 'fire' | 'bar' | 'frame' | 'aura'}:${string}`

export type CounterKey =
  | 'turns' | 'days' | 'weeks' | 'sessions' | 'foes' | 'bosses' | 'steps' | 'chests' | 'quests' | 'partyTurns' | 'workMin'
export type HighKey = 'level' | 'bestiary' | 'equipment' | 'scenes'
/** `c.*` running totals, `hi.*` highest reached, `cosmetics` derived from unlocked rewards. */
export type Metric = `c.${CounterKey}` | `hi.${HighKey}` | 'cosmetics'

export type Rarity = 'common' | 'rare' | 'legendary'

/** What the engine is fed. Work events come from hooks, game events from the game's own draws. */
export type AchEvent =
  // work
  | { k: 'turnCompleted'; durationMs: number; party?: number } // a main-loop turn that answered; party = companions now
  | { k: 'dayActive'; day: string } // the game day ('YYYY-MM-DD', turns at 05:00) of a finished turn
  | { k: 'sessionCounted' } // a session with at least one finished turn
  | { k: 'stepCompleted' } // a plan step done (勇者のクエスト)
  // game
  | { k: 'foesDefeated'; n: number }
  | { k: 'bossDefeated'; boss: 'chapter' | 'mid'; rematch?: boolean }
  | { k: 'chestOpened' }
  | { k: 'itemFound'; rarity: Rarity; kinds: number } // kinds = distinct equipment seen so far
  | { k: 'bestiaryAdded'; kinds: number; rare?: boolean } // kinds = distinct bestiary entries so far
  | { k: 'companionJoined'; party: number }
  | { k: 'chapterOpened'; chapter: number }
  | { k: 'knockedDown' }
  | { k: 'recovered' }
  | { k: 'campReturned'; afterBoss: boolean }
  | { k: 'levelReached'; level: number }
  | { k: 'sceneSeen'; kinds: number; night?: boolean; seasons?: number } // kinds = distinct chapter scenes seen
  | { k: 'petJoined' }
  | { k: 'rareEncounter' }
  | { k: 'merchantVisited' }
  // the user's own optional actions
  | { k: 'cosmeticChanged' }
  | { k: 'titleEquipped' }
  | { k: 'cardExported' }

export type AchKind = AchEvent['k']

export interface TrackDef {
  id: string
  name: string
  metric: Metric
  on: AchKind[] // event kinds that can move the metric (none for the derived `cosmetics`)
  tiers: [number, number, number, number, number]
  avail: [Avail, Avail, Avail, Avail, Avail]
  reward: [Reward, Reward, Reward, Reward, Reward]
}

export interface SpecialDef {
  id: string
  name: string
  on: AchKind | 'anyLegendary' // 'anyLegendary' = derived: some non-derived track reached tier V
  when?: (e: AchEvent) => boolean
  avail: Avail
  reward: Reward
}

const ALL07: TrackDef['avail'] = ['0.7', '0.7', '0.7', '0.7', '0.7']
const ALL08: TrackDef['avail'] = ['0.8', '0.8', '0.8', '0.8', '0.8']
const NEVER: TrackDef['avail'] = ['planned', 'planned', 'planned', 'planned', 'planned']

export const TRACKS: TrackDef[] = [
  // A. 作業の実績
  { id: 'turns_completed', name: '冒険の足跡', metric: 'c.turns', on: ['turnCompleted'],
    tiers: [10, 50, 200, 1000, 5000], avail: ALL07, reward: ['badge', 'badge', 'title:旅慣れた足', 'cape:sky', 'frame:gold'] },
  { id: 'active_days', name: '継続する探求者', metric: 'c.days', on: ['dayActive'],
    tiers: [3, 10, 30, 100, 365], avail: ALL07, reward: ['badge', 'badge', 'title:日々の探求者', 'fire:amber', 'frame:dawn'] },
  { id: 'sessions', name: '百戦錬磨', metric: 'c.sessions', on: ['sessionCounted'],
    tiers: [5, 25, 100, 500, 2000], avail: ALL08, reward: ['badge', 'badge', 'title:百戦の勇士', 'bar:crimson', 'frame:silver'] },
  // hours, kept in minutes (1 / 10 / 50 / 250 / 1,000 h); planned until permission waits can be taken out (§11-3)
  { id: 'active_work_hours', name: '長旅の記録', metric: 'c.workMin', on: ['turnCompleted'],
    tiers: [60, 600, 3000, 15000, 60000], avail: NEVER, reward: ['badge', 'badge', 'title:長旅の語り部', 'cape:moss', 'frame:compass'] },
  { id: 'qualifying_weeks', name: '積み重ねる力', metric: 'c.weeks', on: ['dayActive'],
    tiers: [1, 4, 12, 26, 52], avail: ALL07, reward: ['badge', 'badge', 'title:積み重ねる者', 'fire:jade', 'frame:ember'] },
  // B. 冒険の実績
  { id: 'monsters_defeated', name: 'モンスターハンター', metric: 'c.foes', on: ['foesDefeated'],
    tiers: [10, 200, 1000, 5000, 20000], avail: ALL07, reward: ['badge', 'badge', 'title:魔物狩り', 'cape:crimson', 'aura:blade'] },
  { id: 'bosses_defeated', name: 'ボススレイヤー', metric: 'c.bosses', on: ['bossDefeated'],
    tiers: [1, 5, 20, 75, 300], avail: ALL07, reward: ['badge', 'badge', 'title:ボス殺し', 'bar:violet', 'aura:crown'] },
  { id: 'exploration_steps', name: '未知への一歩', metric: 'c.steps', on: ['turnCompleted'],
    tiers: [50, 250, 1000, 5000, 20000], avail: ALL07, reward: ['badge', 'badge', 'title:未踏の先へ', 'cape:dusk', 'frame:map'] },
  { id: 'player_level', name: '熟練の勇者', metric: 'hi.level', on: ['levelReached'],
    tiers: [10, 50, 150, 300, 500], avail: ALL07, reward: ['badge', 'badge', 'title:熟練の勇者', 'cape:aurora', 'frame:star'] },
  { id: 'quests_completed', name: 'クエストマスター', metric: 'c.quests', on: ['stepCompleted'],
    tiers: [5, 25, 100, 400, 1500], avail: ALL08, reward: ['badge', 'badge', 'title:依頼の達人', 'bar:teal', 'frame:scroll'] },
  { id: 'chests_opened', name: '宝探しの達人', metric: 'c.chests', on: ['chestOpened'],
    tiers: [5, 25, 100, 500, 2000], avail: ALL07, reward: ['badge', 'badge', 'title:宝探し', 'fire:gold', 'frame:treasure'] },
  // C. コレクションの実績 (never more than the content there is)
  { id: 'bestiary_unique', name: '魔物研究家', metric: 'hi.bestiary', on: ['bestiaryAdded'],
    tiers: [10, 40, 90, 140, 190], avail: ['0.8', '0.8', '0.8', '0.8', '0.9'],
    reward: ['badge', 'badge', 'title:魔物研究家', 'cape:forest', 'frame:tome'] },
  { id: 'equipment_unique', name: '武具収集家', metric: 'hi.equipment', on: ['itemFound'],
    tiers: [5, 20, 40, 65, 89], avail: ['0.7', '0.8', '0.8', '0.8', '0.8'],
    reward: ['badge', 'badge', 'title:武具収集家', 'bar:steel', 'frame:armory'] },
  { id: 'cosmetics_unlocked', name: 'ファッションマスター', metric: 'cosmetics', on: [],
    tiers: [3, 10, 20, 40, 75], avail: ['0.8', '0.8', '0.8', 'planned', 'planned'],
    reward: ['badge', 'badge', 'title:装いの達人', 'cape:rose', 'frame:silk'] },
  // D. 仲間と世界の実績
  { id: 'companion_adventures', name: '絆を結ぶ者', metric: 'c.partyTurns', on: ['turnCompleted'],
    tiers: [5, 25, 100, 500, 2000], avail: ALL07, reward: ['badge', 'badge', 'title:絆を結ぶ者', 'fire:rose', 'aura:bond'] },
  { id: 'scenes_discovered', name: '世界を巡る者', metric: 'hi.scenes', on: ['sceneSeen'],
    tiers: [5, 15, 30, 45, 57], avail: ['0.7', '0.8', '0.8', '0.9', '0.9'],
    reward: ['badge', 'badge', 'title:世界を巡る者', 'cape:sea', 'frame:globe'] },
]

const is = <K extends AchKind>(k: K, f: (e: Extract<AchEvent, { k: K }>) => boolean) =>
  (e: AchEvent) => e.k === k && f(e as Extract<AchEvent, { k: K }>)

export const SPECIALS: SpecialDef[] = [
  { id: 'first_win', name: '初めての勝利', on: 'turnCompleted', avail: '0.7', reward: 'badge' },
  { id: 'first_boss', name: '伝説の始まり', on: 'bossDefeated', when: is('bossDefeated', (e) => e.boss === 'chapter'), avail: '0.7', reward: 'badge' },
  { id: 'first_companion', name: '仲間との出会い', on: 'companionJoined', avail: '0.7', reward: 'badge' },
  { id: 'first_rare_drop', name: '運命の宝箱', on: 'itemFound', when: is('itemFound', (e) => e.rarity !== 'common'), avail: '0.7', reward: 'badge' },
  { id: 'first_legendary_drop', name: '伝説の輝き', on: 'itemFound', when: is('itemFound', (e) => e.rarity === 'legendary'), avail: '0.8', reward: 'badge' },
  { id: 'first_pet', name: '小さな相棒', on: 'petJoined', avail: '0.9', reward: 'badge' },
  { id: 'party_three', name: '冒険団結成', on: 'companionJoined', when: is('companionJoined', (e) => count(e.party) >= 3), avail: '0.7', reward: 'badge' },
  { id: 'first_cosmetic_change', name: '衣装替え', on: 'cosmeticChanged', avail: '0.8', reward: 'badge' },
  { id: 'first_new_chapter', name: '新天地', on: 'chapterOpened', when: is('chapterOpened', (e) => count(e.chapter) >= 2), avail: '0.7', reward: 'badge' },
  { id: 'rare_encounter', name: '隠された道', on: 'rareEncounter', avail: '0.9', reward: 'badge' },
  { id: 'first_merchant', name: '商人との出会い', on: 'merchantVisited', avail: '0.9', reward: 'badge' },
  { id: 'night_scene', name: '夜の旅人', on: 'sceneSeen', when: is('sceneSeen', (e) => e.night === true), avail: '0.9', reward: 'badge' },
  { id: 'four_seasons', name: '季節の旅', on: 'sceneSeen', when: is('sceneSeen', (e) => count(e.seasons) >= 4), avail: '0.9', reward: 'badge' },
  { id: 'boss_rematch', name: '強敵との再戦', on: 'bossDefeated', when: is('bossDefeated', (e) => e.rematch === true), avail: '0.9', reward: 'badge' },
  { id: 'first_recovery', name: '七転び八起き', on: 'recovered', avail: '0.7', reward: 'badge' },
  { id: 'first_card_export', name: '冒険の記憶', on: 'cardExported', avail: '0.9', reward: 'badge' },
  { id: 'first_title_equipped', name: '名誉の称号', on: 'titleEquipped', avail: '0.8', reward: 'badge' },
  { id: 'rare_bestiary', name: '未知の魔物', on: 'bestiaryAdded', when: is('bestiaryAdded', (e) => e.rare === true), avail: '0.8', reward: 'badge' },
  { id: 'first_camp_return', name: '故郷への帰還', on: 'campReturned', when: is('campReturned', (e) => e.afterBoss === true), avail: '0.7', reward: 'badge' },
  { id: 'first_legendary_achievement', name: '最初の伝説', on: 'anyLegendary', avail: '0.7', reward: 'badge' },
]

// ---- compiled engine ---------------------------------------------------------------------------

export const TIER_NAMES = ['Bronze I', 'Silver II', 'Gold III', 'Platinum IV', 'Legendary V'] as const

export interface Entry {
  index: number // the bit in `done`: track t tier k → t * 5 + k; special j → tracks * 5 + j
  id: string // 'turns_completed.1' … '.5', or the special's id
  name: string
  tier: number // 1..5, 0 for a special
  avail: Avail
  reward: Reward
}

export interface Engine {
  tracks: TrackDef[]
  specials: SpecialDef[]
  entries: Entry[]
  bytes: number
  tracksOn: Map<AchKind, number[]>
  specialsOn: Map<AchKind, number[]>
  derivedTracks: number[]
  derivedSpecials: number[]
  cosmeticBits: number[] // non-derived entries whose reward is not a badge
  legendBits: number[] // tier V of non-derived tracks
}

/** Build the index. Throws on a malformed catalog (duplicate ids, a later tier available before an earlier one). */
export function compile(tracks: TrackDef[], specials: SpecialDef[]): Engine {
  const entries: Entry[] = []
  const ids = new Set<string>()
  const add = (e: Entry) => {
    if (ids.has(e.id)) throw new Error(`achievements: duplicate id "${e.id}"`)
    ids.add(e.id)
    entries.push(e)
  }
  const tracksOn = new Map<AchKind, number[]>()
  const specialsOn = new Map<AchKind, number[]>()
  const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => (m.get(k) ?? m.set(k, []).get(k)!).push(v)
  const derivedTracks: number[] = []
  const derivedSpecials: number[] = []
  const cosmeticBits: number[] = []
  const legendBits: number[] = []

  tracks.forEach((t, ti) => {
    for (let k = 1; k < 5; k++) {
      if (rank(t.avail[k]) < rank(t.avail[k - 1])) throw new Error(`achievements: ${t.id} tier ${k + 1} opens before tier ${k}`)
      if (t.tiers[k] <= t.tiers[k - 1]) throw new Error(`achievements: ${t.id} tiers must rise`)
    }
    const derived = t.metric === 'cosmetics'
    if (derived) derivedTracks.push(ti)
    else {
      for (const k of t.on) push(tracksOn, k, ti)
      legendBits.push(ti * 5 + 4)
    }
    t.tiers.forEach((_, k) => {
      const index = ti * 5 + k
      add({ index, id: `${t.id}.${k + 1}`, name: t.name, tier: k + 1, avail: t.avail[k], reward: t.reward[k] })
      if (!derived && t.reward[k] !== 'badge') cosmeticBits.push(index)
    })
  })
  specials.forEach((sp, j) => {
    const index = tracks.length * 5 + j
    add({ index, id: sp.id, name: sp.name, tier: 0, avail: sp.avail, reward: sp.reward })
    if (sp.on === 'anyLegendary') derivedSpecials.push(j)
    else {
      push(specialsOn, sp.on, j)
      if (sp.reward !== 'badge') cosmeticBits.push(index)
    }
  })
  return {
    tracks, specials, entries, bytes: Math.max(16, Math.ceil(entries.length / 8)),
    tracksOn, specialsOn, derivedTracks, derivedSpecials, cosmeticBits, legendBits,
  }
}

export const ENGINE = compile(TRACKS, SPECIALS)

// ---- versions ----------------------------------------------------------------------------------

function rank(a: Avail | string): number {
  if (a === 'planned') return Infinity
  const m = /^(\d+)\.(\d+)/.exec(a)
  if (!m) throw new Error(`achievements: bad version "${a}"`)
  return Number(m[1]) * 1000 + Number(m[2])
}

/** Is a tier with `avail` reachable in mod `version` ('0.7.0', '0.8', …)? */
export function isOpen(avail: Avail, version: string): boolean {
  return rank(avail) <= rank(version)
}

/** The entries reachable in `version` (what the 冒険の書 may show). */
export function availableEntries(version: string, eng: Engine = ENGINE): Entry[] {
  return eng.entries.filter((e) => isOpen(e.avail, version))
}

// ---- state -------------------------------------------------------------------------------------

/** ACHIEVEMENTS.md §7: the `ach` field of the `game` key. `hi` adds the collection high-water marks. */
export interface AchState {
  c: Record<CounterKey, number>
  hi: Record<HighKey, number>
  done: string // base64 bitset of unlocked entries (index → bit)
  recent: [number, string][] // [entry index, game day], newest last, at most RECENT
  day: { last: string; week: string; weekDays: number }
  seenIds: { turn: string[]; session: string[]; task: string[] }
}

export const RECENT = 8
export const SEEN_IDS = 32

const COUNTERS: readonly CounterKey[] = ['turns', 'days', 'weeks', 'sessions', 'foes', 'bosses', 'steps', 'chests', 'quests', 'partyTurns', 'workMin']
const HIGHS: readonly HighKey[] = ['level', 'bestiary', 'equipment', 'scenes']
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

const zeros = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>

export function newAch(): AchState {
  return {
    c: zeros(COUNTERS), hi: { ...zeros(HIGHS), level: 1 }, done: '', recent: [],
    day: { last: '', week: '', weekDays: 0 }, seenIds: { turn: [], session: [], task: [] },
  }
}

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {})
const num = (x: unknown, d = 0) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : d)
const str = (x: unknown) => (typeof x === 'string' ? x : '')
const strs = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string').slice(-SEEN_IDS) : [])
const count = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.floor(x) : 0)

/** Read a stored `ach` value: anything missing or unreadable takes its default; `done` is kept as it is. */
export function loadAch(raw: unknown): AchState {
  const o = obj(raw)
  const c = obj(o.c)
  const hi = obj(o.hi)
  const d = obj(o.day)
  const ids = obj(o.seenIds)
  return {
    c: Object.fromEntries(COUNTERS.map((k) => [k, num(c[k])])) as AchState['c'],
    hi: Object.fromEntries(HIGHS.map((k) => [k, num(hi[k], k === 'level' ? 1 : 0)])) as AchState['hi'],
    done: str(o.done),
    recent: Array.isArray(o.recent)
      ? o.recent.filter((r): r is [number, string] => Array.isArray(r) && typeof r[0] === 'number' && typeof r[1] === 'string').slice(-RECENT)
      : [],
    day: { last: DAY_RE.test(str(d.last)) ? str(d.last) : '', week: str(d.week), weekDays: num(d.weekDays) },
    seenIds: { turn: strs(ids.turn), session: strs(ids.session), task: strs(ids.task) },
  }
}

// ---- the bitset (base64, no padding) -----------------------------------------------------------

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** Decode `done`. A character that is not base64 reads as zero bits and keeps the rest in place;
 *  bits past `bytes` (from a newer catalog) are kept. */
export function decodeBits(s: string, bytes: number): Uint8Array {
  const out = new Uint8Array(Math.max(bytes, Math.floor((s.length * 6) / 8)))
  let acc = 0, nb = 0, o = 0
  for (const ch of s) {
    if (ch === '=') break
    const v = B64.indexOf(ch)
    acc = ((acc << 6) | (v < 0 ? 0 : v)) & 0xffff
    nb += 6
    if (nb >= 8) {
      nb -= 8
      out[o++] = (acc >> nb) & 255
    }
  }
  return out
}

export function encodeBits(b: Uint8Array): string {
  let s = ''
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0)
    const chars = i + 1 >= b.length ? 2 : i + 2 >= b.length ? 3 : 4
    for (let c = 0; c < chars; c++) s += B64[(n >> (18 - 6 * c)) & 63]
  }
  return s
}

const has = (b: Uint8Array, i: number) => (b[i >> 3] & (1 << (i & 7))) !== 0
const set = (b: Uint8Array, i: number) => { b[i >> 3] |= 1 << (i & 7) }

/** Has entry `id` been unlocked? */
export function isDone(state: AchState, id: string, eng: Engine = ENGINE): boolean {
  const e = eng.entries.find((x) => x.id === id)
  if (!e) throw new Error(`achievements: unknown id "${id}"`)
  return has(decodeBits(state.done, eng.bytes), e.index)
}

export function doneEntries(state: AchState, eng: Engine = ENGINE): Entry[] {
  const b = decodeBits(state.done, eng.bytes)
  return eng.entries.filter((e) => has(b, e.index))
}

// ---- days and weeks ----------------------------------------------------------------------------

/** ISO week of a 'YYYY-MM-DD' day, as 'YYYY-Www'. */
export function isoWeek(day: string): string {
  const t = Date.parse(day + 'T00:00Z')
  if (!DAY_RE.test(day) || Number.isNaN(t)) throw new Error(`achievements: bad day "${day}"`)
  const dow = (new Date(t).getUTCDay() + 6) % 7 // Monday = 0
  const thu = t + (3 - dow) * 86_400_000
  const y = new Date(thu).getUTCFullYear()
  const wk = 1 + Math.floor((thu - Date.UTC(y, 0, 1)) / (7 * 86_400_000))
  return `${y}-W${String(wk).padStart(2, '0')}`
}

// ---- applying an input -------------------------------------------------------------------------

/** One deduplicated unit of work: everything that came out of one turn, one session or one plan step. */
export interface AchInput {
  turn?: string
  session?: string
  task?: string
  events: AchEvent[]
}

/** Move counters for one event. Only events do this: unlocks never touch `c` or `hi`. */
function reduce(s: AchState, e: AchEvent): void {
  const c = s.c
  switch (e.k) {
    case 'turnCompleted': {
      const ms = count(e.durationMs)
      c.turns++
      c.steps += Math.min(12, Math.floor(ms / 10_000)) // 探索ステップ: one per 10 s, at most 12
      c.workMin = Math.round((c.workMin + Math.min(10, ms / 60_000)) * 100) / 100 // at most 10 min a turn
      if (count(e.party) > 0) c.partyTurns++
      return
    }
    case 'dayActive': {
      const d = s.day
      const wk = isoWeek(e.day) // throws on a malformed day
      if (e.day <= d.last) return // the same day, or a clock that went back: nothing counts, nothing is lost
      c.days++
      if (wk !== d.week) { d.week = wk; d.weekDays = 1 } else d.weekDays++
      if (d.weekDays === 2) c.weeks++
      d.last = e.day
      return
    }
    case 'sessionCounted': c.sessions++; return
    case 'stepCompleted': c.quests++; return
    case 'foesDefeated': c.foes += Math.min(6, count(e.n)); return
    case 'bossDefeated': c.bosses++; return
    case 'chestOpened': c.chests++; return
    case 'itemFound': s.hi.equipment = Math.max(s.hi.equipment, count(e.kinds)); return
    case 'bestiaryAdded': s.hi.bestiary = Math.max(s.hi.bestiary, count(e.kinds)); return
    case 'levelReached': s.hi.level = Math.max(s.hi.level, count(e.level)); return
    case 'sceneSeen': s.hi.scenes = Math.max(s.hi.scenes, count(e.kinds)); return
    default: return // the rest only matter to specials
  }
}

function metric(s: AchState, m: Metric, bits: Uint8Array, eng: Engine): number {
  if (m === 'cosmetics') return eng.cosmeticBits.reduce((n, i) => n + (has(bits, i) ? 1 : 0), 0)
  const [g, k] = m.split('.') as ['c' | 'hi', string]
  return g === 'c' ? s.c[k as CounterKey] : s.hi[k as HighKey]
}

export interface AchResult {
  state: AchState
  unlocked: Entry[] // in unlock order; the band shows one flag (×n) for all of them
}

/**
 * Apply one input. Returns the same state object, untouched, when a carried id was seen before.
 * Throws only on malformed input (a bad `dayActive.day` or `version`).
 */
export function applyAch(state: AchState, input: AchInput, version: string, eng: Engine = ENGINE): AchResult {
  const keys = (['turn', 'session', 'task'] as const).filter((k) => input[k] !== undefined)
  if (keys.some((k) => state.seenIds[k].includes(input[k]!))) return { state, unlocked: [] }

  const s: AchState = {
    c: { ...state.c }, hi: { ...state.hi }, done: state.done, recent: state.recent,
    day: { ...state.day }, seenIds: { ...state.seenIds },
  }
  for (const k of keys) s.seenIds[k] = [...state.seenIds[k], input[k]!].slice(-SEEN_IDS)
  const run = unlocker(s, version, eng)
  for (const e of input.events) {
    reduce(s, e)
    for (const ti of eng.tracksOn.get(e.k) ?? []) run.climb(ti)
    for (const j of eng.specialsOn.get(e.k) ?? []) run.special(j, e)
  }
  return run.finish()
}

/**
 * Re-check every track against the stored values, e.g. after the mod moves to a version that opens
 * more tiers (v0.8.0 opening scenes II–III). Specials need their event and are not re-checked.
 */
export function refreshAch(state: AchState, version: string, eng: Engine = ENGINE): AchResult {
  const run = unlocker({ ...state }, version, eng)
  eng.tracks.forEach((t, ti) => { if (t.metric !== 'cosmetics') run.climb(ti) })
  const r = run.finish()
  return r.unlocked.length ? r : { state, unlocked: [] }
}

/** Unlock bookkeeping for one input: bits are decoded once and encoded once. Mutates only `s.done` / `s.recent`. */
function unlocker(s: AchState, version: string, eng: Engine) {
  const v = rank(version)
  const bits = decodeBits(s.done, eng.bytes)
  const base = eng.tracks.length * 5
  const unlocked: number[] = []
  const unlock = (i: number) => { set(bits, i); unlocked.push(i) }
  // The next locked tier only, climbing while the value holds and the tier is open.
  const climb = (ti: number) => {
    const t = eng.tracks[ti]
    const value = metric(s, t.metric, bits, eng)
    for (let k = 0; k < 5; k++) {
      const i = ti * 5 + k
      if (has(bits, i)) continue
      if (rank(t.avail[k]) > v || value < t.tiers[k]) return
      unlock(i)
    }
  }
  const special = (j: number, e: AchEvent) => {
    const sp = eng.specials[j]
    if (!has(bits, base + j) && rank(sp.avail) <= v && (!sp.when || sp.when(e))) unlock(base + j)
  }
  const finish = (): AchResult => {
    if (!unlocked.length) return { state: s, unlocked: [] }
    // The one closed pass over entries that look at other entries; they read only non-derived bits.
    for (const ti of eng.derivedTracks) climb(ti)
    const legend = eng.legendBits.some((i) => has(bits, i))
    for (const j of eng.derivedSpecials) {
      if (legend && !has(bits, base + j) && rank(eng.specials[j].avail) <= v) unlock(base + j)
    }
    s.done = encodeBits(bits)
    s.recent = [...s.recent, ...unlocked.map((i): [number, string] => [i, s.day.last])].slice(-RECENT)
    return { state: s, unlocked: unlocked.map((i) => eng.entries[i]) }
  }
  return { climb, special, finish }
}

// ---- reading (the 冒険の書; reads only) --------------------------------------------------------

export interface Goal { id: string; name: string; tier: number; value: number; target: number }

/** The closest open next tiers ("もうすぐ届く"). Planned tiers are never shown. */
export function nextGoals(state: AchState, version: string, n = 3, eng: Engine = ENGINE): Goal[] {
  const v = rank(version)
  const bits = decodeBits(state.done, eng.bytes)
  const goals: Goal[] = []
  eng.tracks.forEach((t, ti) => {
    const k = [0, 1, 2, 3, 4].find((k) => !has(bits, ti * 5 + k))
    if (k === undefined || rank(t.avail[k]) > v) return
    goals.push({ id: `${t.id}.${k + 1}`, name: t.name, tier: k + 1, value: metric(state, t.metric, bits, eng), target: t.tiers[k] })
  })
  return goals.sort((a, b) => b.value / b.target - a.value / a.target).slice(0, n)
}

/**
 * pixelband クエスト: progression (docs/GAME-DESIGN.md §4, §13; docs/WORLD-MAP.md §1–2).
 *
 * Pure: no `$`, no clock, no drawing. A finished turn comes in as plain data (`Turn`), and
 * `applyTurn` returns the next saved state plus what happened. Token usage is never read: a turn's
 * EXP comes only from how it ended, how long it ran (capped), and the counted tool successes, plan
 * steps and test runs (each capped). Level, chapter and boss HP are computed from total EXP.
 *
 * EXP is kept in quarters (×0.25 past the daily target), which floats hold exactly.
 */

import { loadAch, newAch, type AchState } from './achievements'

export const DAY_TARGET = 600 // EXP a day before the rest counts a quarter
export const OVER_RATE = 0.25
export const DAY_START_HOUR = 5 // the game day turns at 05:00 local time
export const RESTED_TURNS = 3 // the first finished turns of a day that count double
export const BREAK_MS = 60 * 60_000 // a break this long makes the next finished turn count double
export const LONG_TURN_MS = 120_000 // over this, a finished turn is a mid-boss
export const LEVEL_CAP = 500
/** Part 1 (霧の王国): the level each chapter opens at. */
export const PART1_GATES = [1, 10, 19, 28, 37, 46, 54, 62]
/** Part 2 opens here; the part 1 boss guards it. */
export const PART2_LEVEL = 69

export type TurnReason = 'answer' | 'aborted' | 'error' | 'refusal'

/** One main-loop turn as the hooks module sums it up (W1-b). */
export interface Turn {
  agentId?: string // set for a subagent's turn: those earn nothing
  id?: string // the engine's turn id (with the session's): a turn replayed under the same id counts once in the achievements
  reason: TurnReason
  durationMs: number
  now: number // when the turn ended (ms since the epoch)
  local: string // the local wall clock then, 'YYYY-MM-DDTHH:MM' (see `localStamp`)
  tools: number // successful tool calls
  steps: number // plan steps completed
  tests: number // passing test runs
  kinds?: { edits?: number; reads?: number; runs?: number } // successful calls by kind (stats only)
}

export interface Counts {
  turns: number; edits: number; reads: number; runs: number; tests: number
  recovers: number; steps: number; longTurns: number; days: number; rests: number
}

/** HERO-PANEL §1.3, §5: the new-things dot. A category lights when something new arrives and goes out when its tab
 *  shows. W3-a lights `ach` only (the other tabs come later). */
export interface Unseen { items: boolean; bestiary: boolean; ach: boolean; party: boolean; chapter: boolean }
export const UNSEEN_KEYS = ['items', 'bestiary', 'ach', 'party', 'chapter'] as const

/** The `game` store key, version 1. Changes only add fields; unreadable values load as defaults. */
export interface GameState {
  v: 1
  on: boolean // false: the game is paused (the 設定 tab): turns count nothing, the band plays plain quest
  hud: boolean // the Lv / EXP row above the band while the entry is hidden
  ui: { entry: boolean; journal: boolean } // HERO-PANEL §5: whether the 「冒険の書 ▸」 entry shows above the band; the 冒険の書's look (themes.ts: true = 手帳, else 月夜)
  toast: boolean | null // null = not chosen yet (off)
  exp: number // total EXP
  day: string // the current game day, 'YYYY-MM-DD' ('' before the first turn)
  dayExp: number // EXP earned this game day before the quarter rate (rested doubling included)
  dayTurns: number // finished turns this game day
  lastTurnAt: number // when the last main turn ended (0 = never)
  lastWasError: boolean
  errStreak: number
  n: Counts
  name: string | null
  ach: AchState // achievements.ts (ACHIEVEMENTS §7 + the collection high-water marks); W3-a feeds it
  unseen: Unseen
  // The world (JOURNEY §7, W2-a; journey.ts fills these). Old saves load with no world yet.
  seed: number // the world seed, made once (0 = no world yet)
  origin: number // ORIGINS index (-1 = not chosen yet)
  route: number[] // the region of each chapter entered (route[0] = chapter 1), saved on entering
  decks: { pts: number; items: number[] } // deck position (4 a finished turn, 1 past the daily target); drops per chapter
  partyOrder: number[] // COMPANIONS indices in the order they join
  story: string[] // the latest story lines (up to 4) for the 冒険 tab's 最近: a join, a chest, a chapter opening, a fall (W2-b, W2-c)
  /** W3-c (v0.7.0): 'real' = the real world (every game v0.7.0 makes); 'test' = the α–β test world, kept by the player's
   *  choice; null = a test world nobody has asked about yet (a save from before v0.7.0). Only the player's press in the
   *  冒険の書 replaces a test world (hero.ts). */
  world: World
}

export type World = 'real' | 'test' | null

export type GameEvent =
  | { k: 'levelUp'; from: number; to: number }
  | { k: 'bossDefeated'; chapter: number }
  | { k: 'chapterOpened'; chapter: number }

// ---- level curve -------------------------------------------------------------------------------

/** EXP from `lv` to `lv + 1`. */
export function needFor(lv: number): number {
  return Math.max(10, Math.round(14 * lv ** 0.8))
}

const CUM = (() => {
  const t = [0, 0] // CUM[lv] = total EXP to reach lv
  for (let lv = 1; lv < LEVEL_CAP; lv++) t.push(t[lv] + needFor(lv))
  return t
})()

/** Total EXP at which `lv` is reached (1..LEVEL_CAP). */
export function expAt(lv: number): number {
  return CUM[Math.max(1, Math.min(LEVEL_CAP, Math.floor(lv)))]
}

export function levelOf(exp: number): number {
  let lo = 1, hi = LEVEL_CAP
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (CUM[mid] <= exp) lo = mid
    else hi = mid - 1
  }
  return lo
}

export function chapterOf(level: number): number {
  let ch = 1
  for (let i = 0; i < PART1_GATES.length; i++) if (level >= PART1_GATES[i]) ch = i + 1
  return ch
}

/** The current chapter's boss: its HP is the EXP left to the next gate (0 once past part 1). */
export function bossOf(exp: number): { chapter: number; hp: number; max: number } {
  const chapter = chapterOf(levelOf(exp))
  const from = expAt(PART1_GATES[chapter - 1])
  const to = expAt(PART1_GATES[chapter] ?? PART2_LEVEL)
  return { chapter, hp: Math.max(0, to - exp), max: to - from }
}

// ---- days --------------------------------------------------------------------------------------

/** 'YYYY-MM-DDTHH:MM' local wall clock, from `Date#getTimezoneOffset`'s minutes (JST = -540). */
export function localStamp(now: number, offsetMin: number): string {
  return new Date(now - offsetMin * 60_000).toISOString().slice(0, 16)
}

/** The game day of a local wall-clock stamp: the day turns at 05:00. */
export function gameDay(local: string): string {
  const t = Date.parse(local + 'Z')
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(local) || Number.isNaN(t)) throw new Error(`game: bad local time "${local}"`)
  return new Date(t - DAY_START_HOUR * 3_600_000).toISOString().slice(0, 10)
}

// ---- state -------------------------------------------------------------------------------------

/** A bound on the per-chapter lists a save holds (57 chapters are planned): a broken value cannot grow them. */
const MAX_CHAPTERS = 128

const COUNT_KEYS = ['turns', 'edits', 'reads', 'runs', 'tests', 'recovers', 'steps', 'longTurns', 'days', 'rests'] as const

const noUnseen = (): Unseen => ({ items: false, bestiary: false, ach: false, party: false, chapter: false })
const zeros = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>

export function newGame(): GameState {
  return {
    v: 1, on: true, hud: true, ui: { entry: true, journal: false }, toast: null,
    exp: 0, day: '', dayExp: 0, dayTurns: 0, lastTurnAt: 0, lastWasError: false, errStreak: 0,
    n: zeros(COUNT_KEYS), name: null,
    ach: newAch(), unseen: noUnseen(),
    seed: 0, origin: -1, route: [], decks: { pts: 0, items: [] }, partyOrder: [], story: [], world: 'real',
  }
}

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {})
const num = (x: unknown, d = 0) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : d)
const str = (x: unknown, d = '') => (typeof x === 'string' ? x : d)
const bool = (x: unknown, d: boolean) => (typeof x === 'boolean' ? x : d)
const strs = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : [])
const int = (x: unknown, max: number) => (typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= max ? x : -1)
/** The valid start of a list of small whole numbers (a bad entry ends it, so later entries keep their places). */
const ints = (x: unknown, max: number) => {
  const out: number[] = []
  for (const v of Array.isArray(x) ? x : []) {
    if (int(v, max) < 0) break
    out.push(v as number)
  }
  return out
}
const counts = <K extends string>(x: unknown, keys: readonly K[]) => {
  const o = obj(x)
  return Object.fromEntries(keys.map((k) => [k, num(o[k])])) as Record<K, number>
}

/** Read the stored `game` value: anything missing or unreadable takes its default; unknown fields are kept. A stored
 *  game with no `world` is from before v0.7.0 (the test world); no stored game (or one that is no object) is a new real one. */
export function loadGame(raw: unknown): GameState {
  const o = obj(raw)
  const a = obj(o.ach)
  const toast = o.toast
  return {
    ...o,
    v: 1,
    on: bool(o.on, true),
    hud: bool(o.hud, true),
    ui: { ...obj(o.ui), entry: bool(obj(o.ui).entry, true), journal: bool(obj(o.ui).journal, false) },
    toast: typeof toast === 'boolean' ? toast : null,
    exp: num(o.exp),
    day: /^\d{4}-\d{2}-\d{2}$/.test(str(o.day)) ? str(o.day) : '',
    dayExp: num(o.dayExp),
    dayTurns: num(o.dayTurns),
    lastTurnAt: num(o.lastTurnAt),
    lastWasError: bool(o.lastWasError, false),
    errStreak: num(o.errStreak),
    n: counts(o.n, COUNT_KEYS),
    name: typeof o.name === 'string' ? o.name.slice(0, 12) : null,
    ach: { ...a, ...loadAch(a) }, // unknown fields kept, unlocked bits never dropped
    unseen: (() => {
      const u = obj(o.unseen)
      return Object.fromEntries(UNSEEN_KEYS.map((k) => [k, bool(u[k], false)])) as unknown as Unseen
    })(),
    seed: Math.max(0, int(o.seed, 0xffffffff)),
    origin: int(o.origin, 4),
    route: ints(o.route, 255).slice(0, MAX_CHAPTERS),
    decks: { pts: num(obj(o.decks).pts), items: Array.isArray(obj(o.decks).items) ? (obj(o.decks).items as unknown[]).slice(0, MAX_CHAPTERS).map((n) => Math.floor(num(n))) : [] },
    partyOrder: (() => {
      const p = ints(o.partyOrder, 255)
      return new Set(p).size === p.length ? p : [] // a list with repeats is no order at all
    })(),
    story: strs(o.story).slice(0, 4).map((l) => l.slice(0, 80)),
    world: o.world === 'real' || o.world === 'test' ? o.world : raw && typeof raw === 'object' && !Array.isArray(raw) ? null : 'real',
  }
}

// ---- a turn ------------------------------------------------------------------------------------

const count = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.floor(x) : 0)

/** GAME-DESIGN §4.1 before rested doubling and the daily target. */
export function turnExp(t: Turn, recovering: boolean): number {
  if (t.reason !== 'answer') return 2 // 経験は糧: an error, abort or refusal still earns a little
  const ms = count(t.durationMs)
  return 10
    + Math.min(6, Math.floor(ms / 20_000))
    + Math.min(6, count(t.tools))
    + Math.min(9, 3 * count(t.steps))
    + (count(t.tests) > 0 ? 3 : 0)
    + (recovering ? 5 : 0)
    + (ms > LONG_TURN_MS ? 5 : 0)
}

export function applyTurn(state: GameState, t: Turn): { state: GameState; events: GameEvent[] } {
  if (t.agentId) return { state, events: [] }
  const s: GameState = { ...state, n: { ...state.n } }
  const finished = t.reason === 'answer'

  // The game day: a later day starts fresh; a clock that went back stays on the day it had.
  const day = gameDay(t.local)
  if (day > s.day) {
    s.n.days++
    s.day = day
    s.dayExp = 0
    s.dayTurns = 0
  }

  const started = count(t.now) - count(t.durationMs)
  const afterBreak = s.lastTurnAt > 0 && started - s.lastTurnAt >= BREAK_MS
  const rested = finished && (s.dayTurns < RESTED_TURNS || afterBreak)
  const raw = turnExp(t, s.lastWasError) * (rested ? 2 : 1)
  const under = Math.min(raw, Math.max(0, DAY_TARGET - s.dayExp))
  const gained = under + (raw - under) * OVER_RATE

  const before = levelOf(s.exp)
  s.exp += gained
  s.dayExp += raw
  s.lastTurnAt = count(t.now)

  if (finished) {
    if (s.lastWasError) s.n.recovers++
    s.dayTurns++
    s.lastWasError = false
    s.errStreak = 0
    s.n.turns++
    s.n.steps += count(t.steps)
    if (count(t.tests) > 0) s.n.tests++
    if (count(t.durationMs) > LONG_TURN_MS) s.n.longTurns++
    if (rested) s.n.rests++
    s.n.edits += count(t.kinds?.edits)
    s.n.reads += count(t.kinds?.reads)
    s.n.runs += count(t.kinds?.runs)
  } else {
    s.lastWasError = true
    s.errStreak++
  }

  const after = levelOf(s.exp)
  const events: GameEvent[] = []
  if (after > before) {
    events.push({ k: 'levelUp', from: before, to: after })
    const gates = [...PART1_GATES.slice(1), PART2_LEVEL]
    gates.forEach((g, i) => {
      if (before < g && after >= g) {
        events.push({ k: 'bossDefeated', chapter: i + 1 })
        if (g !== PART2_LEVEL) events.push({ k: 'chapterOpened', chapter: i + 2 })
      }
    })
  }
  return { state: s, events }
}

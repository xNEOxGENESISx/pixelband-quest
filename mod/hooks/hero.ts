/**
 * pixelband クエスト W1-b: the engine's signals → `game.ts`, the saved `game`, and the 冒険の書 (docs/HERO-PANEL.md).
 *
 *   /pixelband game                          open or close the 冒険の書 (the entry above the band does the same)
 *   /pixelband game demo levelup|boss|day|join|drop|chapter3|chapter4|chapter5|chapter6|midboss|down
 *                                            fast-forward on a copy, shown in the pane (and the band); never saved
 *   /pixelband game demo prologue            plays the band's prologue again, its lines in the pane
 *   /pixelband game demo unlock              plays turns on a copy until an achievement unlocks: the band's flag, the dot
 *   /pixelband game toast on|off             level-up toasts (GAME-DESIGN §14.1: this > the first-run pane > userConfig)
 *   /pixelband game reset                    asks in the pane before starting again from Lv 1
 *
 * The record (W3-b, shards.ts): each session writes only its own shard `game:s:<session id>`, one entry per change
 * (`HeroOp`: a turn, a setting, a tab seen, a reset). What the pane and band show is the base `game` plus every shard
 * replayed in time order, so the daily 600 guide, the rested turns and the decks count all sessions together. A
 * failed write stays in memory and goes again at the next change (safety.ts); game-code errors are counted, and the
 * third in a session pauses the game for that session (the band plays plain quest, the 設定 tab says why).
 *
 * What counts (GAME-DESIGN §2, §4.1; PLAN task 17): main-loop turns only (no `agentId`), and only while a surface is
 * attached (`$.session.surfaces()` non-empty, checked at the turn: `isInteractive` is false on desktop). Within a main
 * turn: successful tool calls, plan steps completed (TodoWrite / TaskUpdate / the desktop plan tool), a passing test
 * run, and the recovery after an error turn (in the engine). Token usage is never read.
 *
 * The module may not keep `$`, so register.ts hands each engine call in as a small function (`HeroIo`), the way the
 * band's `Host` works; the functions here that take `$` are the pane's drawing.
 */
import { applyAch, doneEntries, ENGINE, isOpen, nextGoals, type AchEvent, type AchState, type Entry } from './achievements'
import {
  applyTurn, bossOf, DAY_TARGET, expAt, gameDay, LEVEL_CAP, levelOf, loadGame, localStamp, LONG_TURN_MS, needFor, newGame,
  PART1_GATES, PART2_LEVEL, RESTED_TURNS, BREAK_MS, chapterOf, UNSEEN_KEYS, type GameEvent, type GameState, type Turn, type TurnReason,
  type Unseen,
} from './game'
import { ensureWorld, equipped, joined, ORIGINS, ownedCount, REGIONS, regionOf, stepJourney, type Item, type JourneyEvent } from './journey'
import { LANDS } from './lands'
import { foesOf, type GameView, type GearLook, type QuestEvent } from './scenes'
import { flush, forSession, gameOn, newSafety, noteError, notes, queue, type Safety } from './safety'
import {
  BASE_KEY, compact, migrate, needsFold, readStore, readTurn, record, SHARD_PREFIX, shardKey, shown as replayShown, view, withMine,
  type Meta, type Problem, type Rules, type Shard, type ShardStore, type Snapshot,
} from './shards'
import {
  COMPANION_JOINS, FOE_NAMES, ITEM_FOUND, ITEM_PARTS, KNOCKDOWN, MIDBOSS_FALLS, PROLOGUES, RECOVERY, REGION_OPENINGS, START_PANE, WELCOME, WORLD_PANE,
} from './texts'
import * as PART1 from './texts-part1'
import { FILL, splitBar, themeOf, TRACK } from './themes'
import { achSvg, achViewSvg, adventureSvg, type AchModel, type AchViewModel, type AdventureModel } from './panel-svg'
import { makeScene } from './scenes'
import { achCards, achViewCards, adventureCards, type CardsProps } from './cards'
import { SPRITES, type SpriteId } from './sprites'

export const HERO_PANE = 'pixelband-hero'
export const HERO_KEY = 'pb-hero'
export const HERO_CLIENT = 'pb-hero-client'
export const GAME_KEY = 'game'
/** The first-run pane 「冒険をはじめる」 (GAME-DESIGN §14.1, HERO-PANEL §1). */
export const START_PANE_ID = 'pixelband-start'
const LABEL = '冒険の書 ▸'

/** Part 1 (霧の王国), WORLD-MAP §2: each chapter's land and boss. */
export const CHAPTERS: { land: string; boss: string }[] = [
  { land: '始まりの街と草原', boss: 'キングスライム' },
  { land: 'ささやきの森', boss: '大コウモリ' },
  { land: '雪原の峠', boss: '氷の巨人' },
  { land: '砂漠の遺跡', boss: '砂のゴーレム' },
  { land: '海辺の洞窟', boss: 'クラーケン' },
  { land: '火山', boss: '炎竜' },
  { land: '霧の湿原', boss: '霧の魔女' },
  { land: '無限ループ城', boss: '魔王「無限ループ」' },
]

/** The engine calls the hero needs, captured in session.start (a mod may not keep `$`). */
export interface HeroIo {
  now: () => Promise<number>
  /** This session's id: with the time, it makes the world seed on the first counted turn (journey.ts). */
  sessionId: () => Promise<string>
  surfaces: () => Promise<readonly string[]>
  /** `$.store`: the base `game`, every session's shard, the fold's lock. */
  store: ShardStore
  /** Redraws the pane alone: it reads this counter while drawing. */
  bump: () => unknown
  log: (text: string) => unknown
  toast: (text: string) => unknown
  open: () => Promise<unknown>
  close: () => Promise<unknown>
  panes: () => Promise<unknown>
  /** Opens the first-run pane without taking the keyboard; closes it. */
  openStart: () => Promise<unknown>
  closeStart: () => Promise<unknown>
  /** Redraws the band, for the entry's new-things dot (W3-a) and the 設定 tab's entry / HUD. */
  entry: () => unknown
  /** Opens the `/pixelband` menu (the 設定 tab's button). */
  menu: () => Promise<unknown>
  /** Opens the 冒険の書 without taking the keyboard (the world question at a session's start, W3-c). */
  openQuiet: () => Promise<unknown>
  /** The band plays the prologue now (a real world has just begun). */
  prologue: () => unknown
}

interface PlanItem { content: string; status: string }

export interface Hero {
  io: HeroIo | null
  game: GameState
  /** This main turn's signals so far. */
  acc: { tools: number; steps: number; tests: number; edits: number; reads: number; runs: number }
  /** Plan items already counted as done (by text or task id), so a list sent again counts nothing new. */
  planDone: Set<string>
  /** The desktop plan tool's latest list, for `advance` / `done` / `start`, which name no text. */
  plan: PlanItem[]
  /** 'reset' and 'world' are the pane's questions: start again from Lv 1; the real world or the test world (W3-c). */
  mode: 'play' | 'demo' | 'reset' | 'world'
  demo: { state: GameState; note: string; events: Happening[] } | null
  lastToggleAt: number
  /** `userConfig.levelUpToast`, the install-time choice: used only while the saved game has none (`game.toast` null). */
  optToast: boolean
  /** Whether the first-run pane was opened in this session (it opens once a session until a choice is saved). */
  startOpened: boolean
  /** The 冒険の書's tab, and the 実績 tab's view (in memory: the pane opens where it was left this session). */
  tab: HeroTab
  achView: AchView
  /** This session's id: its shard is `game:s:<sid>`. */
  sid: string
  /** This session's shard as last recorded: held until written, and united with the stored one (W3-b). */
  mine: Shard<HeroOp> | null
  /** Safe mode and unwritten saves (safety.ts), for this session. */
  safety: Safety
  /** Entries whose replay failed, already counted as errors this session; problems already logged. */
  failed: Set<string>
  told: Set<string>
  /** Makes the ids of changes that are not turns unique within the session. */
  opNo: number
  /** Changes made while the record could not be read whole: recorded, in order, at the next change that can read it. */
  held: { op: HeroOp; id: string | undefined; at: number }[]
  /** Whether the world question opened the 冒険の書 in this session already (once a session while it waits). */
  worldAsked: boolean
  /**
   * The cards last drawn, still (panel-svg.ts), per card, and when their content changed. The desktop reloads an Svg's
   * image on every draw of the pane, so the open-time motion plays only on the first draw after a change (or an open,
   * a tab or view picked); later draws of the same content get the still, and nothing flickers.
   */
  cards: Record<string, { still: string; at: number }>
  /** The element the pane's focus ring last landed on ('' = none), or null before it took one; see heroFocus. */
  focusAt: string | null
  /** How often the pane was drawn, and how many focus and scroll moves reached it (the 設定 tab's 状態 shows them). */
  draws: { n: number; focus: number; kept: number; scroll: number }
}

export type HeroTab = 'adventure' | 'ach' | 'settings'
export type AchView = 'overview' | 'progress' | 'special' | 'done'

export function newHero(): Hero {
  return {
    io: null, game: newGame(), acc: zeroAcc(), planDone: new Set(), plan: [], mode: 'play', demo: null, lastToggleAt: -Infinity, optToast: false,
    startOpened: false, tab: 'adventure', achView: 'overview', sid: '', mine: null, safety: newSafety(''), failed: new Set(), told: new Set(), opNo: 0,
    held: [], worldAsked: false, cards: {}, focusAt: null, draws: { n: 0, focus: 0, kept: 0, scroll: 0 },
  }
}

const zeroAcc = () => ({ tools: 0, steps: 0, tests: 0, edits: 0, reads: 0, runs: 0 })

function log(hero: Hero, text: string, err?: unknown) {
  try { hero.io?.log(`pixelband quest: ${text}${err ? ` (${(err as any)?.message ?? err})` : ''}`) } catch { /* logging must not break a hook */ }
}

function entryChanged(hero: Hero) {
  try { Promise.resolve(hero.io?.entry()).catch((err) => log(hero, 'entry', err)) } catch (err) { log(hero, 'entry', err) }
}

function redraw(hero: Hero) {
  try { Promise.resolve(hero.io?.bump()).catch((err) => log(hero, 'redraw', err)) } catch (err) { log(hero, 'redraw', err) }
}

/** A button's work, started from `onPress`: whatever it rejects with is logged, never lost. */
function pressed(hero: Hero, where: string, work: () => Promise<unknown>) {
  try { work().catch((err) => log(hero, where, err)) } catch (err) { log(hero, where, err) }
}

// ---- signals (pure) ------------------------------------------------------------------------------

const TEST_RUN = new RegExp([
  String.raw`(^|[\s;&|(/])(pytest|jest|vitest|mocha|rspec|phpunit|ctest|tox|nox)(\s|$)`,
  String.raw`\b(npm|pnpm|yarn|bun|deno|go|cargo|swift|mix|dotnet|make|gradle|\./gradlew|mvn|flutter|dart)\s+(run\s+)?test\b`,
  String.raw`\bnode\s+--test\b`,
  String.raw`\bpython3?\s+-m\s+(pytest|unittest)\b`,
  String.raw`\bplugin\s+test\b`,
].join('|'))

/** Whether a Bash command runs a test suite (GAME-DESIGN §2). `test -f x` and `grep test` are not test runs. */
export function isTestCommand(command: unknown): boolean {
  return typeof command === 'string' && TEST_RUN.test(command)
}

export function toolKind(tool: string): 'edits' | 'reads' | 'runs' | null {
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool)) return 'edits'
  if (/^(Read|Grep|Glob|LS|WebFetch|WebSearch)$/.test(tool)) return 'reads'
  if (tool === 'Bash') return 'runs'
  return null
}

const PLAN_CAP = 500

function markDone(hero: Hero, id: string): number {
  if (!id || hero.planDone.has(id)) return 0
  // Full: forget the oldest (a Set keeps insertion order), so a list sent again still counts nothing new.
  if (hero.planDone.size >= PLAN_CAP) hero.planDone.delete(hero.planDone.values().next().value as string)
  hero.planDone.add(id)
  return 1
}

/**
 * Plan steps a successful plan-tool call completed. A tool's arguments sit beside `tool` on the event.
 * TodoWrite sends the whole list; TaskUpdate one task; the desktop plan tool (`…update_plan`) a list (`items`) or a
 * move (`advance`, `done`, `start`). An item counts once however often the list is sent again.
 */
export function planSteps(hero: Hero, e: any): number {
  const tool = String(e?.tool ?? '')
  if (tool === 'TodoWrite' && Array.isArray(e.todos)) {
    let n = 0
    for (const t of e.todos) if (t?.status === 'completed') n += markDone(hero, `todo:${t.content}`)
    return n
  }
  if (tool === 'TaskUpdate') return e.status === 'completed' ? markDone(hero, `task:${e.taskId ?? e.id ?? ''}`) : 0
  if (!/update_plan$/.test(tool)) return 0
  let n = 0
  if (Array.isArray(e.items)) {
    hero.plan = e.items.filter((i: any) => i && typeof i.content === 'string').map((i: any) => ({ content: i.content, status: String(i.status) }))
    for (const i of hero.plan) if (i.status === 'completed') n += markDone(hero, `plan:${i.content}`)
  }
  const finish = (idx: number) => {
    const item = hero.plan[idx]
    if (!item) return 0
    item.status = 'completed'
    return markDone(hero, `plan:${item.content}`)
  }
  if (Array.isArray(e.done)) for (const d of e.done) if (typeof d === 'number') n += finish(d - 1)
  if (e.advance === true) {
    const cur = hero.plan.findIndex((i) => i.status === 'in_progress')
    // A list we never saw still had a step finish.
    n += cur >= 0 ? finish(cur) : hero.plan.length ? 0 : 1
    const next = hero.plan.findIndex((i) => i.status === 'pending')
    if (next >= 0) hero.plan[next].status = 'in_progress'
  }
  if (typeof e.start === 'number' && hero.plan[e.start - 1]) {
    for (const i of hero.plan) if (i.status === 'in_progress') i.status = 'pending'
    hero.plan[e.start - 1].status = 'in_progress'
  }
  return n
}

/** A main-loop tool call has finished: count it if it succeeded. Subagents' calls count nothing. */
export function heroToolDone(hero: Hero, e: any, result: any) {
  try {
    if (e?.agentId || !result || result.deny !== undefined || result.isError) return
    const tool = String(e.tool ?? '')
    hero.acc.tools++
    const kind = toolKind(tool)
    if (kind) hero.acc[kind]++
    if (tool === 'Bash' && isTestCommand(e.command)) hero.acc.tests++
    hero.acc.steps += planSteps(hero, e)
  } catch (err) { log(hero, 'tool.call', err) }
}

export function heroTurnStart(hero: Hero, e: any) {
  if (!e?.agentId) hero.acc = zeroAcc()
}

const REASONS: TurnReason[] = ['answer', 'aborted', 'error', 'refusal']

/** How a turn itself went (W2-c): a finished turn past 2 minutes felled a mid-boss; one that ended in an error, an
 *  abort or a refusal knocked him down, and someone (the priest, or the campfire) helped him up. Nothing is lost. */
export type TurnEvent =
  | { k: 'midBoss'; chapter: number; foe: string }
  | { k: 'down'; chapter: number; helper: 'priest' | 'fire'; by: { id: string; name: string } | null }
  /** W3-b: the first turn after `WELCOME_MS` or more away. Nothing was lost; game.ts's rest already doubles it. */
  | { k: 'welcome'; days: number }

export const WELCOME_MS = 2 * 86_400_000

/** Achievements a turn unlocked (W3-a): the band plants one flag for all of them. Unlocks never add EXP or drops. */
export interface Unlock { k: 'unlock'; entries: Pick<Entry, 'id' | 'name' | 'tier'>[] }

/** What a turn brought: the engine's events, the journey's (W2-b), the turn's own (W2-c) and its unlocks (W3-a). */
export type Happening = GameEvent | JourneyEvent | TurnEvent | Unlock

/** v0.7.1 wires chapters 5–6 (texts-part1.ts): their regions' openings, their foes' names, where he falls. 7–8 wait. */
const WIRED = [5, 6]
const wiredRegions = WIRED.flatMap((c) => REGIONS[c - 1].map((r) => r.id))
const OPENINGS: Readonly<Record<string, readonly string[]>> = { ...REGION_OPENINGS, ...Object.fromEntries(wiredRegions.map((id) => [id, PART1.REGION_OPENINGS[id]])) }
const FOES: Readonly<Record<string, string>> = { ...FOE_NAMES, ...Object.fromEntries(wiredRegions.flatMap((id) => LANDS[id].foes).map((id) => [id, PART1.FOE_NAMES[id]])) }
const FALLS: Readonly<Record<number, readonly string[]>> = { ...KNOCKDOWN, ...Object.fromEntries(WIRED.map((c) => [c, PART1.KNOCKDOWN[c]])) }

const fill = (line: string, vars: Record<string, string>) => line.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m)

/** The chapter foe a long turn brings as the mid-boss: the chapter's foes in turn, by long turns so far. */
export function midFoeOf(g: GameState): string {
  const foes = foesOf(chapterOf(levelOf(g.exp)))
  return foes[g.n.longTurns % foes.length]
}

/** The 最近 lines a happening writes: a join line, what a chest held, a chapter's opening, a fall and who helped. */
export function storyOf(ev: Happening): string[] | null {
  if (ev.k === 'welcome') return WELCOME.map((l) => fill(l, { days: String(ev.days) }))
  if (ev.k === 'region') return OPENINGS[ev.region] ? [...OPENINGS[ev.region]] : null
  if (ev.k === 'midBoss') return MIDBOSS_FALLS.map((l) => fill(l, { foe: FOES[ev.foe] ?? '魔物' }))
  if (ev.k === 'down') {
    const fell = FALLS[Math.min(WIRED[WIRED.length - 1], ev.chapter)] ?? FALLS[1]
    const help = ev.helper === 'priest' ? RECOVERY.priest : ev.by ? RECOVERY[ev.by.id] ?? RECOVERY.alone : RECOVERY.alone
    return [...fell, ...help.map((l) => fill(l, { name: ev.by?.name ?? '' }))]
  }
  if (ev.k === 'join') {
    const lines = COMPANION_JOINS[ev.companion.id]
    return lines ? lines.map((l) => fill(l, { cls: ev.companion.cls, name: ev.companion.name })) : null
  }
  if (ev.k === 'drop') {
    const it = ev.item
    return ITEM_FOUND[it.dup ? 'again' : it.rare ? 'rare' : 'common'].map((l) => fill(l, { noun: ITEM_PARTS.nouns[it.shape], item: it.name }))
  }
  return null
}

/** Which happening's lines 最近 keeps when a turn brings several: the higher wins. */
const TOLD: Record<string, number> = { midBoss: 1, down: 1, drop: 2, region: 3, join: 4 }

/** The prologue's lines for the world's origin (JOURNEY §2.1). */
export function prologueOf(g: GameState): string[] {
  return [...(PROLOGUES[ORIGINS[g.origin]?.id ?? ''] ?? PROLOGUES.smith)]
}

/**
 * One turn of play: the world first if the save has none (the seed from `now` and the session, once), then EXP
 * (game.ts), then the journey (companions, regions, the decks: journey.ts), then how the turn itself went (a mid-boss
 * felled, a knock-down). 最近 keeps the weightiest happening's lines (a join with its chapter's opening first); the
 * turn that makes the world starts it with the origin's prologue.
 */
export function playTurn(game: GameState, turn: Turn, now: number, sessionId: string): { state: GameState; events: Happening[] } {
  const world = ensureWorld(game, now, sessionId)
  const { state, events } = applyTurn(world, turn)
  const j = stepJourney(world, state)
  const own: TurnEvent[] = []
  if (!turn.agentId) {
    const chapter = chapterOf(levelOf(j.state.exp))
    if (turn.reason === 'answer' && turn.durationMs > LONG_TURN_MS) own.push({ k: 'midBoss', chapter, foe: midFoeOf(world) })
    else if (turn.reason !== 'answer') {
      const crew = joined(j.state), priest = crew.find((c) => c.id === 'priest')
      const by = priest ?? crew[crew.length - 1] ?? null
      own.push({ k: 'down', chapter, helper: priest ? 'priest' : 'fire', by: by && { id: by.id, name: by.name } })
    }
    const away = game.lastTurnAt > 0 ? turn.now - turn.durationMs - game.lastTurnAt : 0
    if (away >= WELCOME_MS) own.unshift({ k: 'welcome', days: Math.floor(away / 86_400_000) })
  }
  const all: Happening[] = [...events, ...j.events, ...own]
  const welcome = own[0]?.k === 'welcome' ? storyOf(own[0])! : []
  const ranked = all.filter((ev) => ev.k !== 'welcome' && storyOf(ev)).sort((a, b) => (TOLD[a.k] ?? 0) - (TOLD[b.k] ?? 0))
  const top = ranked[ranked.length - 1]
  const opening = top?.k === 'join' ? ranked.filter((ev) => ev.k === 'region').pop() : undefined
  let told = top ? [...(opening ? storyOf(opening)! : []), ...storyOf(top)!] : null
  if (!told && !game.seed && world.seed) told = prologueOf(world)
  // Back after days away: 「おかえり」 first, then what the turn itself brought.
  if (welcome.length) told = [...welcome, ...(told ?? [])]
  const played = told ? { ...j.state, story: told.slice(0, 4) } : j.state
  const a = playAch(played, turn, all, sessionId)
  return { state: a.state, events: a.unlock ? [...all, a.unlock] : all }
}

// ---- achievements (W3-a; achievements.ts is the engine) ---------------------------------------------

/** The content version tiers open by (ACHIEVEMENTS §6): raised by the release that brings their content, not the mod's
 *  own version, so v0.7.0's 56 entries are reachable while β is built. */
export const ACH_VERSION = '0.7'

/** Foes a finished turn fells: 1 to 6 by how long it worked (GAME-DESIGN §5, the same cap as its EXP). */
export const foesFelled = (durationMs: number) => Math.max(1, Math.min(6, Math.floor(Math.max(0, durationMs) / 20_000)))

/**
 * The achievement events of one played turn (ACHIEVEMENTS §5.1), in the engine's order: the day, the turn, then what
 * the game made of it. `after` is the record once the turn is played. Subagent turns bring none; a turn that did not
 * finish brings only what happened in it (the knock-down and the help up).
 */
export function achEvents(after: GameState, turn: Turn, events: readonly Happening[]): AchEvent[] {
  if (turn.agentId) return []
  const out: AchEvent[] = []
  const finished = turn.reason === 'answer'
  const ms = Math.max(0, Number(turn.durationMs) || 0)
  if (finished) {
    out.push({ k: 'dayActive', day: gameDay(turn.local) })
    out.push({ k: 'turnCompleted', durationMs: ms, party: joined(after).length })
    for (let i = 0; i < Math.min(9, Math.max(0, Math.floor(turn.steps) || 0)); i++) out.push({ k: 'stepCompleted' })
    out.push({ k: 'foesDefeated', n: foesFelled(ms) })
  }
  let chapterBoss = false
  for (const ev of events) {
    if (ev.k === 'levelUp') out.push({ k: 'levelReached', level: ev.to })
    else if (ev.k === 'bossDefeated') { chapterBoss = true; out.push({ k: 'bossDefeated', boss: 'chapter' }) }
    else if (ev.k === 'midBoss') out.push({ k: 'bossDefeated', boss: 'mid' })
    else if (ev.k === 'chapterOpened') out.push({ k: 'chapterOpened', chapter: ev.chapter })
    else if (ev.k === 'join') out.push({ k: 'companionJoined', party: ev.chapter }) // chapter c's boss brings the c-th
    else if (ev.k === 'drop') out.push({ k: 'chestOpened' }, { k: 'itemFound', rarity: ev.item.rare ? 'rare' : 'common', kinds: ownedCount(after) })
    else if (ev.k === 'down') out.push({ k: 'knockedDown' }, { k: 'recovered' }) // the help up is part of the same turn
  }
  const lv = levelOf(after.exp)
  out.push({ k: 'levelReached', level: lv }) // also brings a save from before the achievements up to date
  out.push({ k: 'sceneSeen', kinds: Math.min(PART1_GATES.length, chapterOf(lv)) }) // chapters reached (§12: one scene each)
  if (finished) out.push({ k: 'campReturned', afterBoss: chapterBoss })
  return out
}

/**
 * Feeds one played turn to the engine: the turn (deduplicated by `session:turnId`, so a turn replayed under the same
 * id counts once) and, for a finished turn, the session (deduplicated by its id). Unlocks light the 実績 dot.
 */
export function playAch(state: GameState, turn: Turn, events: readonly Happening[], sessionId: string): { state: GameState; unlock: Unlock | null } {
  let ach: AchState = state.ach
  const unlocked: Entry[] = []
  const feed = (input: Parameters<typeof applyAch>[1]) => { const r = applyAch(ach, input, ACH_VERSION); ach = r.state; unlocked.push(...r.unlocked) }
  const evs = achEvents(state, turn, events)
  if (!evs.length) return { state, unlock: null }
  feed({ turn: turn.id ? `${sessionId}:${turn.id}` : undefined, events: evs })
  if (turn.reason === 'answer' && sessionId) feed({ session: sessionId, events: [{ k: 'sessionCounted' }] })
  if (ach === state.ach) return { state, unlock: null }
  const next: GameState = { ...state, ach, unseen: unlocked.length ? { ...state.unseen, ach: true } : state.unseen }
  return { state: next, unlock: unlocked.length ? { k: 'unlock', entries: unlocked.map(({ id, name, tier }) => ({ id, name, tier })) } : null }
}

/** What the band plays of a turn's happenings (the rest only change the record). */
export function bandEvents(events: readonly Happening[]): Omit<QuestEvent, 'at'>[] {
  const out: Omit<QuestEvent, 'at'>[] = []
  for (const ev of events) {
    if (ev.k === 'levelUp') out.push({ k: ev.k })
    else if (ev.k === 'bossDefeated' || ev.k === 'chapterOpened') out.push({ k: ev.k, chapter: ev.chapter })
    else if (ev.k === 'drop') out.push({ k: 'drop', chapter: ev.item.chapter, item: { ...look(ev.item), dup: ev.item.dup } })
    else if (ev.k === 'join') out.push({ k: 'join', chapter: ev.chapter, who: ev.companion.id })
    else if (ev.k === 'midBoss') out.push({ k: 'midBoss', chapter: ev.chapter, who: ev.foe })
    else if (ev.k === 'down') out.push({ k: 'down', chapter: ev.chapter, who: ev.helper })
    else if (ev.k === 'unlock' && ev.entries.length) out.push({ k: 'ach', n: ev.entries.length, tier: Math.max(...ev.entries.map((x) => x.tier)) })
  }
  return out
}

const look = (it: Item): GearLook => ({ shape: it.shape, chapter: it.chapter, rare: it.rare })

// ---- the record: shards and safe mode (W3-b) -----------------------------------------------------

/** The 設定 tab's switches, as they sit in the saved game. */
export const SETTINGS = ['on', 'hud', 'toast', 'entry', 'journal'] as const
export type Setting = (typeof SETTINGS)[number]

/** One change to the game, as a shard entry holds it: a turn (game.ts `Turn`, no `k`), or one of these. */
export type HeroOp =
  | Turn
  | { k: 'set'; key: Setting; value: boolean }
  | { k: 'seen'; what: keyof Unseen }
  /** From Lv 1, settings kept. `world`: the real world begins now (W3-c): its seed, origin and prologue at once. */
  | { k: 'reset'; world?: true }
  /** The player keeps the test world (W3-c): the question is not asked again. */
  | { k: 'test' }

/** A stored op, checked; null = unreadable (skipped and kept by shards.ts). */
export function readOp(raw: unknown): HeroOp | null {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null
  if (!o || o.k === undefined) return readTurn(raw)
  if (o.k === 'set') return (SETTINGS as readonly unknown[]).includes(o.key) && typeof o.value === 'boolean' ? { k: 'set', key: o.key as Setting, value: o.value } : null
  if (o.k === 'seen') return (UNSEEN_KEYS as readonly unknown[]).includes(o.what) ? { k: 'seen', what: o.what as keyof Unseen } : null
  if (o.k === 'reset') return o.world === true ? { k: 'reset', world: true } : { k: 'reset' }
  if (o.k === 'test') return { k: 'test' }
  return null
}

/** Replays one op. A turn plays (`playTurn`, the session as the world seed's and the achievements' session) unless the
 *  game is paused; a reset starts from Lv 1 and keeps the settings. */
export function applyOp(s: GameState, op: HeroOp, meta: Meta): { state: GameState; events: Happening[] } {
  if (!('k' in op)) {
    if (!s.on) return { state: s, events: [] }
    // A test-world save with nothing in it yet has nothing to lose: it becomes the real world as it starts.
    return playTurn(s.world === null && isFresh(s) ? { ...s, world: 'real' } : s, op, meta.at, meta.sid)
  }
  if (op.k === 'set') {
    if (op.key === 'entry') return { state: { ...s, ui: { ...s.ui, entry: op.value } }, events: [] }
    if (op.key === 'journal') return { state: { ...s, ui: { ...s.ui, journal: op.value } }, events: [] }
    return { state: { ...s, [op.key]: op.value }, events: [] }
  }
  if (op.k === 'seen') return { state: { ...s, unseen: { ...s.unseen, [op.what]: false } }, events: [] }
  if (op.k === 'test') return { state: { ...s, world: 'test' }, events: [] }
  const fresh: GameState = { ...newGame(), on: s.on, hud: s.hud, toast: s.toast, ui: s.ui }
  if (!op.world) return { state: fresh, events: [] }
  // A new world: the seed from this entry's time and session (never the test world's), and its origin's prologue.
  const w = ensureWorld(fresh, meta.at, meta.sid)
  return { state: { ...w, story: prologueOf(w) }, events: [] }
}

/** Whether the world question waits (W3-c): a test-world save from before v0.7.0 with progress, not answered yet. */
export const askWorld = (g: GameState) => g.world === null && !isFresh(g)

export const HERO_RULES: Rules<GameState, HeroOp, Happening> = { load: loadGame, op: readOp, apply: applyOp }

/**
 * Counts one game-code error (safety.ts) and logs it. The third in a session pauses the game here: the band and pane
 * redraw (plain quest, 「休止中（理由）」) and a toast says where to look.
 */
export function heroError(hero: Hero, where: string, err: unknown) {
  const was = hero.safety.paused
  hero.safety = noteError(hero.safety, where, err)
  log(hero, `error ${hero.safety.log[hero.safety.log.length - 1] ?? where}`)
  if (!was && hero.safety.paused) {
    log(hero, `paused for this session after ${hero.safety.errors} errors`)
    try { hero.io?.toast('冒険を休止した（理由は 冒険の書の 設定）') } catch (e) { log(hero, 'toast', e) }
    redraw(hero); entryChanged(hero)
  }
}

/** What a read found: a replay that failed is a game-code error (once an entry); anything unreadable is logged once. */
function noteProblems(hero: Hero, problems: readonly Problem[]) {
  for (const p of problems) {
    if (p.id && p.reason.startsWith('apply failed')) {
      if (hero.failed.has(p.id)) continue
      hero.failed.add(p.id)
      heroError(hero, 'replay', new Error(p.reason))
      continue
    }
    const line = `${p.key}: ${p.reason}`
    if (hero.told.has(line)) continue
    if (hero.told.size > 200) hero.told.clear()
    hero.told.add(line)
    log(hero, `store ${line}`)
  }
}

/** Every queued write, tried now; what fails stays queued (in memory) for the next change, and the pane says so. */
async function saveNow(hero: Hero) {
  const io = hero.io
  if (!io) return
  const had = hero.safety.writeFail
  const f = await flush(hero.safety, (key, value) => io.store.set(key, value))
  hero.safety = f.safety
  for (const x of f.failed) log(hero, `save failed (kept in memory, tried again at the next turn end): ${x.key} ${x.reason}`)
  if (!!had !== !!hero.safety.writeFail) redraw(hero)
}

/**
 * Why a read cannot be recorded on, or null: the base, the list of shards or this session's own shard failed to read
 * (not merely missing). Recording on it could write this session's shard over entries it never saw, or under a seq the
 * base has folded. Other sessions' shards failing only leave them out of what shows for now.
 */
export function blindRead(snap: Snapshot, sid: string): string | null {
  const p = snap.problems.find((x) => x.key === BASE_KEY || x.key === SHARD_PREFIX + '*' || x.key === shardKey(sid))
  return !snap.baseOk ? `${BASE_KEY}: read failed` : p ? `${p.key}: ${p.reason}` : null
}

function setReadFail(hero: Hero, why: string | null) {
  if (hero.safety.readFail === why) return
  if (why) log(hero, `the record could not be read whole (changes held in memory until it can): ${why}`)
  hero.safety = { ...hero.safety, readFail: why }
  redraw(hero)
}

/** The shown record: the base and every shard, this session's as it holds it. A read that is not whole keeps what
 *  showed before (a near-empty record must never show as if it were the player's). */
export async function heroRefresh(hero: Hero) {
  const io = hero.io
  if (!io) return
  try {
    const snap = await readStore(io.store)
    const blind = blindRead(snap, hero.sid)
    setReadFail(hero, blind)
    const r = replayShown(withMine(view(snap, HERO_RULES), hero.sid, hero.mine), HERO_RULES)
    noteProblems(hero, r.problems)
    if (!blind) hero.game = r.state
  } catch (err) { heroError(hero, 'load', err) }
}

/**
 * Records one change in this session's shard and saves it: the shown record becomes `hero.game`, the shard is held
 * in memory and queued (so a failed write loses nothing), and old entries are folded under the lock when due.
 * Returns what the change brought, or null when it could not be recorded.
 */
async function commit(hero: Hero, op: HeroOp, turnId?: string): Promise<Happening[] | null> {
  const io = hero.io
  if (!io) return null
  let events: Happening[] | null = null
  let due = false
  let now = 0
  try {
    now = Number(await io.now())
    if (!hero.sid) { // its shard has no key yet: ask again (a failure here is the engine's, not the game's)
      try { hero.sid = String(await io.sessionId()); hero.safety = forSession(hero.safety, hero.sid) } catch (err) { log(hero, 'session id', err) }
    }
    const snap = await readStore(io.store)
    const blind = hero.sid ? blindRead(snap, hero.sid) : 'no session id'
    setReadFail(hero, blind)
    if (blind) { // held, not lost: the next change that reads the record whole records it first (store work, not a game error)
      hero.held = [...hero.held, { op, id: turnId, at: now }].slice(-HOLD_CAP)
      return null
    }
    const v = view(snap, HERO_RULES)
    const idOf = (o: HeroOp, t: string | undefined, at: number) => (t ? `${hero.sid}:${t}` : `${hero.sid}:${'k' in o ? o.k : 'turn'}:${at}:${++hero.opNo}`)
    let wrote = false
    for (const x of hero.held) {
      const r = record(v, hero.sid, hero.mine, x.op, idOf(x.op, x.id, x.at), x.at, HERO_RULES)
      if (!r.dup) { hero.mine = r.shard; wrote = true }
    }
    hero.held = []
    const r = record(v, hero.sid, hero.mine, op, idOf(op, turnId, now), now, HERO_RULES)
    noteProblems(hero, r.problems)
    if (!r.dup) { hero.mine = r.shard; wrote = true }
    if (wrote && hero.mine) hero.safety = queue(hero.safety, shardKey(hero.sid), hero.mine)
    hero.game = r.state
    events = r.events
    due = needsFold(v, now)
  } catch (err) { heroError(hero, 'record', err); return null }
  await saveNow(hero)
  // Folding is store work, not game code: a failure is logged and the next turn end tries again.
  if (due && !hero.safety.writeFail) {
    try {
      const f = await compact(io.store, hero.sid, now, HERO_RULES)
      if (f.done) log(hero, `folded ${f.folded} entries${f.deleted.length ? `, removed ${f.deleted.length} idle shards` : ''}`)
    } catch (err) { log(hero, 'fold', err) }
  }
  return events
}

/** Changes held while the record cannot be read (a day of turns and more): past it, the oldest go. */
const HOLD_CAP = 200

/**
 * A main-loop turn has finished (after `next(e)`): its signals become a turn entry in this session's shard. Nothing
 * when no surface draws, when the game is paused (the 設定 tab), or when safe mode paused it for this session.
 */
export async function heroTurnComplete(hero: Hero, e: any): Promise<Happening[]> {
  if (e?.agentId) return []
  const acc = hero.acc
  hero.acc = zeroAcc()
  const io = hero.io
  if (!io) return []
  try {
    if (!((await io.surfaces()) ?? []).length) return [] // a -p run, or nothing drawing: not play
    if (!gameOn(hero.safety)) return []
    // Paused as this session last read it: another session may have resumed the game since.
    if (!hero.game.on) await heroRefresh(hero)
    if (!hero.game.on) return []
    const now = Number(await io.now())
    const reason = REASONS.includes(e.reason) ? e.reason : e.isAborted ? 'aborted' : 'answer'
    const turn: Turn = {
      ...(e.turnId ? { id: String(e.turnId) } : {}),
      reason, durationMs: Number(e.durationMs) || 0, now, local: localStamp(now, new Date(now).getTimezoneOffset()),
      tools: acc.tools, steps: acc.steps, tests: acc.tests, kinds: { edits: acc.edits, reads: acc.reads, runs: acc.runs },
    }
    const events = await commit(hero, turn, e.turnId ? String(e.turnId) : undefined)
    if (!events) return []
    const unlocked = events.some((ev) => ev.k === 'unlock')
    // An unlock while the 実績 tab is on screen is seen already: no dot.
    if (unlocked && hero.mode === 'play' && hero.tab === 'ach' && (await shown(hero))) await commit(hero, { k: 'seen', what: 'ach' })
    if (hero.mode === 'play') redraw(hero)
    if (unlocked) entryChanged(hero)
    // Achievements never toast (ACHIEVEMENTS §11-4): the band's flag and the entry's dot say it.
    try {
      if (toastOn(hero, hero.game)) for (const ev of events) if (ev.k === 'levelUp' || ev.k === 'bossDefeated' || ev.k === 'chapterOpened') io.toast(eventText(ev))
    } catch (err) { log(hero, 'toast', err) } // a toast that fails is the engine's, not the game's: the turn's events still play
    return events
  } catch (err) {
    heroError(hero, 'turn.complete', err)
    return []
  }
}

/** A session starts (or the mod reloads): this session's id, the α save made the base once, the shown record. */
export async function heroSessionStart(hero: Hero) {
  hero.mode = 'play'; hero.demo = null; hero.lastToggleAt = -Infinity; hero.startOpened = false
  const io = hero.io
  if (!io) return
  let sid = ''
  try { sid = String(await io.sessionId()) } catch (err) { log(hero, 'session id (nothing is recorded until it reads)', err) }
  if (sid && sid !== hero.sid) { hero.sid = sid; hero.mine = null; hero.failed = new Set(); hero.worldAsked = false }
  hero.safety = forSession(hero.safety, hero.sid)
  try {
    if (sid) {
      const m = await migrate(io.store, sid, Number(await io.now()))
      if (m === 'migrated') log(hero, 'the α save is now the base of the shards')
    }
  } catch (err) { log(hero, 'migrate', err) }
  await heroRefresh(hero)
}

// ---- the real world (W3-c, v0.7.0) -----------------------------------------------------------------

/**
 * The world question: a save from the α–β test world opens the 冒険の書 on it once a session (without taking the
 * keyboard) until the player answers. Nothing changes until a button is pressed.
 */
export async function heroWorldAsk(hero: Hero) {
  const io = hero.io
  if (!io || hero.worldAsked || !askWorld(hero.game)) return
  hero.worldAsked = true
  hero.mode = 'world'
  redraw(hero); entryChanged(hero)
  try {
    const r = (await io.openQuiet()) as { isPlaced?: boolean; reason?: string } | undefined
    if (r && r.isPlaced === false) log(hero, `world question waits: ${r.reason ?? 'not placed'}`)
  } catch (err) { log(hero, 'world question', err) }
}

/** 「本番の世界を始める」: a reset entry that begins the real world (every session's record; the settings stay). */
export async function heroBeginReal(hero: Hero) {
  if (!(await commit(hero, { k: 'reset', world: true }))) { failed(hero); return }
  hero.mode = 'play'; hero.tab = 'adventure'
  try {
    hero.io?.toast('本番の世界が始まった。Lv 1 から')
    hero.io?.prologue()
  } catch (err) { log(hero, 'real world', err) }
  redraw(hero); entryChanged(hero)
}

/** 「テストの世界を続ける」: remembered for every session; 設定 › 世界 still begins the real world later. */
export async function heroKeepTest(hero: Hero) {
  if (!(await commit(hero, { k: 'test' }))) { failed(hero); return }
  hero.mode = 'play'
  try { hero.io?.toast('テストの世界を続ける（本番は 設定 からいつでも）') } catch (err) { log(hero, 'toast', err) }
  redraw(hero); entryChanged(hero)
}

/** A press whose change could not be recorded: say so (held for later, or an error the 設定 tab shows). */
function failed(hero: Hero) {
  try {
    hero.io?.toast(hero.safety.readFail ? '記録を読めなかった。読めたときに記録する' : '記録できなかった（冒険の書の 設定 › 状態）')
  } catch (err) { log(hero, 'toast', err) }
  redraw(hero)
}

/** The 冒険の書 was closed: a question it showed is put away (a reset is never left waiting for a stray press). */
export function heroPaneClosed(hero: Hero) {
  hero.cards = {} // the next open plays the motion again
  hero.focusAt = null
  if (hero.mode === 'reset' || hero.mode === 'world') { hero.mode = 'play'; redraw(hero) }
}

/**
 * A focus move in the 冒険の書 (`ui.focus`). Every move the engine lands draws the pane again, and on the desktop each
 * draw reloads the cards' images. While the pane held the keyboard the ring kept landing where it already was, so
 * it drew, reloaded and flickered without end (the user: it stops once the prompt takes the focus). A move to where the
 * ring already is is kept, with no draw; a real move (Tab, a click on another button) goes on as before.
 */
export async function heroFocus(hero: Hero, e: { element?: string }, next: (e: any) => Promise<any>) {
  hero.draws.focus++
  const to = e.element ?? ''
  if (hero.focusAt !== null && to === hero.focusAt) { hero.draws.kept++; return {} }
  const r = await next(e)
  if (!r?.reason) hero.focusAt = to
  return r
}

/** A scroll of the 冒険の書: counted (the 状態 line), then the engine's as before. */
export async function heroScroll(hero: Hero, e: unknown, next: (e: any) => Promise<any>) {
  hero.draws.scroll++
  return next(e)
}

/** A switch of the 設定 tab (or `/pixelband game toast`): recorded like any change, so every session sees it. */
export async function heroSetting(hero: Hero, key: Setting, value: boolean): Promise<boolean> {
  if (!(await commit(hero, { k: 'set', key, value }))) { failed(hero); return false }
  redraw(hero)
  entryChanged(hero)
  return true
}

// ---- the level-up toast choice (GAME-DESIGN §14.1) --------------------------------------------------

/** Whether level-ups toast: the saved choice (from `/pixelband game toast` or the first-run pane), else
 *  `userConfig.levelUpToast`, else off. */
export const toastOn = (hero: Hero, g: GameState) => g.toast ?? hero.optToast

/**
 * Opens 「冒険をはじめる」 once a session while the saved game has no choice, without taking the keyboard (it waits
 * unplaced until a surface has room). An install that chose `userConfig.levelUpToast` on needs no question.
 */
export async function heroStartAsk(hero: Hero) {
  const io = hero.io
  if (!io || hero.startOpened || hero.game.toast !== null || hero.optToast || !hero.game.on || askWorld(hero.game)) return
  hero.startOpened = true
  try {
    const r = (await io.openStart()) as { isPlaced?: boolean; reason?: string } | undefined
    if (r && r.isPlaced === false) log(hero, `start pane waits: ${r.reason ?? 'not placed'}`)
  } catch (err) { log(hero, 'start pane', err) }
}

/** Saves the toast choice (a setting entry: another session's turns are kept, a failed write is retried). */
export const heroSetToast = (hero: Hero, on: boolean) => heroSetting(hero, 'toast', on)

/** A button of the first-run pane, or `/pixelband game toast on|off`: save it, say so, and put the pane away. */
export async function heroChooseToast(hero: Hero, on: boolean) {
  if (!(await heroSetToast(hero, on))) return
  try {
    hero.io?.toast(on ? 'レベルアップ通知: オン' : 'レベルアップ通知: オフ')
    await hero.io?.closeStart()
  } catch (err) { log(hero, 'start pane', err) }
}

/** The person closed the first-run pane without choosing: that is 「しない」. */
export async function heroStartClosed(hero: Hero) {
  if (hero.game.toast === null) await heroSetToast(hero, false)
}

/** 「冒険をはじめる」, drawn safely: a throw is a game-code error, and a plain line says so. */
export async function heroStartSafe($: any, e: any, hero: Hero) {
  try {
    return await heroStartRender($, e, hero)
  } catch (err) {
    heroError(hero, 'start pane', err)
    const { Text } = $.ui.resolve(e) as any
    return h(Text, { key: 'start-error', wrap: 'wrap' }, '表示できなかった。/pixelband game toast on|off でも選べる')
  }
}

/** 「冒険をはじめる」: what the adventure is, the question, and the two answers with what each does. */
export async function heroStartRender($: any, e: any, hero: Hero) {
  const { Box, Text, Button } = $.ui.resolve(e) as any
  await $.state.get({ plugin: 'pixelband', key: 'hero' })
  const P = START_PANE
  const para = (key: string, t: string, style: Record<string, unknown> = {}) => h(Text, { key, wrap: 'wrap', ...style }, t)
  return h(Box, { flexDirection: 'column', rowGap: 1 },
    h(Box, { flexDirection: 'column' }, ...P.intro.map((l, i) => para(`intro${i}`, l))),
    para('q', P.question, { bold: true }),
    h(Box, { flexDirection: 'column' },
      h(Button, { key: 'pb-start-on', variant: 'primary', label: P.on.label, onPress: () => { pressed(hero, 'start pane', () => heroChooseToast(hero, true)) } }),
      para('on-hint', P.on.hint, { dimColor: true }),
      h(Button, { key: 'pb-start-off', label: P.off.label, onPress: () => { pressed(hero, 'start pane', () => heroChooseToast(hero, false)) } }),
      para('off-hint', P.off.hint, { dimColor: true })),
    para('later', P.later, { dimColor: true }),
  )
}

// ---- the band (W1-c) ------------------------------------------------------------------------------

/** What the quest scene draws of a game: the shown record (a demo's while one plays), with the events already queued. */
export function gameView(g: GameState, events: GameView['events'], prologueAt: number | null): GameView {
  const level = levelOf(g.exp)
  const from = expAt(level)
  const boss = bossOf(g.exp)
  return {
    level,
    expFrac: level >= LEVEL_CAP ? 1 : Math.min(1, (g.exp - from) / needFor(level)),
    chapter: boss.chapter,
    bossHp: boss.max > 0 ? boss.hp / boss.max : 0,
    events,
    prologueAt,
    party: joined(g).map((c) => c.id).reverse(),
    gear: (({ sword, shield }) => ({ sword: sword && look(sword), shield: shield && look(shield) }))(equipped(g)),
    midFoe: midFoeOf(g),
    ...(g.seed && g.route.length ? { regions: g.route.map((_, i) => regionOf(g, i + 1).id) } : {}),
  }
}

/** A game nobody has played yet: the band opens with the prologue. */
export const isFresh = (g: GameState) => g.exp === 0 && g.n.turns === 0 && g.lastTurnAt === 0

// ---- the entry and the pane ----------------------------------------------------------------------

/** Rows the entry (or, with the entry hidden, the HUD) takes above the band: one, none when both are switched off or
 *  the band is too narrow. A paused game keeps its entry, so the 設定 tab is a press away. */
export function heroEntryRows(hero: Hero, bodyColumns: number): number {
  const g = hero.game
  return bodyColumns >= 16 && (g.ui.entry || g.hud) ? 1 : 0
}

/** The HUD (GAME-DESIGN §12.1, only while the entry is hidden): 「Lv 12 ######---- 第 2 章」, cut to the band. */
export function hudText(g: GameState, cols: number): string {
  const lv = levelOf(g.exp)
  const frac = lv >= LEVEL_CAP ? 1 : (g.exp - expAt(lv)) / needFor(lv)
  return cut(`Lv ${lv} ${bar(frac, 1, 10)} 第 ${bossOf(g.exp).chapter} 章`, cols)
}

/** The row above the band: the entry, or the HUD while the entry is hidden. */
export function heroTop(hero: Hero, ui: any, surface: string, cols: number): any {
  const g = shownGame(hero)
  if (g.ui.entry) return heroEntry(ui, surface, heroDot(hero))
  return h(ui.Box, { key: 'pb-hero-box', flexDirection: 'row', justifyContent: 'flex-end', flexShrink: 0, height: 1 },
    h(ui.Text, { key: 'pb-hud', dimColor: true, wrap: 'truncate-end' }, hudText(g, cols)))
}

/** The record the pane and the band show: a demo's while one plays. */
const shownGame = (hero: Hero) => (hero.mode === 'demo' && hero.demo ? hero.demo.state : hero.game)

/** Whether the entry carries the new-things dot (HERO-PANEL §1.3): something new the 冒険の書 has not shown yet. */
export const heroDot = (hero: Hero) => Object.values(shownGame(hero).unseen).some(Boolean) || askWorld(hero.game)

/** 「冒険の書 ▸」, right-aligned above the band, with 「●」 at its left while something new waits (no number, no blink).
 *  A Client with its own button key on graphical surfaces (PLAN 17, run 4), a keyed Button with hotkey b in the
 *  terminal, answered by the ui.press hook on HERO_KEY. */
export function heroEntry(ui: any, surface: string, dot = false): any {
  const label = dot ? `● ${LABEL}` : LABEL
  const inner = (surface === 'desktop' || surface === 'vscode') && ui.Client
    ? h(ui.Client, { key: HERO_CLIENT, module: './entry-client.tsx', props: { label, key: `${HERO_CLIENT}-button` } })
    : h(ui.Button, { key: HERO_KEY, label, hotkey: 'b', onPress: () => undefined })
  return h(ui.Box, { key: 'pb-hero-box', flexDirection: 'row', justifyContent: 'flex-end', flexShrink: 0, height: 1 }, inner)
}

/** Whether a ui.message came from the entry's Client. */
export const isEntryMessage = (e: any) => String(e?.module ?? '').endsWith('entry-client.tsx') || e?.element === HERO_CLIENT

async function shown(hero: Hero): Promise<boolean> {
  const list = ((await hero.io?.panes()) ?? []) as { id: string; isShown: boolean }[]
  return !!list.find((p) => p.id === HERO_PANE)?.isShown
}

async function open(hero: Hero) {
  const r = (await hero.io?.open()) as { isPlaced: boolean; reason?: string } | undefined
  return r
}

/** Opens the 冒険の書, or closes it when it shows. One click toggles once, even when it arrives twice (500 ms). */
export async function heroToggle(hero: Hero) {
  const io = hero.io
  if (!io) return
  try {
    const at = Number(await io.now())
    if (at >= hero.lastToggleAt && at - hero.lastToggleAt < 500) return
    hero.lastToggleAt = at
    if (await shown(hero)) {
      await io.close()
      io.toast('冒険の書を閉じた')
      return
    }
    await heroRefresh(hero) // other sessions' turns since this one's last change
    if (hero.mode === 'play' && askWorld(hero.game)) hero.mode = 'world'
    hero.cards = {} // opening plays the motion once
    const r = await open(hero)
    io.toast(r?.isPlaced ? '冒険の書を開いた' : `冒険の書を開けなかった: ${r?.reason ?? '理由なし'}`)
    if (r?.isPlaced && hero.tab === 'ach') await heroSeen(hero, 'ach')
  } catch (err) { log(hero, 'toggle', err) }
}

/** Shows a tab of the 冒険の書. Showing 実績 puts its dot out. */
export async function heroTab(hero: Hero, tab: HeroTab) {
  hero.tab = tab
  hero.cards = {} // a tab picked plays its motion once
  redraw(hero)
  if (tab === 'ach') await heroSeen(hero, 'ach')
}

/**
 * A tab has been shown: its category of the new-things dot goes out (a `seen` entry in this session's shard); a
 * demo's copy changes in memory only.
 */
export async function heroSeen(hero: Hero, what: 'ach') {
  if (hero.mode === 'demo' && hero.demo) {
    if (!hero.demo.state.unseen[what]) return
    hero.demo = { ...hero.demo, state: { ...hero.demo.state, unseen: { ...hero.demo.state.unseen, [what]: false } } }
    redraw(hero); entryChanged(hero)
    return
  }
  if (!hero.io || !hero.game.unseen[what]) return
  await commit(hero, { k: 'seen', what })
  redraw(hero); entryChanged(hero)
}

export function eventText(ev: GameEvent): string {
  if (ev.k === 'levelUp') return `Lv ${ev.to} になった`
  if (ev.k === 'bossDefeated') return `${CHAPTERS[ev.chapter - 1]?.boss ?? 'ボス'}を倒した`
  return `第 ${ev.chapter} 章 ${CHAPTERS[ev.chapter - 1]?.land ?? ''}`
}

// ---- the demo (never saved) -------------------------------------------------------------------------

const MIN = 60_000
const HOUR = 60 * MIN
/** A busy but ordinary finished turn (or one that ran `ms`, or ended with `reason`). */
const demoTurn = (now: number, ms = 90_000, reason: TurnReason = 'answer'): Turn => ({
  reason, durationMs: ms, now, local: localStamp(now, new Date(now).getTimezoneOffset()), tools: 6, steps: 1, tests: 1,
})

export type DemoKind = 'levelup' | 'boss' | 'day' | 'join' | 'drop' | 'chapter3' | 'chapter4' | 'chapter5' | 'chapter6' | 'midboss' | 'down' | 'prologue' | 'unlock'
export const DEMOS: readonly string[] = ['levelup', 'boss', 'day', 'join', 'drop', 'chapter3', 'chapter4', 'chapter5', 'chapter6', 'midboss', 'down', 'prologue', 'unlock']

/** A copy of the saved state, fast-forwarded. Nothing here reaches the store. */
export function demoRun(game: GameState, kind: DemoKind, now: number, sessionId = 'demo'): { state: GameState; events: Happening[]; note: string } {
  let s: GameState = { ...game, n: { ...game.n } }
  const events: Happening[] = []
  let t = now
  const step = (ms?: number, reason?: TurnReason) => { const r = playTurn(s, demoTurn(t, ms, reason), t, sessionId); s = r.state; events.push(...r.events); t += 10 * MIN; return r.events }
  const told = () => s.story[s.story.length - 1] ?? ''
  if (kind === 'prologue') { // the world (a throwaway one for a fresh game) and its origin's lines
    s = ensureWorld(s, t, sessionId)
    return { state: { ...s, story: prologueOf(s) }, events, note: `プロローグ: ${ORIGINS[s.origin]?.name ?? ''}` }
  }
  if (/^chapter[3-6]$/.test(kind)) { // the gate turn into the chapter: its boss falls behind, its land opens
    const ch = Number(kind.slice(-1))
    s.exp = Math.max(0, expAt(PART1_GATES[ch - 1]) - 1)
    step()
    return { state: s, events, note: `第 ${ch} 章 ${regionOf(s, ch).name}。${s.story[0] ?? ''}` }
  }
  if (kind === 'midboss') { // one turn of 2 and a half minutes
    step(150_000)
    return { state: s, events, note: s.story[0] ?? '中ボス' }
  }
  if (kind === 'down') { // a turn that ends in an error
    step(30_000, 'error')
    return { state: s, events, note: s.story.join('') }
  }
  if (kind === 'unlock') { // ordinary turns until one unlocks something: the band's flag, the dot, the 実績 tab
    for (let i = 0; i < 400 && !step().some((ev) => ev.k === 'unlock'); i++) { /* until the next unlock */ }
    const got = events.flatMap((ev) => (ev.k === 'unlock' ? ev.entries : []))
    return { state: s, events, note: got.length ? `実績 ×${got.length}: ${got.map(entryName).join('・')}` : '実績は解除されなかった' }
  }
  if (kind === 'levelup') {
    for (let i = 0; i < 400 && !step().some((ev) => ev.k === 'levelUp'); i++) { /* until the next level */ }
    const lv = events.find((ev) => ev.k === 'levelUp')
    return { state: s, events, note: `${lv ? `${eventText(lv as GameEvent)}。` : ''}${Math.floor(s.exp - game.exp)} EXP を早送り` }
  }
  if (kind === 'join') {
    // the next chapter 1–3 boss (from chapter 4 on, chapter 3's again): the one who joins after it
    const ch = Math.min(3, chapterOf(levelOf(s.exp)))
    s.exp = Math.max(0, expAt(PART1_GATES[ch]) - 1)
    step()
    return { state: s, events, note: told() || '仲間は加わらなかった' }
  }
  if (kind === 'drop') {
    for (let i = 0; i < 64 && !step().some((ev) => ev.k === 'drop'); i++) { /* until the next chest */ }
    return { state: s, events, note: told() || '宝箱は出なかった' }
  }
  if (kind === 'boss') {
    const lv = levelOf(s.exp)
    const gate = lv >= PART2_LEVEL ? PART1_GATES[1] : PART1_GATES.find((g) => g > lv) ?? PART2_LEVEL
    s.exp = Math.max(0, expAt(gate) - 1)
    step()
    const said = events.flatMap((ev) => (ev.k === 'bossDefeated' || ev.k === 'chapterOpened' ? [eventText(ev)] : ev.k === 'join' ? [storyOf(ev)![1]] : []))
    return { state: s, events, note: said.join('。') || 'ボス戦' }
  }
  // A day: 30 turns from 10:00, past the 600 guide, then the next morning after 05:00.
  const local = localStamp(now, new Date(now).getTimezoneOffset())
  const day = Date.parse(gameDay(local) + 'T00:00Z') + new Date(now).getTimezoneOffset() * MIN
  t = day + 10 * HOUR
  for (let i = 0; i < 30; i++) step()
  const dayEnd = { dayExp: s.dayExp, gained: s.exp - game.exp }
  t = day + 24 * HOUR + 6 * HOUR
  step()
  return {
    state: s, events,
    note: `1 日 30 ターン: 今日の EXP ${Math.floor(dayEnd.dayExp)}（${DAY_TARGET} 超えは ¼）、+${Math.floor(dayEnd.gained)} EXP。翌朝 5:00 に今日の EXP と休息が戻る`,
  }
}

export async function heroDemo(hero: Hero, kind: string): Promise<boolean> {
  if (!DEMOS.includes(kind)) return false
  const io = hero.io
  if (!io) return true
  try {
    const r = demoRun(hero.game, kind as DemoKind, Number(await io.now()), String(await io.sessionId()))
    hero.mode = 'demo'
    hero.demo = { state: r.state, note: r.note, events: r.events }
    redraw(hero)
    entryChanged(hero)
    if (!(await shown(hero))) await open(hero)
    io.toast(`デモ（保存しない）: ${r.note.split('。')[0]}`)
  } catch (err) {
    hero.mode = 'play'; hero.demo = null
    heroError(hero, 'demo', err)
    try { io.toast('デモを再生できなかった（冒険の書の 設定 › 状態）') } catch (e) { log(hero, 'toast', e) }
  }
  return true
}

export async function heroAsk(hero: Hero, mode: 'play' | 'reset' | 'world') {
  hero.mode = mode
  hero.demo = null
  redraw(hero)
  try { if (!(await shown(hero))) await open(hero) } catch (err) { log(hero, 'open', err) }
}

/** 「消して始め直す」: a reset entry; every session's record starts again from Lv 1 (the settings stay). */
async function resetGame(hero: Hero) {
  if (!(await commit(hero, { k: 'reset' }))) { failed(hero); return }
  try { hero.io?.toast('冒険の記録を消した。Lv 1 から') } catch (err) { log(hero, 'toast', err) }
  entryChanged(hero)
}

// ---- drawing ----------------------------------------------------------------------------------------

/** Display width: CJK and full-width forms take two columns. */
export function width(text: string): number {
  let n = 0
  for (const ch of text) n += /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/.test(ch) ? 2 : 1
  return n
}

/** Cut `text` to `cols` display columns (with … when cut). */
export function cut(text: string, cols: number): string {
  if (width(text) <= cols) return text
  let out = ''
  for (const ch of text) { if (width(out + ch) > cols - 1) break; out += ch }
  return out + '…'
}

export function bar(value: number, max: number, cols: number): string {
  const n = Math.max(1, cols)
  const full = max > 0 ? Math.min(n, Math.round((value / max) * n)) : 0
  return FILL.repeat(full) + TRACK.repeat(n - full)
}

const fmt = (n: number) => Math.floor(n).toLocaleString('en-US')

/** The 冒険 tab as lines, for a pane `cols` wide (32 on the desktop dock). Pure, so tests read it directly. */
export function adventureLines(g: GameState, now: number, cols: number): { text: string; style?: Record<string, unknown> }[] {
  const lv = levelOf(g.exp)
  const lines: { text: string; style?: Record<string, unknown> }[] = []
  const barCols = Math.max(8, Math.min(24, cols - 4))
  lines.push({ text: `${g.name ?? '勇者'}  Lv ${lv}`, style: { bold: true } })
  if (lv >= LEVEL_CAP) lines.push({ text: `EXP ${FILL.repeat(barCols)}` }, { text: `    ${fmt(g.exp)}  MAX` })
  else {
    const cur = g.exp - expAt(lv), need = needFor(lv)
    lines.push({ text: `EXP ${bar(cur, need, barCols)}` }, { text: `    ${fmt(cur)} / ${fmt(need)}  あと ${fmt(Math.ceil(need - cur))}`, style: { dimColor: true } })
  }
  const boss = bossOf(g.exp)
  if (lv >= PART2_LEVEL) {
    lines.push({ text: '第 1 部 霧の王国 クリア' }, { text: '霧は世界中へ。続きは次の版で', style: { dimColor: true } })
  } else {
    const ch = CHAPTERS[boss.chapter - 1]
    // the region this world's route took (journey.ts), once the chapter is entered; else the chapter's own land
    const land = g.seed && g.route.length >= boss.chapter ? regionOf(g, boss.chapter).name : ch.land
    lines.push({ text: `第 ${boss.chapter} 章 ${land}` })
    lines.push({ text: `ボス ${ch.boss}` })
    lines.push({ text: `HP  ${bar(boss.hp, boss.max, barCols)}` }, { text: `    ${fmt(Math.ceil(boss.hp))} / ${fmt(boss.max)}（残り EXP）`, style: { dimColor: true } })
  }
  const gear = equipped(g), crew = joined(g)
  lines.push(gear.sword || gear.shield
    ? { text: `装備 ${gear.sword?.name ?? '剣なし'}・${gear.shield?.name ?? '盾なし'}` }
    : { text: '装備 なし（宝箱から見つかる）', style: { dimColor: true } })
  lines.push(crew.length
    ? { text: `仲間 ${crew.map((c) => c.name).join('・')}` }
    : { text: '仲間 まだいない（章のボスのあとに）', style: { dimColor: true } })
  const local = localStamp(now, new Date(now).getTimezoneOffset())
  const today = g.day === gameDay(local)
  const dayExp = today ? g.dayExp : 0
  lines.push({ text: dayExp > DAY_TARGET ? `今日 ${fmt(dayExp)} EXP（${DAY_TARGET} 超えは ¼）` : `今日 ${fmt(dayExp)} / ${DAY_TARGET} EXP` })
  const left = today ? Math.max(0, RESTED_TURNS - g.dayTurns) : RESTED_TURNS
  const afterBreak = g.lastTurnAt > 0 && now - g.lastTurnAt >= BREAK_MS
  lines.push({
    text: left > 0 ? `休息 ×2  あと ${left} ターン` : afterBreak ? '休息 ×2  次のターン（休憩明け）' : '休息 ×2  なし（60 分休むと戻る）',
    style: left > 0 || afterBreak ? { color: 'green' } : { dimColor: true },
  })
  return lines.map((l) => ({ ...l, text: cut(l.text, cols) }))
}

// ---- the graphical 冒険 tab (desktop; panel-svg.ts, docs/design-system/) -------------------------------

/** Each chapter boss's sprite (chapter 2's 大コウモリ is the bat, drawn larger). */
const BOSS_SPRITES: readonly SpriteId[] = ['kingSlime', 'bat', 'iceGiant', 'sandGolem', 'kraken', 'flameDragon', 'mistWitch', 'demonKing']
const spriteOr = (id: string): SpriteId | null => (id in SPRITES ? (id as SpriteId) : null)
const SCENE_W = 64, SCENE_H = 20

/** A few still frames of the band's quest scene by the fire, for the cards' scene to step through (fire and stars). */
export function sceneFrames(g: GameState, w: number, h: number, n = 4): { w: number; h: number; px: Uint32Array }[] {
  const draw = makeScene('quest', w, h)
  const view = gameView(g, [], null)
  return Array.from({ length: n }, (_, i) => ({ w, h, px: new Uint32Array(draw({ t: 20_000 + i * 320, energy: 0, flash: null, game: view })) }))
}

/** The 冒険 tab as the cards draw it: the same facts as `adventureLines`, with the numbers the bars need. */
export function adventureModel(g: GameState, now: number, journal: boolean, scene = true, size = { w: SCENE_W, h: SCENE_H }): AdventureModel {
  const lv = levelOf(g.exp)
  const cur = g.exp - expAt(lv), need = needFor(lv)
  const boss = bossOf(g.exp)
  const cleared = lv >= PART2_LEVEL
  const ch = CHAPTERS[boss.chapter - 1]
  const land = g.seed && g.route.length >= boss.chapter ? regionOf(g, boss.chapter).name : ch.land
  const local = localStamp(now, new Date(now).getTimezoneOffset())
  const today = g.day === gameDay(local)
  const dayExp = today ? g.dayExp : 0
  const left = today ? Math.max(0, RESTED_TURNS - g.dayTurns) : RESTED_TURNS
  const afterBreak = g.lastTurnAt > 0 && now - g.lastTurnAt >= BREAK_MS
  const gear = equipped(g)
  let art: AdventureModel['scene'] = null
  // One still frame of the band's quest scene (idle by the fire); a throw reaches heroPaneSafe, which logs it.
  if (scene) art = { w: size.w, h: size.h, px: makeScene('quest', size.w, size.h)({ t: 20_000, energy: 0, flash: null, game: gameView(g, [], null) }) }
  return {
    theme: journal ? 'journal' : 'moonlit',
    name: g.name ?? '勇者',
    title: ORIGINS[g.origin]?.name ?? '',
    level: lv,
    exp: lv >= LEVEL_CAP ? null : { value: cur, max: need, text: `${fmt(cur)} / ${fmt(need)}`, pct: `${Math.floor((cur / need) * 100)}%` },
    chapter: cleared ? { label: '第 1 部', land: '霧の王国 クリア' } : { label: `第 ${boss.chapter} 章`, land },
    boss: cleared ? null : { name: ch.boss, sprite: BOSS_SPRITES[boss.chapter - 1] ?? null, value: boss.hp, max: boss.max, text: `${fmt(Math.ceil(boss.hp))} / ${fmt(boss.max)}` },
    today: { value: Math.min(dayExp, DAY_TARGET), max: DAY_TARGET, text: `${fmt(dayExp)} / ${DAY_TARGET} EXP`, over: dayExp > DAY_TARGET },
    rested: { text: left > 0 ? `休息 ×2  あと ${left} ターン` : afterBreak ? '休息 ×2  次のターン' : '休息なし（60 分休むと戻る）', on: left > 0 || afterBreak },
    gear: [gear.sword, gear.shield].filter((it): it is Item => !!it).map((it) => ({ name: it.name, sprite: spriteOr(it.rare ? `${it.shape}Rare` : it.shape) ?? spriteOr(it.shape) })),
    party: joined(g).map((c) => ({ name: c.name, cls: c.cls, sprite: spriteOr(c.id) })),
    goals: nextGoals(g.ach, ACH_VERSION, 3).map((x) => ({ name: `${x.name} ${ROMAN[x.tier]}`, value: x.value, max: x.target, text: amount(x.id, x.value, x.target) })),
    recent: [...g.story],
    scene: art,
    paused: !g.on,
  }
}

// ---- the 実績 tab (W3-a; ACHIEVEMENTS §8, HERO-PANEL §2) --------------------------------------------

type Line = { text: string; style?: Record<string, unknown> }

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V']
const MEDALS = ['', '銅', '銀', '金', '白金', '伝説']
/** What a track's number counts, for 「642 / 1,000 ターン」. */
const UNITS: Record<string, string> = {
  turns_completed: 'ターン', active_days: '日', sessions: '回', active_work_hours: '分', qualifying_weeks: '週',
  monsters_defeated: '体', bosses_defeated: '体', exploration_steps: '歩', quests_completed: '回', chests_opened: '個',
  bestiary_unique: '種', equipment_unique: '種', cosmetics_unlocked: '個', companion_adventures: 'ターン', scenes_discovered: '章',
}

/** A tier as the 冒険の書 names it, 「冒険の足跡 II 銀」 (the medal in words, not by colour alone); a special by its name. */
export const entryName = (e: Pick<Entry, 'name' | 'tier'>) => (e.tier ? `${e.name} ${ROMAN[e.tier]} ${MEDALS[e.tier]}` : e.name)

const amount = (id: string, value: number, target: number) =>
  id.startsWith('player_level') ? `Lv ${fmt(value)} / ${fmt(target)}` : `${fmt(value)} / ${fmt(target)} ${UNITS[id.split('.')[0]] ?? ''}`.trim()

export const ACH_VIEWS: readonly { id: AchView; label: string }[] = [
  { id: 'overview', label: '概要' }, { id: 'progress', label: '進行中' }, { id: 'special', label: '特別' }, { id: 'done', label: '解除済み' },
]

/** A goal in two lines: its name and next tier, then a bar and the numbers. */
function goalLine(g: ReturnType<typeof nextGoals>[number], cols: number): Line[] {
  const nums = amount(g.id, g.value, g.target)
  return [{ text: `${g.name} ${ROMAN[g.tier]}` }, { text: `${bar(g.value, g.target, Math.max(4, Math.min(20, cols - width(nums) - 1)))} ${nums}` }]
}

/** The top of the 実績 tab: もうすぐ届く, the 2–3 nearest next tiers this version can unlock (planned ones never). */
export function goalLines(a: AchState, cols: number): Line[] {
  const goals = nextGoals(a, ACH_VERSION, 3)
  const lines: Line[] = [{ text: 'もうすぐ届く', style: { bold: true } }]
  if (!goals.length) lines.push({ text: 'この版の実績はすべて解除した', style: { dimColor: true } })
  for (const g of goals) lines.push(...goalLine(g, cols))
  return lines.map((l) => ({ ...l, text: cut(l.text, cols) }))
}

const shortDay = (day: string) => (/^\d{4}-\d{2}-\d{2}$/.test(day) ? `${Number(day.slice(5, 7))}/${Number(day.slice(8))} ` : '')

/** One view of the 実績 tab below its buttons. Only entries this version can unlock are counted or shown. */
export function achViewLines(a: AchState, view: AchView, cols: number): Line[] {
  const open = ENGINE.entries.filter((e) => isOpen(e.avail, ACH_VERSION))
  const done = new Set(doneEntries(a).map((e) => e.index))
  const specials = open.filter((e) => e.tier === 0)
  const lines: Line[] = []
  if (view === 'overview') {
    lines.push({ text: `解除 ${open.filter((e) => done.has(e.index)).length} / ${open.length}`, style: { bold: true } })
    lines.push({ text: [1, 2, 3, 4, 5].map((t) => `${MEDALS[t]} ${open.filter((e) => e.tier === t && done.has(e.index)).length}`).join('  ') })
    lines.push({ text: `特別 ${specials.filter((e) => done.has(e.index)).length} / ${specials.length}` })
    lines.push({ text: '最近の解除', style: { bold: true } })
    const recent = [...a.recent].reverse().filter(([i]) => ENGINE.entries[i]).slice(0, 5)
    if (!recent.length) lines.push({ text: 'まだない（最初のターンのあとに）', style: { dimColor: true } })
    for (const [i, day] of recent) lines.push({ text: `◆ ${shortDay(day)}${entryName(ENGINE.entries[i])}` })
  } else if (view === 'progress') {
    const goals = nextGoals(a, ACH_VERSION, ENGINE.tracks.length)
    if (!goals.length) lines.push({ text: 'この版で進められる実績はない', style: { dimColor: true } })
    for (const g of goals) lines.push(...goalLine(g, cols))
  } else if (view === 'special') {
    lines.push({ text: `特別 ${specials.filter((e) => done.has(e.index)).length} / ${specials.length}`, style: { bold: true } })
    for (const e of specials) lines.push(done.has(e.index) ? { text: `◆ ${e.name}` } : { text: `◇ ${e.name}`, style: { dimColor: true } })
  } else {
    const got = open.filter((e) => done.has(e.index))
    lines.push({ text: `解除済み ${got.length}`, style: { bold: true } })
    if (!got.length) lines.push({ text: 'まだない', style: { dimColor: true } })
    for (const e of got) lines.push({ text: `◆ ${entryName(e)}` })
  }
  return lines.map((l) => ({ ...l, text: cut(l.text, cols) }))
}

/** The 実績 tab's top card (panel-svg.ts `achSvg`): the same counts as the 概要 view, the medals, the nearest goals. */
export function achModel(a: AchState, journal: boolean): AchModel {
  const open = ENGINE.entries.filter((e) => isOpen(e.avail, ACH_VERSION))
  const done = new Set(doneEntries(a).map((e) => e.index))
  const specials = open.filter((e) => e.tier === 0)
  return {
    theme: journal ? 'journal' : 'moonlit',
    done: open.filter((e) => done.has(e.index)).length,
    open: open.length,
    medals: [1, 2, 3, 4, 5].map((t) => open.filter((e) => e.tier === t && done.has(e.index)).length),
    specials: { done: specials.filter((e) => done.has(e.index)).length, open: specials.length },
    goals: nextGoals(a, ACH_VERSION, 3).map((x) => ({ name: `${x.name} ${ROMAN[x.tier]}`, value: x.value, max: x.target, text: amount(x.id, x.value, x.target) })),
  }
}

/** One 実績 view as its card draws it (panel-svg.ts `achViewSvg`): the same entries as `achViewLines`. */
export function achViewModel(a: AchState, view: AchView, journal: boolean): AchViewModel {
  const open = ENGINE.entries.filter((e) => isOpen(e.avail, ACH_VERSION))
  const done = new Set(doneEntries(a).map((e) => e.index))
  const specials = open.filter((e) => e.tier === 0)
  const theme = journal ? 'journal' : 'moonlit'
  if (view === 'overview') {
    const recent = [...a.recent].reverse().filter(([i]) => ENGINE.entries[i]).slice(0, 5)
    return { theme, view, title: '最近の解除', empty: 'まだない（最初のターンのあとに）',
      rows: recent.map(([i, day]) => ({ name: entryName(ENGINE.entries[i]), tier: ENGINE.entries[i].tier, done: true, day: shortDay(day).trim() })) }
  }
  if (view === 'progress') {
    return { theme, view, title: '進行中', empty: 'この版で進められる実績はない',
      rows: nextGoals(a, ACH_VERSION, ENGINE.tracks.length).map((x) => ({ name: `${x.name} ${ROMAN[x.tier]}`, tier: x.tier, done: false, value: x.value, max: x.target, text: amount(x.id, x.value, x.target) })) }
  }
  if (view === 'special') {
    return { theme, view, title: `特別 ${specials.filter((e) => done.has(e.index)).length} / ${specials.length}`, empty: 'この版の特別はない',
      rows: specials.map((e) => ({ name: e.name, tier: 0, done: done.has(e.index) })) }
  }
  const got = open.filter((e) => done.has(e.index))
  return { theme, view, title: `解除済み ${got.length}`, empty: 'まだない', rows: got.map((e) => ({ name: e.tier ? `${e.name} ${ROMAN[e.tier]}` : e.name, tier: e.tier, done: true })) }
}

// ---- the 設定 tab (W3-b; HERO-PANEL §2) ---------------------------------------------------------------

/** One switch of the 設定 tab: its name, what it is now, the button's action, and a hint line. */
export function settingRows(hero: Hero, g: GameState): { key: Setting; name: string; now: string; action: string; next: boolean; hint: string }[] {
  const toast = toastOn(hero, g)
  return [
    { key: 'entry', name: '入口', now: g.ui.entry ? '表示' : 'なし', action: g.ui.entry ? '隠す' : '出す', next: !g.ui.entry, hint: 'バンドの上の 冒険の書 ▸' },
    { key: 'hud', name: 'HUD', now: g.hud ? '表示' : 'なし', action: g.hud ? '隠す' : '出す', next: !g.hud, hint: '入口がないときの Lv と EXP' },
    { key: 'toast', name: '通知', now: toast ? 'オン' : 'オフ', action: toast ? 'オフにする' : 'オンにする', next: !toast, hint: 'レベルアップのトースト' },
    { key: 'journal', name: 'テーマ', now: themeOf(g.ui.journal).name, action: g.ui.journal ? '月夜にする' : '手帳にする', next: !g.ui.journal, hint: g.ui.journal ? '明るい紙の手帳' : '暗い月夜（はじめの見た目）' },
    { key: 'on', name: 'ゲーム', now: g.on ? '進行中' : '停止中', action: g.on ? '一時停止' : '再開', next: !g.on, hint: g.on ? '止めると EXP は増えない' : '再開すると次のターンから' },
  ]
}

/** 状態: why the game is paused for this session, a save not written yet; else all is well. */
export const statusLines = (hero: Hero) => {
  const n = notes(hero.safety)
  return n.length ? n : ['正常に動いています']
}

/** The pane, drawn safely: a throw while drawing counts as a game-code error, and a plain page says so. */
export async function heroPaneSafe($: any, e: any, hero: Hero) {
  try {
    return await heroPaneRender($, e, hero)
  } catch (err) {
    heroError(hero, 'pane', err)
    const { Box, Text } = $.ui.resolve(e) as any
    return h(Box, { flexDirection: 'column' },
      h(Text, { key: 'pane-error', bold: true }, '冒険の書を表示できなかった'),
      ...statusLines(hero).map((l, i) => h(Text, { key: `pane-note${i}`, wrap: 'wrap', dimColor: true }, l)))
  }
}

/** The pane: the 冒険, 実績 or 設定 tab, or the demo, or the reset question. Reads the hero counter, so only a change redraws it. */
export async function heroPaneRender($: any, e: any, hero: Hero) {
  // Svg: the desktop's (and mobile's) vector leaf; the terminal has none and gets the text lines.
  const { Box, Text, Button, Svg, Client } = $.ui.resolve(e) as any
  await $.state.get({ plugin: 'pixelband', key: 'hero' })
  // The look (themes.ts) follows the real record's choice, even while a demo plays: the pane's ground and its colours.
  // No padding: 32 columns are tight already (the 実績 tab's medal line needs 31).
  const th = themeOf(hero.game.ui.journal)
  hero.draws.n++
  const cols = Math.max(16, Number(e.props?.bodyColumns) || 32)
  const root = { flexDirection: 'column' } // no ground: the app's own shows through
  // A line's style in the theme's colours: dim → the theme's secondary text, bold → its accent, green / yellow → good / warn.
  const paint = (style: Record<string, unknown> = {}) => {
    const { dimColor, color, ...rest } = style
    const c = color === 'green' ? th.good : color === 'yellow' ? th.warn : typeof color === 'string' ? color : dimColor ? th.sub : rest.bold ? th.accent : th.text
    return { ...rest, color: c }
  }
  const now = Number(await $.clock.now())
  // A line; one holding a bar draws its fill and track in the theme's colours (a boss's HP in the HP colour).
  const text = (key: string, t: string, style: Record<string, unknown> = {}) => {
    const line = cut(t, cols)
    const b = splitBar(line)
    if (!b) return h(Text, { key, wrap: 'truncate-end', ...paint(style) }, line)
    return h(Text, { key, wrap: 'truncate-end', ...paint(style) },
      b.head, h(Text, { color: /^HP/.test(b.head) ? th.hp : th.fill }, b.fill), h(Text, { color: th.track }, b.track), b.tail)
  }
  const row = (...kids: unknown[]) => h(Box, { flexDirection: 'row', columnGap: 1 }, ...kids)
  const wrapRow = (...kids: unknown[]) => h(Box, { flexDirection: 'row', flexWrap: 'wrap', columnGap: 1 }, ...kids)
  const primary = (on: boolean) => (on ? { variant: 'primary' } : {})
  // A card's markup: with the motion on the first draw after its content changed (and within 400 ms of it, for the
  // host's own second draw of an opening pane), else the still, the same markup as last time, so a reload shows no change.
  const cardsOnce = (key: string, make: (play: boolean) => string) => {
    const still = make(false)
    const last = hero.cards[key]
    if (!last || last.still !== still) { hero.cards[key] = { still, at: now }; return make(true) }
    return now - last.at < 400 ? make(true) : still
  }
  // A card as an Svg with its size given in CSS pixels. Without a size the desktop sizes the image only once it has
  // loaded: each reload drew it 0 rows tall for a moment, the pane's rows changed, the pane was drawn again and the image
  // reloaded again — the flicker that never stopped (Ghostwire v0.4.1 had the same; its fix is this one).
  // The desktop draws the cards in a Client (cards-client.tsx): the surface keeps it across redraws, so nothing reloads
  // and the motion plays once inside it. Mobile has no Client and keeps the Svg; the terminal, the text lines.
  const surf = String((e as any).surface ?? '')
  const client = !!Client && (surf === 'desktop' || surf === 'vscode')
  const cardsClient = (key: string, c: CardsProps, alt: string[]) =>
    h(Client, { key, module: './cards-client.tsx', props: JSON.parse(JSON.stringify({ ...c, alt })) })
  const cardSvg = (key: string, source: string, alt: string) => {
    const size = /^<svg[^>]* width="(\d+(?:\.\d+)?)" height="(\d+(?:\.\d+)?)"/.exec(source)
    return h(Svg, { key, source, alt, ...(size ? { width: Number(size[1]), height: Number(size[2]) } : {}) })
  }

  if (hero.mode === 'reset') {
    return h(Box, root,
      text('q1', '冒険の記録を消して', { bold: true }),
      text('q2', 'Lv 1 から始め直しますか？', { bold: true }),
      text('q3', `今は Lv ${levelOf(hero.game.exp)}・${fmt(hero.game.exp)} EXP`, { dimColor: true }),
      row(
        h(Button, { key: 'hero-reset-yes', label: '消して始め直す', onPress: () => { pressed(hero, 'reset', () => resetGame(hero).finally(() => { hero.mode = 'play'; redraw(hero) })) } }),
        h(Button, { key: 'hero-reset-no', variant: 'primary', label: 'やめる', onPress: () => { hero.mode = 'play'; redraw(hero) } }),
      ),
      text('q4', 'すべてのセッションの記録が消える。設定は残る', { dimColor: true }))
  }
  if (hero.mode === 'world') {
    const g = hero.game
    const para = (key: string, t: string, style: Record<string, unknown> = {}) => h(Text, { key, wrap: 'wrap', ...paint(style) }, t)
    return h(Box, { ...root, rowGap: 1 },
      h(Box, { flexDirection: 'column' },
        text('w-title', 'v0.7.0「旅立ち」', { bold: true }),
        para('w-now', g.world === 'test' ? 'いまはテストの世界で遊んでいる' : 'いまの記録はテスト用の世界のもの'),
        text('w-lv', `Lv ${levelOf(g.exp)}・${fmt(g.n.turns)} ターン`, { dimColor: true })),
      h(Box, { flexDirection: 'column' }, ...WORLD_PANE.real.map((l, i) => para(`w-what${i}`, l))),
      h(Box, { flexDirection: 'column' }, ...WORLD_PANE.kept.map((l, i) => para(`w-keep${i}`, l, { dimColor: true }))),
      h(Box, { flexDirection: 'column' },
        h(Button, { key: 'hero-world-real', label: WORLD_PANE.realLabel, onPress: () => { pressed(hero, 'real world', () => heroBeginReal(hero)) } }),
        h(Button, { key: 'hero-world-test', variant: 'primary', label: WORLD_PANE.testLabel, onPress: () => { pressed(hero, 'test world', () => heroKeepTest(hero)) } })),
      h(Box, { flexDirection: 'column' }, ...WORLD_PANE.later.map((l, i) => para(`w-later${i}`, l, { dimColor: true }))))
  }
  const demo = hero.mode === 'demo' && hero.demo
  const g = demo ? hero.demo!.state : hero.game
  // The tabs (keys 1–3); the one shown is the primary button, 「●」 marks one with something new.
  const tabs = row(
    h(Button, { key: 'hero-tab-adventure', label: '冒険', hotkey: '1', ...primary(hero.tab === 'adventure'), onPress: () => { pressed(hero, 'tab', () => heroTab(hero, 'adventure')) } }),
    h(Button, { key: 'hero-tab-ach', label: g.unseen.ach ? '● 実績' : '実績', hotkey: '2', ...primary(hero.tab === 'ach'), onPress: () => { pressed(hero, 'tab', () => heroTab(hero, 'ach')) } }),
    h(Button, { key: 'hero-tab-settings', label: askWorld(hero.game) ? '● 設定' : '設定', hotkey: '3', ...primary(hero.tab === 'settings'), onPress: () => { pressed(hero, 'tab', () => heroTab(hero, 'settings')) } }),
  )
  const top = [tabs, demo ? text('demo', 'デモ（保存しない）', { color: 'yellow', bold: true }) : null]
  const warn = notes(hero.safety)
  if (hero.tab === 'settings') {
    // Sections as cards (DS02 / DS01): a heading in the accent, then a rounded box with the look's own ground, so
    // its text takes the look's colours. Each switch: its name, what it is now and the button on one line, a hint below.
    const inner = cols - 6 // the card's border and padding (2 each side, as the 冒険 and 実績 cards)
    const ink = (style: Record<string, unknown> = {}) => {
      const { dimColor, color, ...rest } = style
      return { ...rest, color: color === 'yellow' ? th.warn : dimColor ? th.cardSub : rest.bold ? th.cardAccent : th.cardText }
    }
    const ctext = (key: string, t: string, style: Record<string, unknown> = {}) => h(Text, { key, wrap: 'truncate-end', ...ink(style) }, cut(t, inner))
    const section = (key: string, title: string, ...kids: unknown[]) => h(Box, { key: `${key}-sec`, flexDirection: 'column' },
      h(Text, { key, bold: true, color: th.accent }, `◆ ${title}`),
      h(Box, { flexDirection: 'column', borderStyle: 'round', borderColor: th.line, backgroundColor: th.card, paddingX: 2, rowGap: 1 }, ...kids))
    const line = (key: string, name: string, now: string, button: unknown, hint: string) => h(Box, { key: `${key}-row`, flexDirection: 'column' },
      h(Box, { flexDirection: 'row', columnGap: 1, alignItems: 'center' },
        h(Box, { width: 7, flexShrink: 0 }, h(Text, { key: `${key}-name`, wrap: 'truncate-end', color: th.cardText, bold: true }, name)),
        h(Box, { flexGrow: 1 }, h(Text, { key: `${key}-now`, wrap: 'truncate-end', color: th.cardAccent }, now)),
        button),
      ctext(`${key}-hint`, hint, { dimColor: true }))
    const real = hero.game // the switches act on the real record, even while a demo plays
    const rowsOf = (keys: readonly Setting[]) => settingRows(hero, real).filter((r) => keys.includes(r.key)).map((r) =>
      line(`set-${r.key}`, r.name, r.now, h(Button, { key: `set-${r.key}`, label: r.action, onPress: () => { pressed(hero, 'setting', () => heroSetting(hero, r.key, r.next)) } }), r.hint))
    return h(Box, { ...root, rowGap: 1 },
      ...top,
      section('set-title', '表示', ...rowsOf(['entry', 'hud', 'journal'])),
      section('set-game', '冒険', ...rowsOf(['toast', 'on']),
        line('set-world', '世界', real.world === 'real' ? '本番' : 'テスト',
          real.world === 'real' ? null : h(Button, { key: 'set-world', label: '本番を始める…', onPress: () => { pressed(hero, 'world', () => heroAsk(hero, 'world')) } }),
          real.world === 'real' ? 'v0.7.0 からの本番の世界' : 'テストの記録は本番を始めると消える')),
      section('set-more', 'そのほか',
        h(Box, { flexDirection: 'row', flexWrap: 'wrap', columnGap: 1, rowGap: 1 },
          h(Button, { key: 'set-menu', label: 'pixelband メニュー', onPress: () => { Promise.resolve(hero.io?.menu()).catch((err) => log(hero, 'menu', err)) } }),
          h(Button, { key: 'set-reset', label: '冒険の記録を消す…', onPress: () => { pressed(hero, 'reset', () => heroAsk(hero, 'reset')) } })),
        ctext('set-more-hint', 'バンドの見た目は pixelband メニューで', { dimColor: true })),
      section('set-status', '状態',
        h(Box, { flexDirection: 'column' },
          ...statusLines(hero).map((l, i) => h(Text, { key: `set-note${i}`, wrap: 'wrap', ...ink(warn.length ? { color: 'yellow' } : { dimColor: true }) }, l)),
          // how often the pane drew since this session began: a check for redraw loops (PLAN 29)
          ctext('set-draws', `描画 ${hero.draws.n}・フォーカス ${hero.draws.focus}（止めた ${hero.draws.kept}）・スクロール ${hero.draws.scroll}`, { dimColor: true }),
          ...(demo ? [h(Text, { key: 'demo-note', wrap: 'wrap', ...ink({ dimColor: true }) }, '切り替えは本当の記録に入る（デモには入らない）')] : []))),
    )
  }
  const bottom = [
    ...warn.map((l, i) => h(Text, { key: `note${i}`, wrap: 'wrap', ...paint({ color: 'yellow' }) }, l)),
    demo ? h(Text, { key: 'demo-note', wrap: 'wrap', ...paint({ dimColor: true }) }, hero.demo!.note) : null,
    demo ? row(h(Button, { key: 'hero-demo-exit', label: '本当の記録に戻る', onPress: () => { hero.mode = 'play'; hero.demo = null; redraw(hero); entryChanged(hero) } })) : null,
    g.on ? null : text('off', 'ゲームは止まっている', { dimColor: true }),
  ]
  if (hero.tab === 'ach') {
    const done = doneEntries(g.ach).filter((x) => isOpen(x.avail, ACH_VERSION)).length
    // The desktop draws the counts, the medals and the goals as a card (alt: the same lines as the terminal's).
    const goalAlt = goalLines(g.ach, cols).map((l) => l.text)
    const head = client
      ? [cardsClient('ach-cards', achCards(achModel(g.ach, hero.game.ui.journal), cols), goalAlt)]
      : Svg
      ? [cardSvg('ach-cards', cardsOnce('ach', (play) => achSvg(achModel(g.ach, hero.game.ui.journal), play)), goalLines(g.ach, cols).map((l) => l.text).join('\n'))]
      : goalLines(g.ach, cols).map((l, i) => text(`goal${i}`, l.text, l.style))
    return h(Box, { ...root, ...(Svg || client ? { rowGap: 1 } : {}) },
      ...top,
      ...head,
      wrapRow(...ACH_VIEWS.map((v) => h(Button, {
        key: `ach-view-${v.id}`, label: v.id === 'done' ? `${v.label} ${done}` : v.label, ...primary(hero.achView === v.id),
        onPress: () => { hero.achView = v.id; delete hero.cards.achView; redraw(hero) },
      }))),
      ...(client
        ? [cardsClient('ach-view-cards', achViewCards(achViewModel(g.ach, hero.achView, hero.game.ui.journal), cols), achViewLines(g.ach, hero.achView, cols).map((l) => l.text))]
        : Svg
        ? [cardSvg('ach-view-cards', cardsOnce('achView', (play) => achViewSvg(achViewModel(g.ach, hero.achView, hero.game.ui.journal), play)), achViewLines(g.ach, hero.achView, cols).map((l) => l.text).join('\n'))]
        : achViewLines(g.ach, hero.achView, cols).map((l, i) => text(`ach${i}`, l.text, l.style))),
      ...bottom,
    )
  }
  const lines = adventureLines(g, now, cols)
  // The desktop draws the 冒険 tab as cards (panel-svg.ts): sizes, spacing, thick bars and the pixel art the pane's
  // Text can't. Its alt is the same lines the terminal shows, so a reader that can't see it gets every fact.
  if (client || Svg) {
    const altLines = [...lines.map((l) => l.text), ...(g.story.length ? ['最近', ...g.story] : [])]
    const alt = altLines.join('\n')
    return h(Box, { ...root, rowGap: 1 },
      ...top,
      client
        ? cardsClient('adventure-cards', adventureCards(adventureModel(g, now, hero.game.ui.journal, true, { w: cols - 6, h: 16 }), cols, sceneFrames(g, cols - 6, 16)), altLines)
        : cardSvg('adventure-cards', cardsOnce('adventure', (play) => adventureSvg(adventureModel(g, now, hero.game.ui.journal), play)), alt),
      ...bottom,
    )
  }
  return h(Box, root,
    ...top,
    ...lines.map((l, i) => text(`l${i}`, l.text, l.style)),
    g.story.length ? text('recent', '最近', { bold: true }) : null,
    ...g.story.map((l, i) => h(Text, { key: `story${i}`, wrap: 'wrap', ...paint() }, l)),
    ...bottom,
  )
}

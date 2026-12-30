import { describe, expect, mock, test, tier } from 'claude-code/testing'
import { applyTurn, DAY_TARGET, expAt, gameDay, levelOf, loadGame, localStamp, newGame, PART1_GATES, type GameState, type Turn } from '../hooks/game'
import { heroFocus, achEvents, achViewLines, ACH_VERSION, askWorld, statusLines, HERO_RULES, bandEvents, heroSetting, prologueOf, demoRun, foesFelled, gameView, goalLines, heroSessionStart, heroStartClosed, heroTurnComplete, hudText, isFresh, WELCOME_MS, type Hero, isTestCommand, midFoeOf, newHero, planSteps, playTurn, storyOf, toolKind, width, type Happening } from '../hooks/hero'
import { availableEntries, doneEntries, isDone, loadAch, nextGoals } from '../hooks/achievements'
import { better, ensureWorld, equipped, itemOf, joined, makeSeed, ORIGINS, ownedCount, ownedItems, party, regionOf, stepJourney, type Item } from '../hooks/journey'
import { makeScene, partyCount } from '../hooks/scenes'
import { BASE_KEY, SHARD_PREFIX, shown as replayShown, view, type Snapshot } from '../hooks/shards'
import { COMPANION_JOINS, WELCOME, FOE_NAMES, ITEM_FOUND, KNOCKDOWN, MIDBOSS_FALLS, PROLOGUES, RECOVERY, REGION_OPENINGS } from '../hooks/texts'
import { splitBar, THEMES } from '../hooks/themes'

tier('user')

const T0 = Date.UTC(2026, 9, 22, 1, 0) // 10:00 JST
const LOCAL0 = localStamp(T0, new Date(T0).getTimezoneOffset())
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)) }
const SESSION = { surface: 'desktop', isInteractive: false, cwd: '/work' } as const
const HERO_PANE = (bodyColumns = 32) => ({
  plugin: 'pixelband', surface: 'desktop', component: 'Pane', requestId: 'pixelband-hero',
  props: { title: '冒険の書', isFocused: true, bodyColumns, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
}) as const
const band = (surface: 'terminal' | 'desktop') => ({
  plugin: 'pixelband', surface, component: 'AbovePrompt',
  props: { hasSurvey: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} },
}) as const
const pix = (args: string) => ({ command: 'pixelband', args }) as any
let turnNo = 0
// Every turn has its own id, as the engine's do (an id sent again is the same turn: it counts once).
const complete = (o: Record<string, unknown> = {}) => ({ answer: 'x', durationMs: 5_000, isAborted: false, turnId: `t${++turnNo}`, reason: 'answer', ...o }) as any

/** What the pane and band show of a store: the base `game` plus every session's shard (W3-b); undefined when empty. */
export function shownOf(db: Map<string, unknown>): GameState | undefined {
  const shards = Object.fromEntries([...db].filter(([k]) => k.startsWith(SHARD_PREFIX)))
  if (!db.has(BASE_KEY) && !Object.keys(shards).length) return undefined
  const snap: Snapshot = { base: db.get(BASE_KEY), baseOk: true, shards, lock: db.get('game:lock'), problems: [] }
  return replayShown(view(snap, HERO_RULES), HERO_RULES).state
}

/** The engine beneath the mod, with the game's pieces on show: saves, toasts, logs, panes, pane redraws. */
function world(on: any, opts: { saved?: Record<string, unknown>; surfaces?: string[]; failSave?: boolean; sid?: { v: string }; failOnce?: string[] } = {}) {
  const db = new Map<string, unknown>(Object.entries(opts.saved ?? {}))
  const surfaces = opts.surfaces ?? ['desktop']
  const toasts: string[] = []
  const logs: string[] = []
  const panes: any[] = []
  const closed: any[] = []
  const heroBumps: any[] = []
  const tools: Record<string, { isError?: boolean }> = {}
  on('session.start', ($: any, e: any) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: '/work' }))
  on('session.id', () => ({ value: opts.sid?.v ?? 'sess1234abcd' }))
  on('session.surfaces', () => ({ value: surfaces }))
  on('command.register', ($: any, e: any) => ({ value: { command: e.name } }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('state.set', ($: any, e: any, next: any) => { if (e.key === 'hero') heroBumps.push(e); return next(e) })
  on('ui.blit', () => ({ value: undefined }))
  on('ui.toast', ($: any, e: any) => { toasts.push(String(e.text ?? e.message ?? JSON.stringify(e))); return { value: undefined } })
  on('ui.log', ($: any, e: any) => { logs.push(String(e.text ?? e.message ?? JSON.stringify(e))); return { value: undefined } })
  const open = new Set<string>()
  on('ui.open', ($: any, e: any) => { panes.push(e); open.add(e.id); return { value: { isPlaced: true } } })
  on('ui.close', ($: any, e: any) => { closed.push(e); open.delete(e.id); return { value: undefined } })
  on('ui.panes', () => ({ value: [...open].map((id) => ({ id, title: id, isShown: true, isFocused: false, isPlaced: true })) }))
  on('turn.start', ($: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', ($: any, e: any) => ({ text: e.answer }))
  on('tool.call', ($: any, e: any) => ({ result: { stdout: '' }, isError: !!tools[String(e.tool_use_id)]?.isError }))
  on('ui.render', { component: 'AbovePrompt' }, ($: any, e: any) => { const { Text } = $.ui.resolve(e); return h(Text, {}, 'core') })
  on('store.get', ($: any, e: any) => ({ value: db.get(e.key) }))
  const sets: string[] = []
  const failOnce = [...(opts.failOnce ?? [])] // key prefixes whose next write is refused once (a full store)
  on('store.set', ($: any, e: any) => {
    const once = failOnce.findIndex((k) => e.key.startsWith(k))
    if (once >= 0) { failOnce.splice(once, 1); return { deny: 'store over 4 MiB' } }
    if (opts.failSave) return { deny: 'disk full' }
    sets.push(e.key); db.set(e.key, structuredClone(e.value)); return { value: undefined }
  })
  on('store.delete', ($: any, e: any) => { db.delete(e.key); return { value: undefined } })
  on('store.keys', () => ({ value: [...db.keys()] }))
  mock.env(on, { HOME: '/Users/me', TMPDIR: '/tmp' })
  const clock = mock.clock(on, { now: T0 })
  return { db, toasts, logs, panes, closed, heroBumps, tools, clock, sets, game: () => shownOf(db) }
}

/** A shared store as plain functions, and the clock and session a Hero's io needs (two sessions = two of these). */
export function memIo(db: Map<string, unknown>, sid: string, now = { t: T0 }, fail: { set?: (key: string) => boolean } = {}) {
  return {
    now: async () => now.t,
    sessionId: async () => sid,
    surfaces: async () => ['desktop'],
    store: {
      get: async (k: string) => structuredClone(db.get(k)),
      set: async (k: string, v: unknown) => { if (fail.set?.(k)) throw new Error('store over 4 MiB'); db.set(k, structuredClone(v)) },
      del: async (k: string) => { db.delete(k) },
      keys: async () => [...db.keys()],
    },
  }
}

// The pane's text: every Text, and the lines of a card's alt (the desktop draws the 冒険 tab as an Svg; its alt holds the same lines)
const lines = async (pane: any) => [
  ...(await pane.findAll({ type: 'Text' })).map((t: any) => String(t.text)),
  ...(await pane.findAll({ type: 'Svg' })).flatMap((t: any) => String(t.props.alt).split('\n')),
  ...(await pane.findAll({ type: 'Client' })).flatMap((t: any) => (t.props.props?.alt ?? []).map(String)),
]
let callNo = 0
const call = ($: any, tool: string, args: Record<string, unknown> = {}, agentId?: string) =>
  $.tool.call({ tool, tool_use_id: `c${++callNo}`, ...args, ...(agentId ? { agentId } : {}) } as any)

describe('signal rules', () => {
  test('test runs are told from other commands', () => {
    for (const c of ['npm test', 'npm run test -- --watch=false', 'pnpm test', 'bun test', 'pytest -q', 'cd x && npx vitest run', 'go test ./...',
      'cargo test', 'python -m pytest', 'python3 -m unittest discover', 'node --test', '"$CLI" plugin test mod-dev', 'yarn test']) {
      expect(isTestCommand(c), c).toBe(true)
    }
    for (const c of ['test -f a.txt', 'grep test src', 'ls tests/', 'cat hooks/test.ts', 'git commit -m "add tests"', 'echo testing', undefined]) {
      expect(isTestCommand(c), String(c)).toBe(false)
    }
  })

  test('tool kinds for the stats', () => {
    expect(toolKind('Edit')).toBe('edits')
    expect(toolKind('Write')).toBe('edits')
    expect(toolKind('Grep')).toBe('reads')
    expect(toolKind('Bash')).toBe('runs')
    expect(toolKind('mcp__x__y')).toBe(null)
  })

  test('TodoWrite: each item counts once, however often the list is sent', () => {
    const hero = newHero()
    const todos = (...st: string[]) => ({ tool: 'TodoWrite', todos: st.map((status, i) => ({ content: `step ${i}`, status, activeForm: '' })) })
    expect(planSteps(hero, todos('in_progress', 'pending'))).toBe(0)
    expect(planSteps(hero, todos('completed', 'in_progress'))).toBe(1)
    expect(planSteps(hero, todos('completed', 'in_progress'))).toBe(0)
    expect(planSteps(hero, todos('completed', 'completed'))).toBe(1)
  })

  test('TaskUpdate: a task marked completed counts once', () => {
    const hero = newHero()
    expect(planSteps(hero, { tool: 'TaskUpdate', taskId: '3', status: 'in_progress' })).toBe(0)
    expect(planSteps(hero, { tool: 'TaskUpdate', taskId: '3', status: 'completed' })).toBe(1)
    expect(planSteps(hero, { tool: 'TaskUpdate', taskId: '3', status: 'completed' })).toBe(0)
  })

  test('the desktop plan tool: advance, done and a resent list count each step once', () => {
    const hero = newHero()
    const tool = 'mcp__ccd_turn__update_plan'
    const items = [{ content: 'a', status: 'in_progress' }, { content: 'b', status: 'pending' }, { content: 'c', status: 'pending' }]
    expect(planSteps(hero, { tool, items, scope: 'first_task' })).toBe(0)
    expect(planSteps(hero, { tool, advance: true })).toBe(1)          // a done, b starts
    expect(planSteps(hero, { tool, done: [2], start: 3 })).toBe(1)    // b done
    expect(planSteps(hero, { tool, items: items.map((i) => ({ ...i, status: i.content === 'c' ? 'in_progress' : 'completed' })), scope: 'continuation' })).toBe(0)
    expect(planSteps(hero, { tool, advance: true })).toBe(1)          // c done
    expect(planSteps(hero, { tool: 'Read' })).toBe(0)
  })
})

describe('turns and the save', () => {
  test('a main turn with a surface attached earns EXP from its signals, and is saved once', async ($, on) => {
    const w = world(on)
    await $.session.start(SESSION)
    await $.turn.start({ text: 'go', turnId: 't1' } as any)
    await call($, 'Read', { file_path: '/a' })
    await call($, 'Edit', { file_path: '/a' })
    await call($, 'Bash', { command: 'npm test' })
    w.tools[`c${callNo + 1}`] = { isError: true }
    await call($, 'Bash', { command: 'false' })                         // a failed call counts nothing
    await call($, 'Read', { file_path: '/b' }, 'agent-1')               // a subagent's call counts nothing
    await call($, 'mcp__ccd_turn__update_plan', { items: [{ content: 'x', status: 'completed' }], scope: 'first_task' })
    expect(w.game()).toBeUndefined()                            // nothing saved mid-turn
    await $.turn.complete(complete({ durationMs: 40_000 }))
    const g = w.game()
    // Expected: the engine's own sum for those signals (4 successes, 1 step, a test run, 40 s), rested ×2.
    const want = applyTurn(newGame(), { reason: 'answer', durationMs: 40_000, now: T0, local: LOCAL0, tools: 4, steps: 1, tests: 1 }).state
    expect(g?.exp).toBe(want.exp)
    expect(g?.exp).toBe((10 + 2 + 4 + 3 + 3) * 2)
    expect(g?.n.turns).toBe(1)
    expect(g?.n.edits).toBe(1)
    expect(g?.n.reads).toBe(1)
    expect(g?.n.runs).toBe(1)
    expect(g?.n.tests).toBe(1)
    expect(w.heroBumps.length).toBe(1)                                 // the pane redraws once, for the turn
  })

  test('subagent turns, turns with no surface, and token usage earn nothing extra', async ($, on) => {
    const surfaces: string[] = ['desktop']
    const w = world(on, { surfaces })
    await $.session.start(SESSION)
    await $.turn.complete(complete({ agentId: 'agent-1' }))
    expect(w.game()).toBeUndefined()
    surfaces.length = 0                                                // a -p run: nothing drawing
    await $.turn.complete(complete())
    expect(w.game()).toBeUndefined()
    surfaces.push('desktop')
    await $.turn.complete(complete({ usage: { input_tokens: 10, output_tokens: 10 } }))
    const small = w.game()!.exp
    await $.turn.complete(complete({ usage: { input_tokens: 9_000_000, output_tokens: 900_000 } }))
    expect(w.game()!.exp - small).toBe(small)                 // 10× tokens (and more): the same EXP
  })

  test('an error turn earns a little, and the next finished turn is a recovery', async ($, on) => {
    const w = world(on)
    await $.session.start(SESSION)
    for (let i = 0; i < 3; i++) await $.turn.complete(complete())     // use up the rested turns
    const before = w.game()!.exp
    await $.turn.complete(complete({ reason: 'error' }))
    const afterErr = w.game()!.exp
    expect(afterErr - before).toBe(2)
    await $.turn.complete(complete())
    const g = w.game()!
    expect(g.exp - afterErr).toBe(10 + 5)
    expect(g.n.recovers).toBe(1)
  })

  test('progress is read back from the store in a new session, and another session\'s turns are kept', async ($, on) => {
    const saved = { ...newGame(), exp: 500, day: gameDay(LOCAL0), dayTurns: 5, dayExp: 300, lastTurnAt: T0 - 60_000 }
    const w = world(on, { saved: { game: saved } })
    await $.session.start(SESSION)
    // Another session saves meanwhile: this turn builds on that, not on what was read at start.
    w.db.set('game', { ...saved, exp: 600 })
    await $.turn.complete(complete())
    expect(w.game()!.exp).toBe(610)
  })

  test('a save that fails is logged, and the turn still ends normally', async ($, on) => {
    const w = world(on, { failSave: true })
    await $.session.start(SESSION)
    const r: any = await $.turn.complete(complete())
    expect(r.text).toBe('x')
    expect(w.logs.some((l) => /pixelband quest: save.*disk full/.test(l)), w.logs.join('\n')).toBe(true)
  })
})

describe('the 冒険の書 entry', () => {
  test('in the terminal: a keyed button row with hotkey b above the art; one press toggles once', async ($, on) => {
    const w = world(on)
    await $.session.start({ ...SESSION, surface: 'terminal' })
    await $.command.run(pix('scene quest'))
    const ui = await $.ui.mount(band('terminal'))
    const btn = await ui.find({ key: 'pb-hero' })
    expect(btn?.props.label).toBe('冒険の書 ▸')
    expect(btn?.props.hotkey).toBe('b')
    expect((await ui.find({ key: 'art' }))?.props.columns).toBe(80)   // the art keeps the full width
    await ui.press({ key: 'pb-hero' })
    expect(w.panes.filter((p) => p.id === 'pixelband-hero').length).toBe(1)
    expect(w.panes[w.panes.length - 1].title).toBe('冒険の書')
    await ui.press({ key: 'pb-hero' })                                  // the same click arriving twice: ignored
    expect(w.closed.length).toBe(0)
    await w.clock.advance(600)
    await ui.press({ key: 'pb-hero' })
    expect(w.closed.some((p) => p.id === 'pixelband-hero')).toBe(true)
    expect(w.toasts).toEqual(['冒険の書を開いた', '冒険の書を閉じた'])
    await ui.unmount()
  })

  test('on the desktop: a Client with its own button key; its message opens the pane', async ($, on) => {
    const w = world(on)
    await $.session.start(SESSION)
    await $.command.run(pix('scene quest'))
    const ui = await $.ui.mount(band('desktop'))
    const client = await ui.find({ key: 'pb-hero-client' })
    expect(client?.type).toBe('Client')
    expect((client?.props.props as any).key).toBe('pb-hero-client-button')
    await ui.post({ kind: 'toggle' }, { in: 'pb-hero-client' })
    expect(w.panes.some((p) => p.id === 'pixelband-hero')).toBe(true)
    await ui.unmount()
  })
})

describe('the 冒険 tab', () => {
  test('fits 32 columns: Lv, EXP bar and numbers, chapter, boss and HP, today\'s EXP, rested turns', async ($, on) => {
    const w = world(on)
    await $.session.start(SESSION)
    await $.turn.complete(complete())
    const pane = await $.ui.mount(HERO_PANE(32))
    // 最近 is wrapped prose (here the origin's prologue: the world is made on this first turn); every other line is cut
    const story = new Set(w.game()!.story)
    const shown = (await lines(pane)).filter((l: string) => !story.has(l))
    for (const l of shown) expect(width(l), l).toBeLessThanOrEqual(32)
    const all = shown.join('\n')
    expect(all).toMatch(/勇者  Lv 2/)                                 // 20 EXP: Lv 2 (Lv1→2 needs 14)
    expect(all).toMatch(/^EXP [━─]{24}$/m)
    expect(all).toMatch(/6 \/ 24  あと 18/)
    expect(all).toMatch(/第 1 章 (始まりの街と草原|風車の丘)/)        // the region this world's route took
    expect(all).toMatch(/ボス キングスライム/)
    expect(all).toMatch(/^HP  [━─]{24}$/m)
    expect(all).toMatch(/今日 20 \/ 600 EXP/)
    expect(all).toMatch(/休息 ×2  あと 2 ターン/)
    await pane.unmount()
  })

  test('a long boss name is cut to the width, never wrapped', async ($, on) => {
    world(on, { saved: { game: { ...newGame(), exp: 9_000 } } })
    await $.session.start(SESSION)
    const pane = await $.ui.mount(HERO_PANE(20))
    for (const l of await lines(pane)) expect(width(l), l).toBeLessThanOrEqual(20)
    await pane.unmount()
  })

  test('the pane redraws only when the game changes', async ($, on) => {
    const w = world(on)
    await $.session.start(SESSION)
    await call($, 'Read', { file_path: '/a' })
    await call($, 'Bash', { command: 'ls' })
    await $.turn.complete(complete({ agentId: 'agent-1' }))
    expect(w.heroBumps.length).toBe(0)
    await $.turn.complete(complete())
    expect(w.heroBumps.length).toBe(1)
  })
})

describe('the band\'s view of the game (W1-c)', () => {
  test('gameView: level, EXP share, chapter and the boss HP as a share of the chapter', () => {
    const fresh = gameView(newGame(), [], 0)
    expect(fresh).toEqual({ level: 1, expFrac: 0, chapter: 1, bossHp: 1, events: [], prologueAt: 0, party: [], gear: { sword: null, shield: null }, midFoe: 'slime' })
    const near = gameView({ ...newGame(), exp: expAt(10) - 1 }, [], null)
    expect(near.level).toBe(9)
    expect(near.chapter).toBe(1)
    expect(near.bossHp).toBe(1 / (expAt(10) - expAt(1)))         // one EXP left of the whole chapter
    expect(near.expFrac).toBeGreaterThan(0.9)
    const ch2 = gameView({ ...newGame(), exp: expAt(10) }, [{ k: 'levelUp', at: 5 }], null)
    expect([ch2.chapter, ch2.bossHp, ch2.events.length]).toEqual([2, 1, 1])
  })

  test('isFresh: only a game nobody has played yet', () => {
    expect(isFresh(newGame())).toBe(true)
    expect(isFresh({ ...newGame(), exp: 22 })).toBe(false)
    expect(isFresh({ ...newGame(), lastTurnAt: T0 })).toBe(false)  // an error turn earns 2 but still counts as played
  })
})

describe('/pixelband game', () => {
  test('demo prologue replays the band\'s prologue without a reply or a save', async ($, on) => {
    const w = world(on, { saved: { game: { ...newGame(), exp: 100 } } })
    await $.session.start(SESSION)
    const r: any = await $.command.run(pix('game demo prologue'))
    expect(r?.text).toBeUndefined()
    expect(w.toasts.some((t) => /プロローグ/.test(t))).toBe(true)
    expect(w.game()!.exp).toBe(100)
  })

  test('demo levelup / boss / day show a fast-forward in the pane and never touch the save', async ($, on) => {
    const w = world(on, { saved: { game: { ...newGame(), exp: 100 } } })
    await $.session.start(SESSION)
    const r: any = await $.command.run(pix('game demo levelup'))
    expect(r?.text).toBeUndefined()                                   // game info goes to the pane, not the transcript
    expect(w.panes.some((p) => p.id === 'pixelband-hero')).toBe(true)
    let pane = await $.ui.mount(HERO_PANE())
    let all = (await lines(pane)).join('\n')
    expect(all).toMatch(/デモ（保存しない）/)
    expect(all).toMatch(new RegExp(`Lv ${levelOf(100) + 1}`))
    await pane.unmount()

    await $.command.run(pix('game demo boss'))
    pane = await $.ui.mount(HERO_PANE())
    all = (await lines(pane)).join('\n')
    expect(all).toMatch(/第 2 章 ささやきの森/)
    expect(w.toasts.some((t) => /キングスライムを倒した/.test(t))).toBe(true)
    await pane.unmount()

    await $.command.run(pix('game demo day'))
    pane = await $.ui.mount(HERO_PANE())
    expect((await lines(pane)).join('\n')).toMatch(/600 超えは ¼/)
    await pane.press({ key: 'hero-demo-exit' })
    expect((await lines(pane)).join('\n')).not.toMatch(/デモ/)
    await pane.unmount()

    expect(w.game()!.exp).toBe(100)
    expect(((await $.command.run(pix('game demo nope'))) as any).text).toMatch(/^Usage/)
  })

  test('reset asks in the pane first; "やめる" keeps the record, the other button starts again', async ($, on) => {
    const w = world(on, { saved: { game: { ...newGame(), exp: 400 } } })
    await $.session.start(SESSION)
    const r: any = await $.command.run(pix('game reset'))
    expect(r?.text).toBeUndefined()
    expect(w.game()!.exp).toBe(400)                           // nothing happens before the answer
    let pane = await $.ui.mount(HERO_PANE())
    expect((await lines(pane)).join('\n')).toMatch(/Lv 1 から始め直しますか/)
    await pane.press({ key: 'hero-reset-no' })
    expect(w.game()!.exp).toBe(400)
    await pane.unmount()

    await $.command.run(pix('game reset'))
    pane = await $.ui.mount(HERO_PANE())
    await pane.press({ key: 'hero-reset-yes' })
    await settle()
    expect(w.game()!.exp).toBe(0)
    expect((await lines(pane)).join('\n')).toMatch(/勇者  Lv 1/)
    await pane.unmount()
  })
})

// ---- W2-b: the party and the drops ------------------------------------------------------------------------------

const MIN = 60_000
const seeded = (i: number): GameState => ensureWorld(newGame(), T0 + i * 7_919, `session-${i}`)
/** The i-th of a run of short finished turns, 10 minutes apart from 10:00 JST (all under the daily target). */
const shortTurn = (i: number): Turn => { const now = T0 + i * 10 * MIN; return { reason: 'answer', durationMs: 5_000, now, local: localStamp(now, -540), tools: 0, steps: 0, tests: 0 } }
function playN(s0: GameState, n: number) {
  let s = s0
  const events: Happening[] = []
  for (let i = 0; i < n; i++) { const r = playTurn(s, shortTurn(i), shortTurn(i).now, 'sess'); s = r.state; events.push(...r.events) }
  return { s, events, drops: events.filter((e) => e.k === 'drop') as Extract<Happening, { k: 'drop' }>[] }
}

describe('W2-b: companions', () => {
  test('a companion joins on the right boss: ch 1 → first in the seeded order, ch 2 → second, ch 3 → third, ch 4 → none', () => {
    const s = seeded(3), order = party(s)
    for (const [c, who] of [[1, order[0]], [2, order[1]], [3, order[2]], [4, null]] as const) {
      const before = { ...s, exp: expAt(PART1_GATES[c]) - 1 }
      const ev = stepJourney(before, { ...before, exp: expAt(PART1_GATES[c]) }).events.filter((e) => e.k === 'join')
      expect(ev.map((e) => (e as any).companion), `chapter ${c}`).toEqual(who ? [who] : [])
    }
    const jump = stepJourney(s, { ...s, exp: expAt(PART1_GATES[2]) }).events.filter((e) => e.k === 'join')
    expect(jump.map((e) => (e as any).chapter)).toEqual([1, 2])                // two bosses in one turn: two join
    expect(new Set(order.slice(0, 3).map((c) => c.id))).toEqual(new Set(['mage', 'priest', 'warrior']))
    expect(joined({ ...s, exp: expAt(PART1_GATES[1]) - 1 })).toEqual([])
    expect(joined({ ...s, exp: expAt(70) })).toEqual(order.slice(0, 3))
  })

  test('the join line from texts.ts becomes 最近, and the band draws the latest to join first', () => {
    const s = { ...seeded(5), exp: expAt(PART1_GATES[1]) - 1 }
    const r = playTurn(s, shortTurn(0), shortTurn(0).now, 'sess')
    const who = party(s)[0]
    expect(r.state.story).toEqual(COMPANION_JOINS[who.id].map((l) => l.replace('{cls}', who.cls).replace('{name}', who.name)))
    const two = { ...r.state, exp: expAt(PART1_GATES[2]) }
    expect(gameView(two, [], null).party).toEqual([party(s)[1].id, who.id])
  })

  test('width tiers: 3 from 120 px, 1 from 60 to 119, none below; none under 12 px bands', () => {
    expect([[250, 48], [120, 24], [119, 24], [60, 12], [59, 24], [250, 11], [250, 8]].map(([w, h]) => partyCount(w, h))).toEqual([3, 3, 1, 1, 0, 0, 0])
  })
})

describe('W2-b: drops and gear', () => {
  test('a drop every 8 finished turns (the 8th, 16th, 24th), and errors do not move the deck', () => {
    const drops: number[] = []
    let s0 = seeded(1)
    for (let i = 0; i < 24; i++) { const r = playTurn(s0, shortTurn(i), shortTurn(i).now, 'sess'); s0 = r.state; if (r.events.some((e) => e.k === 'drop')) drops.push(i + 1) }
    expect(drops).toEqual([8, 16, 24])
    let s = seeded(1)
    const hits: number[] = []
    for (let i = 0; i < 16; i++) {
      const err = i % 2 === 1
      const t = { ...shortTurn(i), reason: err ? 'error' as const : 'answer' as const }
      const r = playTurn(s, t, t.now, 'sess'); s = r.state
      if (r.events.some((e) => e.k === 'drop')) hits.push(i)
    }
    expect(hits).toEqual([14])                                         // 8 finished turns among 16, errors in between
  })

  test('the chapter item order follows the seed: unowned first, the same 4 items for everyone, orders differ', () => {
    const orders = new Set<string>()
    for (let i = 0; i < 12; i++) {
      const s0 = seeded(i)
      const { s, drops } = playN(s0, 32)
      expect(drops.map((d) => d.item)).toEqual([0, 1, 2, 3].map((k) => itemOf(s0.seed, 1, k)))
      expect(new Set(drops.map((d) => `${d.item.kind}${d.item.rare}`)).size).toBe(4)
      expect(ownedItems(s).length).toBe(4)
      orders.add(drops.map((d) => `${d.item.kind}${d.item.rare}`).join())
    }
    expect(orders.size).toBeGreaterThan(1)
  })

  test('a duplicate changes nothing: same items, same gear; it only says so in 最近', () => {
    const s0 = { ...seeded(2), decks: { pts: 0, items: [4] } }
    const { s, drops } = playN(s0, 8)
    expect(drops.length).toBe(1)
    expect(drops[0].item.dup).toBe(true)
    expect(ownedItems(s)).toEqual(ownedItems(s0))
    expect(equipped(s)).toEqual(equipped(s0))
    expect(s.story[1]).toBe(ITEM_FOUND.again[1].replace('{item}', drops[0].item.name))
  })

  test('auto-equip picks the better item: a later chapter, then rare over common', () => {
    const it = (chapter: number, rare: boolean): Item => ({ chapter, rare, kind: 'sword', name: 'x', dup: false, shape: 'sword' })
    expect(better(it(1, false), null)).toBe(true)
    expect(better(it(1, true), it(1, false))).toBe(true)
    expect(better(it(1, false), it(1, true))).toBe(false)
    expect(better(it(2, false), it(1, true))).toBe(true)
    expect(better(it(1, true), it(2, false))).toBe(false)
    const s = seeded(4)
    const all1 = equipped({ ...s, decks: { pts: 0, items: [4] } })
    expect([all1.sword?.rare, all1.shield?.rare, all1.sword?.chapter]).toEqual([true, true, 1])
    const next = equipped({ ...s, decks: { pts: 0, items: [4, 4] } })
    expect([next.sword?.chapter, next.shield?.chapter, next.sword?.shape, next.shield?.shape]).toEqual([2, 2, 'sword', 'shieldSmall'])
    // the first drop of a fresh world is worn at once
    const { s: one, drops } = playN(seeded(4), 8)
    expect(equipped(one)[drops[0].item.kind]).toEqual(drops[0].item)
    expect(gameView(one, [], null).gear?.[drops[0].item.kind]).toEqual({ shape: drops[0].item.shape, chapter: 1, rare: drops[0].item.rare })
    expect(storyOf(drops[0])?.[1]).toBe(`${drops[0].item.name}を手に入れた。`)
  })
})

describe('W2-b: the save and the 冒険 tab', () => {
  test('an old save gets a seed once, on its first counted turn, and keeps it', async ($, on) => {
    const old = { ...newGame(), exp: 300 } as any
    for (const k of ['seed', 'origin', 'route', 'decks', 'partyOrder', 'story']) delete old[k]
    const w = world(on, { saved: { game: old } })
    await $.session.start(SESSION)
    expect(w.game()!.seed).toBe(0)                                     // no world at the start
    await $.turn.complete(complete())
    const g = w.game()!
    expect(g.seed).toBe(makeSeed(T0, 'sess1234abcd'))
    expect(g.partyOrder.length).toBe(7)
    expect(g.origin).toBeGreaterThanOrEqual(0)
    w.clock.advance(3_600_000)
    await $.turn.complete(complete())
    expect(w.game()!.seed).toBe(g.seed)
    expect(w.game()!.partyOrder).toEqual(g.partyOrder)
  })

  test('the gate turn: the companion joins; 冒険 at 32 columns shows gear, party and the join line', async ($, on) => {
    const w = world(on, { saved: { game: { ...newGame(), exp: expAt(PART1_GATES[1]) - 1, decks: { pts: 28, items: [] } } } })
    await $.session.start(SESSION)
    await $.turn.complete(complete())
    const g = w.game()!
    const who = party(g)[0]
    expect(joined(g)).toEqual([who])
    expect(g.decks.items).toEqual([0, 1])                              // the 8th finished turn's drop, from chapter 2's deck
    const pane = await $.ui.mount(HERO_PANE(32))
    // the 冒険 tab is one Svg on the desktop: its alt lists the lines, then 最近 and the story
    const alt: string[] = ((await pane.find({ type: 'Client' }))?.props.props?.alt ?? []).map(String)
    const at = alt.indexOf('最近')
    const short = at < 0 ? alt : alt.slice(0, at)
    const all = alt.join('\n')
    expect(all).toMatch(new RegExp(`^装備 .+・盾なし$|^装備 剣なし・.+$`, 'm'))
    expect(all).toMatch(new RegExp(`^仲間 ${who.name}$`, 'm'))
    expect(all).toMatch(/^最近$/m)
    expect(all).toContain(`${who.cls}の${who.name}が仲間に加わった。`)
    for (const l of short.filter((l: string) => /^(装備|仲間|最近)/.test(l))) expect(width(l), l).toBeLessThanOrEqual(32)
    await pane.unmount()
  })

  test('demo join and demo drop show in the pane and the band, and never save', async ($, on) => {
    const saved = { ...newGame(), exp: 100 }
    const w = world(on, { saved: { game: saved } })
    await $.session.start(SESSION)
    expect(((await $.command.run(pix('game demo join'))) as any)?.text).toBeUndefined()
    let pane = await $.ui.mount(HERO_PANE())
    let all = (await lines(pane)).join('\n')
    expect(all).toMatch(/デモ（保存しない）/)
    expect(all).toMatch(/が仲間に加わった。/)
    expect(all).toMatch(/^仲間 \S+$/m)
    await pane.unmount()
    expect(((await $.command.run(pix('game demo drop'))) as any)?.text).toBeUndefined()
    pane = await $.ui.mount(HERO_PANE())
    all = (await lines(pane)).join('\n')
    expect(all).toMatch(/を手に入れた。/)
    expect(all).toMatch(/^装備 /m)
    await pane.unmount()
    expect(w.toasts.some((t) => /デモ（保存しない）: .*仲間に加わった/.test(t))).toBe(true)
    expect(w.game()).toEqual(saved)                                    // the store never saw either demo
  })
})

// ---- W2-c ---------------------------------------------------------------------------------------------

const SEED = 0x5eed1234
/** A world at the start of `ch`, with the turns of a busy player behind it. */
const at = (ch: number, o: Partial<GameState> = {}): GameState =>
  ensureWorld({ ...newGame(), exp: expAt(PART1_GATES[ch - 1]), seed: SEED, n: { ...newGame().n, turns: 40 }, ...o }, T0, 's')
const turnOf = (o: Partial<Turn> = {}): Turn => ({ reason: 'answer', durationMs: 30_000, now: T0, local: LOCAL0, tools: 2, steps: 0, tests: 0, ...o })
const fillIn = (l: string, v: Record<string, string>) => l.replace(/\{(\w+)\}/g, (_, k: string) => v[k])

describe('W2-c: chapters 3 and 4', () => {
  test('the gate into chapter 3 opens its region: its opening comes first in 最近, then who joined; same for chapter 4', () => {
    for (const ch of [3, 4]) {
      const before = at(ch - 1, { exp: expAt(PART1_GATES[ch - 1]) - 1 })
      const { state, events } = playTurn(before, turnOf(), T0, 's')
      const region = events.find((ev) => ev.k === 'region' && ev.chapter === ch) as any
      expect(region && regionOf(state, ch).id).toBe(region?.region)
      expect(state.story.slice(0, 2)).toEqual([...REGION_OPENINGS[region.region]])
      const join = events.find((ev) => ev.k === 'join') as any         // chapter 2's boss brings the second, 3's the third
      expect(join.companion).toEqual(party(state)[ch - 2])
      expect(state.story.slice(2)).toEqual(COMPANION_JOINS[join.companion.id].map((l) => fillIn(l, { cls: join.companion.cls, name: join.companion.name })))
    }
  })

  for (const [ch, boss] of [[3, '氷の巨人'], [4, '砂のゴーレム']] as const) test(`chapter ${ch}: the 冒険 tab names the route's region and ${boss}; the band gets its chapter and HP`, async ($, on) => {
    {
      const g = at(ch, { exp: expAt(PART1_GATES[ch - 1]) + 50 })
      const w = world(on, { saved: { game: g } })
      await $.session.start(SESSION)
      const pane = await $.ui.mount(HERO_PANE(32))
      const all = (await lines(pane)).join('\n')
      expect(all).toContain(`第 ${ch} 章 ${regionOf(g, ch).name}`)
      expect(all).toContain(`ボス ${boss}`)
      await pane.unmount()
      const v = gameView(g, [], null)
      expect([v.chapter, v.bossHp < 1, v.bossHp > 0.8]).toEqual([ch, true, true])
      expect(w.game()).toEqual(g)                                      // looking changes nothing
    }
  })

  test('the mid-boss is one of the chapter\'s foes, taking turns by long turns so far', () => {
    expect(midFoeOf(at(1))).toBe('slime')
    expect(midFoeOf(at(2))).toBe('bat')
    expect([0, 1, 2].map((n) => midFoeOf(at(3, { n: { ...newGame().n, longTurns: n } })))).toEqual(['iceSlime', 'snowWolf', 'iceSlime'])
    expect([0, 1].map((n) => midFoeOf(at(4, { n: { ...newGame().n, longTurns: n } })))).toEqual(['scorpion', 'sandMummy'])
    for (const id of ['slime', 'bat', 'iceSlime', 'snowWolf', 'scorpion', 'sandMummy']) expect(FOE_NAMES[id]).toBeDefined()
  })
})

describe('W2-c: the mid-boss and the knock-down', () => {
  test('a finished turn over 2 minutes fells the mid-boss: +5 EXP, its line in 最近, its fall on the band', () => {
    const g = at(3, { n: { ...newGame().n, turns: 40, longTurns: 1 } })
    const long = playTurn(g, turnOf({ durationMs: 150_000 }), T0, 's'), short = playTurn(g, turnOf({ durationMs: 120_000 }), T0, 's')
    const ev = long.events.find((e) => e.k === 'midBoss') as any
    expect(ev).toEqual({ k: 'midBoss', chapter: 3, foe: 'snowWolf' })
    expect(short.events.some((e) => e.k === 'midBoss')).toBe(false)      // exactly 2 minutes is not over
    expect(long.state.story).toEqual(MIDBOSS_FALLS.map((l) => fillIn(l, { foe: '雪狼' })))
    expect(bandEvents(long.events)).toContainEqual({ k: 'midBoss', chapter: 3, who: 'snowWolf' })
    expect(long.state.n.longTurns).toBe(2)                             // the next long turn brings the other foe
    expect(midFoeOf(long.state)).toBe('iceSlime')
  })

  test('a turn that ends in an error, an abort or a refusal knocks him down; the priest helps if she is with him', () => {
    for (const reason of ['error', 'aborted', 'refusal'] as const) {
      // chapter 4: three companions; the priest is among them in every world
      const g = at(4)
      const r = playTurn(g, turnOf({ reason, durationMs: 150_000 }), T0, 's')
      const down = r.events.find((e) => e.k === 'down') as any
      const priest = joined(g).find((c) => c.id === 'priest')!
      expect(down).toEqual({ k: 'down', chapter: 4, helper: 'priest', by: { id: 'priest', name: priest.name } })
      expect(r.events.some((e) => e.k === 'midBoss')).toBe(false)     // a long turn that failed is a fall, not a mid-boss
      expect(r.state.story).toEqual([...KNOCKDOWN[4], ...RECOVERY.priest.map((l) => fillIn(l, { name: priest.name }))])
      expect(bandEvents(r.events)).toContainEqual({ k: 'down', chapter: 4, who: 'priest' })
      // nothing is lost: +2 EXP, the deck, items, party and route stay
      expect(r.state.exp).toBe(g.exp + 2)
      expect([r.state.decks, r.state.route, r.state.partyOrder]).toEqual([g.decks, g.route, g.partyOrder])
    }
  })

  test('without the priest the campfire helps him up; alone, he gets up by himself', () => {
    const alone = playTurn(at(1), turnOf({ reason: 'error' }), T0, 's')
    expect(alone.events.find((e) => e.k === 'down')).toEqual({ k: 'down', chapter: 1, helper: 'fire', by: null })
    expect(alone.state.story).toEqual([...KNOCKDOWN[1], ...RECOVERY.alone])
    // chapter 2: one companion; in a world whose first is not the priest, the fire helps and the companion lends a hand
    let seed = 1
    while (party({ ...newGame(), seed, partyOrder: ensureWorld({ ...newGame(), seed }, T0, 's').partyOrder })[0].id === 'priest') seed++
    const g = at(2, { seed, partyOrder: [] })
    const first = joined(g)[0]
    const r = playTurn(g, turnOf({ reason: 'error' }), T0, 's')
    expect(r.events.find((e) => e.k === 'down')).toEqual({ k: 'down', chapter: 2, helper: 'fire', by: { id: first.id, name: first.name } })
    expect(r.state.story.slice(1)).toEqual(RECOVERY[first.id].map((l) => fillIn(l, { name: first.name })))
  })
})

describe('W2-c: the prologue', () => {
  test('the turn that makes the world writes its origin\'s prologue in 最近; every origin has one', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 60; i++) {
      const r = playTurn(newGame(), turnOf(), T0 + i * 7919, `session-${i}`)
      const origin = ORIGINS[r.state.origin].id
      expect(r.state.story).toEqual([...PROLOGUES[origin]])
      seen.add(origin)
    }
    expect([...seen].sort()).toEqual(ORIGINS.map((o) => o.id).sort())
    const again = playTurn(playTurn(newGame(), turnOf(), T0, 's').state, turnOf(), T0 + 60_000, 's')
    expect(again.state.story).toEqual(playTurn(newGame(), turnOf(), T0, 's').state.story) // later turns keep it until news
  })
})

describe('W2-c: the level-up toast choice', () => {
  const nearLevel = () => ({ ...newGame(), exp: expAt(3) - 1 })

  test('off unless chosen: no toast, and the first-run pane opens once, without taking the keyboard', async ($, on) => {
    const w = world(on, { saved: { game: nearLevel() } })
    await $.session.start(SESSION)
    const start = w.panes.filter((p) => p.id === 'pixelband-start')
    expect(start.length).toBe(1)
    expect(start[0].focus).toBeFalsy()
    await $.turn.complete(complete())
    expect(w.toasts.some((t) => /Lv \d+ になった/.test(t))).toBe(false)
    const pane = await $.ui.mount({ ...HERO_PANE(48), requestId: 'pixelband-start', props: { ...HERO_PANE(48).props, title: '冒険をはじめる' } })
    const all = (await lines(pane)).join('\n')
    expect(all).toMatch(/レベルが上がったとき/)
    expect(await pane.find({ key: 'pb-start-on' })).toBeDefined()
    expect(await pane.find({ key: 'pb-start-off' })).toBeDefined()
    await pane.unmount()
  })

  test('「通知する」 saves on and closes the pane; level-ups toast from then on; no pane in the next session', async ($, on) => {
    const w = world(on, { saved: { game: nearLevel() } })
    await $.session.start(SESSION)
    const pane = await $.ui.mount({ ...HERO_PANE(48), requestId: 'pixelband-start' })
    await pane.press({ key: 'pb-start-on' })
    expect(w.game()!.toast).toBe(true)
    expect(w.closed.some((c) => c.id === 'pixelband-start')).toBe(true)
    await pane.unmount()
    await $.turn.complete(complete())
    expect(w.toasts.some((t) => /Lv \d+ になった/.test(t))).toBe(true)
    await $.session.start(SESSION)
    expect(w.panes.filter((p) => p.id === 'pixelband-start').length).toBe(1)
  })

  test('「しない」 saves off; closing the pane without a choice is off too', async ($, on) => {
    const w = world(on, { saved: { game: nearLevel() } })
    await $.session.start(SESSION)
    const pane = await $.ui.mount({ ...HERO_PANE(48), requestId: 'pixelband-start' })
    await pane.press({ key: 'pb-start-off' })
    expect(w.game()!.toast).toBe(false)
    await pane.unmount()

  })

  test('closing 「冒険をはじめる」 without a choice is off; once chosen, closing changes nothing', async () => {
    const db = new Map<string, unknown>([['game', newGame()]])
    const hero = newHero()
    hero.io = { ...memIo(db, 's1'), bump: () => 0, log: () => 0, entry: () => 0 } as any
    hero.sid = 's1'
    hero.game = newGame()
    await heroStartClosed(hero)
    expect(shownOf(db)!.toast).toBe(false)
    db.clear(); db.set('game', { ...newGame(), toast: true }); hero.game = { ...newGame(), toast: true }; hero.mine = null
    await heroStartClosed(hero)
    expect(shownOf(db)!.toast).toBe(true)
  })

  test('userConfig.levelUpToast on: level-ups toast and no pane asks', { options: { levelUpToast: true } }, async ($, on) => {
    const w = world(on, { saved: { game: nearLevel() } })
    await $.session.start(SESSION)
    expect(w.panes.some((p) => p.id === 'pixelband-start')).toBe(false)
    await $.turn.complete(complete())
    expect(w.toasts.some((t) => /Lv \d+ になった/.test(t))).toBe(true)
  })

  test('the saved choice beats userConfig: chosen off stays off', { options: { levelUpToast: true } }, async ($, on) => {
    const w = world(on, { saved: { game: { ...nearLevel(), toast: false } } })
    await $.session.start(SESSION)
    await $.turn.complete(complete())
    expect(w.toasts.some((t) => /Lv \d+ になった/.test(t))).toBe(false)
  })

  test('/pixelband game toast on|off changes it after the pane, and says so in a toast, not the transcript', async ($, on) => {
    const w = world(on, { saved: { game: { ...nearLevel(), toast: false } } })
    await $.session.start(SESSION)
    expect(w.panes.some((p) => p.id === 'pixelband-start')).toBe(false) // already chosen
    const r: any = await $.command.run(pix('game toast on'))
    expect(r?.text).toBeUndefined()
    expect(w.game()!.toast).toBe(true)
    expect(w.toasts).toContain('レベルアップ通知: オン')
    await $.command.run(pix('game toast off'))
    expect(w.game()!.toast).toBe(false)
    expect(((await $.command.run(pix('game toast maybe'))) as any).text).toMatch(/^Usage/)
  })
})

describe('W2-c: demos', () => {
  test('demo chapter3 / chapter4 / midboss / down / prologue show in the pane and never save', async ($, on) => {
    const w = world(on, { saved: { game: { ...newGame(), exp: 100, toast: false } } })
    await $.session.start(SESSION)
    const expect1 = async (kind: string, re: RegExp) => {
      const r: any = await $.command.run(pix(`game demo ${kind}`))
      expect(r?.text).toBeUndefined()
      const pane = await $.ui.mount(HERO_PANE())
      const all = (await lines(pane)).join('\n')
      expect(all).toMatch(/デモ（保存しない）/)
      expect(all).toMatch(re)
      await pane.unmount()
    }
    await expect1('chapter3', /第 3 章 (雪原の峠|氷の湖)/)
    await expect1('chapter4', /第 4 章 (砂漠の遺跡|蜃気楼のオアシス)[\s\S]*ボス 砂のゴーレム/)
    await expect1('midboss', /大きなスライムが、どさりと倒れた。/)
    await expect1('down', /草の上に転んだ/)
    await expect1('prologue', /あなたは/)
    await w.clock.advance(20_000)
    expect(w.game()!.exp).toBe(100)
  })

  test('demoRun: the chapter demos open the chapter and its region; midboss and down are one turn each', () => {
    const g = playTurn(newGame(), turnOf(), T0, 's').state
    const c3 = demoRun(g, 'chapter3', T0)
    expect([levelOf(c3.state.exp) >= 19, c3.events.some((e) => e.k === 'chapterOpened' && e.chapter === 3)]).toEqual([true, true])
    const c4 = demoRun(g, 'chapter4', T0)
    expect(c4.events.some((e) => e.k === 'bossDefeated' && e.chapter === 3)).toBe(true)
    expect(demoRun(g, 'midboss', T0).events.filter((e) => e.k === 'midBoss').length).toBe(1)
    expect(demoRun(g, 'down', T0).events.filter((e) => e.k === 'down').length).toBe(1)
  })
})

describe('W3-a: achievements fed by the game', () => {
  const turnAt = (i: number, o: Partial<Turn> = {}): Turn => {
    const now = T0 + i * 10 * 60_000
    return { reason: 'answer', durationMs: 45_000, now, local: localStamp(now, new Date(now).getTimezoneOffset()), tools: 3, steps: 2, tests: 0, ...o }
  }
  const seeded = () => ensureWorld(newGame(), T0, 'sess')

  test('a finished turn: the day first, then the turn, its plan steps and foes, then what the game made of it', () => {
    const g = seeded()
    const r = playTurn(g, turnAt(0), T0, 'sess')
    const ks = achEvents(r.state, turnAt(0), r.events).map((e) => e.k)
    expect(ks.slice(0, 5)).toEqual(['dayActive', 'turnCompleted', 'stepCompleted', 'stepCompleted', 'foesDefeated'])
    expect(ks.slice(-3)).toEqual(['levelReached', 'sceneSeen', 'campReturned'])
    expect(foesFelled(5_000)).toBe(1)
    expect(foesFelled(45_000)).toBe(2)
    expect(foesFelled(30 * 60_000)).toBe(6)                            // the same cap as the turn's EXP
    expect(achEvents(r.state, turnAt(0, { agentId: 'a1' }), r.events)).toEqual([])
    const err = playTurn(g, turnAt(0, { reason: 'error' }), T0, 'sess')
    const ek = achEvents(err.state, turnAt(0, { reason: 'error' }), err.events).map((e) => e.k)
    expect(ek).toContain('knockedDown')
    expect(ek).toContain('recovered')
    expect(ek).not.toContain('turnCompleted')                          // only finished turns count as turns and days
    expect(ek).not.toContain('dayActive')
  })

  test('the gate turn: chapter boss, new chapter, first companion and the camp after it unlock together', () => {
    const g = { ...seeded(), exp: expAt(PART1_GATES[1]) - 1 }
    const r = playTurn(g, turnAt(0), T0, 'sess')
    for (const id of ['first_win', 'first_boss', 'first_new_chapter', 'first_companion', 'first_camp_return', 'bosses_defeated.1']) {
      expect(isDone(r.state.ach, id), id).toBe(true)
    }
    expect(isDone(r.state.ach, 'party_three')).toBe(false)
    const u = r.events.find((e) => e.k === 'unlock') as any
    expect(u.entries.length).toBe(doneEntries(r.state.ach).length)
    expect(bandEvents(r.events).filter((e) => e.k === 'ach')).toEqual([{ k: 'ach', n: u.entries.length, tier: 1 }])
    expect(r.state.unseen.ach).toBe(true)
  })

  test('a mid-boss counts as a boss but is not the first chapter boss; a knock-down and the help up unlock 七転び八起き', () => {
    const r = playTurn(seeded(), turnAt(0, { durationMs: 150_000 }), T0, 'sess')
    expect(r.state.ach.c.bosses).toBe(1)
    expect(isDone(r.state.ach, 'bosses_defeated.1')).toBe(true)
    expect(isDone(r.state.ach, 'first_boss')).toBe(false)
    const d = playTurn(seeded(), turnAt(0, { reason: 'error' }), T0, 'sess')
    expect(isDone(d.state.ach, 'first_recovery')).toBe(true)
    expect(d.state.ach.c.turns).toBe(0)
  })

  test('a drop opens a chest and finds an item: chests and kinds follow the deck; a rare one is 運命の宝箱', () => {
    let s = seeded()
    let rare = false, drops = 0
    for (let i = 0; i < 64; i++) {
      const r = playTurn(s, turnAt(i), turnAt(i).now, 'sess')
      s = r.state
      for (const e of r.events) if (e.k === 'drop') { drops++; if (e.item.rare) rare = true }
    }
    expect(drops).toBeGreaterThan(3)
    expect(s.ach.c.chests).toBe(drops)                                 // one chest a drop
    expect(s.ach.hi.equipment).toBe(ownedCount(s))
    expect(isDone(s.ach, 'first_rare_drop')).toBe(rare)
    expect(isDone(s.ach, 'chests_opened.1')).toBe(drops >= 5)
  })

  test('unlocks never add EXP, drops or story: the same turns with every entry already unlocked play the same', () => {
    let a = seeded()
    let b: GameState = { ...seeded(), ach: { ...seeded().ach, done: '/'.repeat(40) } }
    for (let i = 0; i < 40; i++) {
      a = playTurn(a, turnAt(i), turnAt(i).now, 'sess').state
      b = playTurn(b, turnAt(i), turnAt(i).now, 'sess').state
    }
    expect(doneEntries(a.ach).length).toBeGreaterThan(3)
    for (const k of ['exp', 'dayExp', 'decks', 'partyOrder', 'route', 'story', 'n'] as const) expect(b[k], k).toEqual(a[k])
  })

  test('a replayed turn counts once (same session and turn id): its entry is the same, so EXP too (W3-b)', async ($, on) => {
    const w = world(on)
    await $.session.start(SESSION)
    await $.turn.complete(complete({ turnId: 't1' }))
    await $.turn.complete(complete({ turnId: 't1' }))
    expect(w.game()!.n.turns).toBe(1)
    expect(w.game()!.ach.c.turns).toBe(1)
    expect(w.game()!.ach.c.sessions).toBe(1)
    await $.turn.complete(complete({ turnId: 't2' }))
    expect(w.game()!.ach.c.turns).toBe(2)
    expect(w.game()!.ach.c.sessions).toBe(1)                          // the session counts once
    expect(w.game()!.ach.seenIds.turn).toEqual(['sess1234abcd:t1', 'sess1234abcd:t2'])
  })

  test('an unlock: the entry gets its dot, the band its flag, and no toast; the 実績 tab puts the dot out', async ($, on) => {
    const w = world(on)
    await $.session.start({ ...SESSION, surface: 'terminal' })
    await $.command.run(pix('scene quest'))
    await $.turn.complete(complete())                                 // the first turn: 初めての勝利
    expect(isDone(w.game()!.ach, 'first_win')).toBe(true)
    expect(w.game()!.unseen.ach).toBe(true)
    expect(w.toasts.filter((t) => /実績|初めての勝利/.test(t))).toEqual([])
    const ui = await $.ui.mount(band('terminal'))
    expect((await ui.find({ key: 'pb-hero' }))?.props.label).toBe('● 冒険の書 ▸')
    await ui.press({ key: 'pb-hero' })
    const pane = await $.ui.mount(HERO_PANE(32))
    expect((await pane.find({ key: 'hero-tab-ach' }))?.props.label).toBe('● 実績')
    expect(w.game()!.unseen.ach).toBe(true)                           // the 冒険 tab shows: still new
    await pane.press({ key: 'hero-tab-ach' })
    expect(w.game()!.unseen.ach).toBe(false)
    expect((await pane.find({ key: 'hero-tab-ach' }))?.props.label).toBe('実績')
    await ui.unmount(); const ui2 = await $.ui.mount(band('terminal'))
    expect((await ui2.find({ key: 'pb-hero' }))?.props.label).toBe('冒険の書 ▸')
    await ui2.unmount(); await pane.unmount()
  })

  test('an unlock while the 実績 tab is on screen lights no dot', async ($, on) => {
    const w = world(on)
    await $.session.start(SESSION)
    await $.command.run(pix('game'))
    const pane = await $.ui.mount(HERO_PANE(32))
    await pane.press({ key: 'hero-tab-ach' })
    await $.turn.complete(complete())
    expect(isDone(w.game()!.ach, 'first_win')).toBe(true)
    expect(w.game()!.unseen.ach).toBe(false)
    await pane.unmount()
  })

  test('the 実績 tab at 32 columns: the nearest goals, then 概要 / 進行中 / 特別 / 解除済み', async ($, on) => {
    const w = world(on)
    await $.session.start(SESSION)
    for (let i = 0; i < 12; i++) await $.turn.complete(complete({ turnId: `t${i}`, durationMs: 45_000 }))
    await $.command.run(pix('game'))
    const pane = await $.ui.mount(HERO_PANE(32))
    await pane.press({ key: 'hero-tab-ach' })
    const fits = async () => { const ls = await lines(pane); for (const l of ls) expect(width(l), l).toBeLessThanOrEqual(32); return ls.join('\n') }
    let all = await fits()
    expect(all).toMatch(/^もうすぐ届く$/m)
    const goals = nextGoals(w.game()!.ach, ACH_VERSION, 3)
    expect(goals.length).toBe(3)
    for (const g of goals) expect(all).toContain(`${g.name} ${['', 'I', 'II', 'III', 'IV', 'V'][g.tier]}`)
    expect(all).toMatch(/^[━─]+ \d[\d,]* \/ [\d,]+ (ターン|日|週|体|歩|個|章)$/m)
    const views = await Promise.all(['overview', 'progress', 'special', 'done'].map((v) => pane.find({ key: `ach-view-${v}` })))
    const done = doneEntries(w.game()!.ach).length
    expect(views.map((v: any) => v?.props.label)).toEqual(['概要', '進行中', '特別', `解除済み ${done}`])
    expect(all).toMatch(new RegExp(`解除 ${done} / 56`))               // 概要: the 56 entries v0.7 can unlock
    expect(all).toMatch(/銅 \d+  銀 \d+  金 \d+  白金 \d+  伝説 \d+/)
    expect(all).toMatch(/◆ \d+\/\d+ 冒険の足跡 I 銅/)                   // the latest unlocks, newest first
    await pane.press({ key: 'ach-view-progress' })
    all = await fits()
    expect(all).toMatch(/モンスターハンター II/)
    await pane.press({ key: 'ach-view-special' })
    all = await fits()
    expect(all).toMatch(/特別 \d \/ 9/)
    expect(all).toMatch(/◆ 初めての勝利/)
    expect(all).toMatch(/◇ 伝説の始まり/)
    await pane.press({ key: 'ach-view-done' })
    all = await fits()
    expect(all).toMatch(new RegExp(`解除済み ${done}`))
    expect(all).toMatch(/◆ 冒険の足跡 I 銅/)
    await pane.unmount()
  })

  test('planned and not-yet-open entries never show, whatever the counters say', () => {
    const a = loadAch({ c: { sessions: 9_999, quests: 9_999, workMin: 99_999, turns: 3 }, hi: { bestiary: 500 } })
    const shown = [goalLines(a, 32), ...(['overview', 'progress', 'special', 'done'] as const).map((v) => achViewLines(a, v, 32))].flat().map((l) => l.text).join('\n')
    for (const hidden of ['百戦錬磨', '長旅の記録', 'クエストマスター', '魔物研究家', 'ファッションマスター', '伝説の輝き', '小さな相棒', '名誉の称号']) {
      expect(shown, hidden).not.toContain(hidden)
    }
    expect(shown).toMatch(/解除 0 \/ 56/)
    expect(availableEntries(ACH_VERSION).length).toBe(56)
  })

  test('a save with a broken ach still loads, keeps its unlocked bits, and unknown fields', () => {
    const won = playTurn(seeded(), turnAt(0), T0, 'sess').state
    const g = loadGame({ ...won, ach: { ...won.ach, c: 'bad', recent: 5, seenIds: null, extra: 1 }, unseen: { ach: 'yes' } })
    expect(isDone(g.ach, 'first_win')).toBe(true)
    expect(g.ach.c.turns).toBe(0)
    expect((g.ach as any).extra).toBe(1)
    expect(g.unseen).toEqual({ items: false, bestiary: false, ach: false, party: false, chapter: false })
  })

  test('demo unlock: plays to the next unlock on a copy; flag, dot and the 実績 tab show, nothing is saved', async ($, on) => {
    const w = world(on)
    await $.session.start({ ...SESSION, surface: 'terminal' })
    await $.command.run(pix('scene quest'))
    await $.turn.complete(complete())
    const pane0 = await $.ui.mount(HERO_PANE(32))
    await pane0.press({ key: 'hero-tab-ach' })                         // the real record's dot is out
    await pane0.unmount()
    const before = structuredClone(w.game())
    const r: any = await $.command.run(pix('game demo unlock'))
    expect(r?.text).toBeUndefined()
    expect(w.toasts.some((t) => /^デモ（保存しない）: 実績 ×\d+: /.test(t)), w.toasts.join('\n')).toBe(true)
    const ui = await $.ui.mount(band('terminal'))
    expect((await ui.find({ key: 'pb-hero' }))?.props.label).toBe('● 冒険の書 ▸')
    const pane = await $.ui.mount(HERO_PANE(32))
    expect((await lines(pane)).join('\n')).toMatch(/デモ（保存しない）/)
    await pane.press({ key: 'hero-tab-ach' })
    expect((await pane.find({ key: 'hero-tab-ach' }))?.props.label).toBe('実績')
    await pane.press({ key: 'hero-demo-exit' })
    expect(w.game()).toEqual(before)
    expect(((await $.command.run(pix('game demo nope'))) as any).text).toMatch(/unlock/)
    await ui.unmount(); await pane.unmount()
  })

  test('the band: one flag a turn, ×N for several, coloured by the highest tier; gone after its time', () => {
    const base = gameView({ ...seeded(), exp: 500 }, [], null)
    const frame = (events: any[], t = 2000, w = 120, hh = 16) => {
      const r = makeScene('quest', w, hh)
      let px = new Uint32Array()
      for (let x = 0; x <= t; x += 80) px = r({ t: x, energy: 0, flash: null, game: { ...base, events } })
      return px
    }
    const same = (a: Uint32Array, b: Uint32Array) => a.length === b.length && a.every((v, i) => v === b[i])
    const flag = (n: number, tier: number, at = 1000) => [{ k: 'ach', n, tier, at }]
    expect(same(frame(flag(1, 1)), frame([]))).toBe(false)             // a flag shows
    expect(same(frame(flag(3, 1)), frame(flag(1, 1)))).toBe(false)     // ×3 beside it
    expect(same(frame(flag(1, 3)), frame(flag(1, 1)))).toBe(false)     // gold is not bronze
    expect(same(frame(flag(1, 0)), frame(flag(1, 1)))).toBe(false)     // a special has its own colour
    expect(same(frame(flag(1, 1), 1000 + 5_700), frame([], 1000 + 5_700))).toBe(true) // gone after 5.6 s
    expect(same(frame(flag(2, 2), 2000, 250, 48), frame([], 2000, 250, 48))).toBe(false)
  })
})

describe('W3-b: shards, safe mode, the 設定 tab', () => {
  const DAY = 86_400_000
  /** A session of its own on a shared store (the engine's `$.store` is shared across sessions, PLAN task 17). */
  async function session(db: Map<string, unknown>, sid: string, clock: { t: number }, fail?: { set?: (k: string) => boolean }): Promise<Hero> {
    const hero = newHero()
    hero.io = { ...memIo(db, sid, clock, fail), bump: () => 0, log: () => 0, toast: () => 0, entry: () => 0, panes: async () => [], open: async () => ({ isPlaced: true }), close: async () => 0, menu: async () => 0 } as any
    await heroSessionStart(hero)
    return hero
  }
  const end = (hero: Hero, turnId: string, o: Record<string, unknown> = {}) => {
    hero.acc = { tools: 2, steps: 0, tests: 0, edits: 1, reads: 1, runs: 0 }
    return heroTurnComplete(hero, complete({ turnId, ...o }))
  }

  test('two sessions finishing turns at the same moment lose nothing: each writes only its own shard', async () => {
    const db = new Map<string, unknown>()
    const clock = { t: T0 }
    const a = await session(db, 'A', clock), b = await session(db, 'B', clock)
    for (let i = 0; i < 5; i++) {
      clock.t += 60_000
      await Promise.all([end(a, `a${i}`), end(b, `b${i}`)])            // both read before either writes
    }
    const g = shownOf(db)!
    expect(g.n.turns).toBe(10)
    expect([...db.keys()].filter((k) => k.startsWith(SHARD_PREFIX)).sort()).toEqual(['game:s:A', 'game:s:B'])
    expect(db.has('game')).toBe(false)                                 // only compaction (and the α migration) writes `game`
    // The same ten turns played one after another give the same record.
    let s = newGame()
    for (const e of [...(db.get('game:s:A') as any).entries.map((x: any) => ({ ...x, sid: 'A' })), ...(db.get('game:s:B') as any).entries.map((x: any) => ({ ...x, sid: 'B' }))]
      .sort((x, y) => x.at - y.at || (x.sid < y.sid ? -1 : 1))) s = playTurn(s, e.op, e.at, e.sid).state
    expect(g.exp).toBe(s.exp)
    expect(a.game.n.turns + b.game.n.turns).toBeGreaterThanOrEqual(10)  // each session saw at least its own turns
  })

  test('the daily 600 guide counts all sessions together', async () => {
    const db = new Map<string, unknown>()
    const clock = { t: T0 }
    const sessions = [await session(db, 'A', clock), await session(db, 'B', clock), await session(db, 'C', clock)]
    for (let i = 0; i < 16; i++) {
      for (const [j, h] of sessions.entries()) { clock.t += 70_000; await end(h, `t${i}-${j}`, { durationMs: 60_000 }) }
    }
    const g = shownOf(db)!
    expect(g.dayExp).toBeGreaterThan(DAY_TARGET)
    // Each session alone stays under the guide; together they cross it, and past it a turn counts a quarter.
    for (const sid of ['A', 'B', 'C']) {
      let alone = newGame()
      for (const e of (db.get(`game:s:${sid}`) as any).entries) alone = playTurn(alone, e.op, e.at, sid).state
      expect(alone.dayExp, sid).toBeLessThan(DAY_TARGET)
    }
    expect(g.exp).toBe(DAY_TARGET + (g.dayExp - DAY_TARGET) * 0.25)
  })

  test('the α save (one `game` key) becomes the base once; turns then go to the shard', async ($, on) => {
    const alpha = { ...newGame(), exp: 500, toast: false, n: { ...newGame().n, turns: 40 } }
    const sid = { v: 'sess1234abcd' }
    const w = world(on, { saved: { game: alpha }, sid })
    await $.session.start(SESSION)
    expect(w.sets.filter((k) => k === 'game')).toEqual(['game'])
    expect((w.db.get('game') as any).sh).toEqual({ folded: {}, ids: [] })
    expect(w.game()!.exp).toBe(500)                                    // nothing of α's progress is lost
    sid.v = 'sess2'
    await $.session.start(SESSION)                                     // another session starts: nothing to do
    await $.turn.complete(complete())
    expect(w.sets.filter((k) => k === 'game')).toEqual(['game'])
    expect(w.db.has('game:s:sess2')).toBe(true)
    expect(w.game()!.n.turns).toBe(41)
    expect(w.game()!.exp).toBeGreaterThan(500)
    expect(w.db.has('game:lock')).toBe(false)                          // the lock is let go
  })

  test('entries older than 2 days fold into the base under the lock; what shows does not change', async () => {
    const db = new Map<string, unknown>()
    const clock = { t: T0 }
    const a = await session(db, 'A', clock)
    for (let i = 0; i < 3; i++) { clock.t += 60_000; await end(a, `a${i}`) }
    const before = shownOf(db)!
    clock.t += 3 * DAY
    await end(a, 'late')
    const base = db.get('game') as any
    expect(base.sh.folded).toEqual({ A: 3 })
    expect(shownOf(db)!.n.turns).toBe(before.n.turns + 1)
    clock.t += 60_000
    await end(a, 'next')                                               // the next write drops what the base holds
    expect((db.get('game:s:A') as any).entries.map((e: any) => e.id)).toEqual(['A:late', 'A:next'])
    expect(shownOf(db)!.n.turns).toBe(before.n.turns + 2)
    expect(db.has('game:lock')).toBe(false)
  })

  test('3 game-code errors in a session pause the game there: nothing more is counted, the 設定 tab says why', async ($, on) => {
    // Another session's shard holds entries the game cannot play (a clock stamp of the right shape that is no date makes game.ts throw).
    const bad = (i: number) => ({ seq: i, id: `o${i}`, at: T0 - 10_000 + i, op: { reason: 'answer', durationMs: 1, now: T0, local: '2026-13-45T99:99', tools: 0, steps: 0, tests: 0 } })
    const w = world(on, { saved: { 'game:s:other': { v: 1, sid: 'other', at: T0, entries: [bad(1), bad(2), bad(3)] } } })
    await $.session.start(SESSION)
    expect(w.toasts).toContain('冒険を休止した（理由は 冒険の書の 設定）')
    await $.turn.complete(complete())
    expect(w.db.has('game:s:sess1234abcd')).toBe(false)                // paused: the turn is not recorded
    await $.command.run(pix('game'))
    const pane = await $.ui.mount(HERO_PANE(32))
    await pane.press({ key: 'hero-tab-settings' })
    const all = (await lines(pane)).join('\n')
    expect(all).toMatch(/休止中（replay: Error: apply failed/)
    expect(all).toMatch(/新しいセッションで再開します/)
    await pane.unmount()
    expect(w.logs.filter((l) => /pixelband quest: error replay/.test(l)).length).toBe(3)
  })

  test('one bad entry is one error, counted once: the game goes on', async () => {
    const db = new Map<string, unknown>([['game:s:other', { v: 1, sid: 'other', at: T0, entries: [{ seq: 1, id: 'o1', at: T0 - 5, op: { reason: 'answer', durationMs: 1, now: T0, local: '2026-13-45T99:99', tools: 0, steps: 0, tests: 0 } }] }]])
    const clock = { t: T0 }
    const a = await session(db, 'A', clock)
    for (let i = 0; i < 4; i++) { clock.t += 60_000; await end(a, `a${i}`) }
    expect(a.safety.errors).toBe(1)
    expect(a.safety.paused).toBe(false)
    expect(shownOf(db)!.n.turns).toBe(4)
  })

  test('a failed write keeps the turn in memory and goes again at the next turn end', async ($, on) => {
    const w = world(on, { failOnce: ['game:s:'] })
    await $.session.start(SESSION)
    await $.turn.complete(complete())
    expect(w.db.has('game:s:sess1234abcd')).toBe(false)
    expect(w.logs.some((l) => /save failed \(kept in memory/.test(l))).toBe(true)
    let pane = await $.ui.mount(HERO_PANE(32))
    let all = (await lines(pane)).join('\n')
    expect(all).toMatch(/保存できませんでした/)
    expect(all).toMatch(/勇者  Lv 2/)                                  // the pane shows the turn all the same
    await pane.unmount()
    await $.turn.complete(complete())
    expect((w.db.get('game:s:sess1234abcd') as any).entries.length).toBe(2)
    expect(w.game()!.n.turns).toBe(2)
    pane = await $.ui.mount(HERO_PANE(32))
    expect((await lines(pane)).join('\n')).not.toMatch(/保存できませんでした/)
    await pane.unmount()
  })

  test('on the desktop the cards are a Client (kept across redraws, so nothing reloads); a redraw of the same content hands it the same props', async ($, on) => {
    const w = world(on, { saved: { game: { ...newGame(), exp: 100 } } })
    await $.session.start(SESSION)
    await $.command.run(pix('scene quest'))
    await $.command.run(pix('game'))
    const cards = async () => { const p = await $.ui.mount(HERO_PANE(32)); const c = await p.find({ type: 'Client' }); const svg = await p.find({ type: 'Svg' }); await p.unmount(); return { c, svg } }
    const first = await cards()
    expect(first.svg).toBeFalsy()                                     // no image to reload (PLAN 29)
    expect(String(first.c?.props.module)).toMatch(/cards-client\.tsx$/)
    const props = first.c?.props.props
    expect(props.blocks.length).toBeGreaterThan(2)
    expect(JSON.stringify(props)).not.toContain('null')               // JSON only, nothing undefined
    await w.clock.advance(1000)
    expect((await cards()).c?.props.props).toEqual(props)             // the same content: the same props, the motion is not replayed
    const pane = await $.ui.mount(HERO_PANE(32))
    await pane.press({ key: 'hero-tab-ach' })
    await settle()
    const ach = await pane.findAll({ type: 'Client' })
    expect(ach.map((x: any) => x.key ?? x.props.key)).toEqual(expect.arrayContaining(['ach-cards', 'ach-view-cards']))
    await pane.unmount()
  })

  test('the テーマ switch: 月夜 by default, 手帳 on press, saved, and the pane ground and bars follow it', async ($, on) => {
    const w = world(on, { saved: { game: { ...newGame(), exp: 100 } } })
    await $.session.start({ ...SESSION, surface: 'terminal' })
    await $.command.run(pix('scene quest'))
    await $.command.run(pix('game'))
    const pane = await $.ui.mount(HERO_PANE(32))
    // the pane has no ground of its own (the app's shows through); the cards carry the look
    expect((await pane.findAll({ type: 'Box' }))[0]?.props.backgroundColor).toBeUndefined()
    const ground = async () => (await pane.findAll({ type: 'Box' })).find((b: any) => b.props.borderStyle === 'round')?.props.backgroundColor
    const cards = async () => JSON.stringify((await pane.find({ type: 'Client' }))?.props.props ?? {})
    expect(await cards()).toContain('#131B2E')                       // DS02's card surface
    await pane.press({ key: 'hero-tab-settings' })
    for (const l of await lines(pane)) expect(width(l), l).toBeLessThanOrEqual(32)
    expect((await pane.find({ key: 'set-journal' }))?.props.label).toBe('手帳にする')
    await pane.press({ key: 'set-journal' })
    await settle()
    expect(w.game()!.ui.journal).toBe(true)
    expect((await pane.find({ key: 'set-journal' }))?.props.label).toBe('月夜にする')
    expect(await ground()).toBe(THEMES.journal.card)
    await pane.press({ key: 'hero-tab-adventure' })
    expect(await cards()).toContain('#F4E6C8')                       // DS01's paper card
    expect(await cards()).not.toContain('#131B2E')
    await pane.press({ key: 'hero-tab-settings' })
    await pane.press({ key: 'set-journal' })
    await settle()
    expect(w.game()!.ui.journal).toBe(false)
    await pane.unmount()
  })

  test('the 設定 tab at 32 columns: entry, HUD, toast and pause switch, and they persist into a new session', async ($, on) => {
    const sid = { v: 'sess1234abcd' }
    const w = world(on, { saved: { game: { ...newGame(), exp: 100, toast: false } }, sid })
    await $.session.start({ ...SESSION, surface: 'terminal' })
    await $.command.run(pix('scene quest'))
    await $.command.run(pix('game'))
    const pane = await $.ui.mount(HERO_PANE(32))
    await pane.press({ key: 'hero-tab-settings' })
    for (const l of await lines(pane)) expect(width(l), l).toBeLessThanOrEqual(32)
    expect((await pane.find({ key: 'set-entry' }))?.props.label).toBe('隠す')
    await pane.press({ key: 'set-entry' })
    await pane.press({ key: 'set-toast' })
    await settle()
    expect((await pane.find({ key: 'set-entry' }))?.props.label).toBe('出す')
    expect((await pane.find({ key: 'set-toast' }))?.props.label).toBe('オフにする')
    let ui = await $.ui.mount(band('terminal'))
    expect(await ui.find({ key: 'pb-hero' })).toBeFalsy()
    expect((await lines(ui)).join('|')).toMatch(/(^|\|)Lv 4 /)  // the HUD takes the entry's row
    await ui.unmount()
    await pane.press({ key: 'set-hud' })
    await settle()
    ui = await $.ui.mount(band('terminal'))
    expect(await ui.find({ key: 'pb-hud' })).toBeFalsy()
    expect((await ui.find({ key: 'art' }))?.props.rows).toBeGreaterThan(0)
    await ui.unmount()
    await pane.press({ key: 'set-on' })                               // pause: turns count nothing
    await settle()
    await pane.unmount()
    await $.turn.complete(complete())
    expect(w.game()!.exp).toBe(100)
    // A new session reads every switch back from the store.
    sid.v = 'sess2'
    await $.session.start({ ...SESSION, surface: 'terminal' })
    const g = w.game()!
    expect([g.ui.entry, g.hud, g.toast, g.on]).toEqual([false, false, true, false])
    const p2 = await $.ui.mount(HERO_PANE(32))
    await p2.press({ key: 'hero-tab-settings' })
    expect((await p2.find({ key: 'set-on' }))?.props.label).toBe('再開')
    await p2.press({ key: 'set-on' })
    await settle()
    await p2.unmount()
    await $.turn.complete(complete())
    expect(w.game()!.exp).toBeGreaterThan(100)
  })

  test('reset from the 設定 tab asks in the pane first; only 「消して始め直す」 clears, and the settings stay', async ($, on) => {
    const w = world(on, { saved: { game: { ...newGame(), exp: 400, toast: true, ui: { entry: false } } } })
    await $.session.start(SESSION)
    await $.command.run(pix('game'))
    let pane = await $.ui.mount(HERO_PANE(32))
    await pane.press({ key: 'hero-tab-settings' })
    await pane.press({ key: 'set-reset' })
    await settle()
    expect(w.game()!.exp).toBe(400)                                    // asking changes nothing
    expect((await lines(pane)).join('\n')).toMatch(/Lv 1 から始め直しますか/)
    await pane.press({ key: 'hero-reset-no' })
    await settle()
    expect(w.game()!.exp).toBe(400)
    await pane.press({ key: 'set-reset' })
    await settle()
    await pane.press({ key: 'hero-reset-yes' })
    await settle()
    const g = w.game()!
    expect([g.exp, g.n.turns, g.toast, g.ui.entry]).toEqual([0, 0, true, false])
    await pane.unmount()
  })

  test('the 設定 tab opens the /pixelband menu', async ($, on) => {
    const w = world(on)
    await $.session.start(SESSION)
    await $.command.run(pix('game'))
    const pane = await $.ui.mount(HERO_PANE(32))
    await pane.press({ key: 'hero-tab-settings' })
    await pane.press({ key: 'set-menu' })
    await settle()
    expect(w.panes.some((p) => p.id === 'pixelband')).toBe(true)
    await pane.unmount()
  })

  test('back after days away: 「おかえり」 in 最近, nothing lost, and the first turn back is rested', () => {
    let s = playTurn(newGame(), { reason: 'answer', durationMs: 5_000, now: T0, local: LOCAL0, tools: 1, steps: 0, tests: 0 }, T0, 's').state
    const later = T0 + 3 * DAY + 3_600_000
    const t: Turn = { reason: 'answer', durationMs: 5_000, now: later, local: localStamp(later, new Date(later).getTimezoneOffset()), tools: 1, steps: 0, tests: 0 }
    const r = playTurn(s, t, later, 's')
    expect(r.state.story.slice(0, 2)).toEqual(WELCOME.map((l) => l.replace('{days}', '3')))
    expect(r.state.exp - s.exp).toBe(2 * (10 + 1))
    expect(r.events.some((e) => e.k === 'welcome')).toBe(true)
    // A day's gap is no welcome.
    const soon = T0 + WELCOME_MS - 60_000
    expect(playTurn(s, { ...t, now: soon, local: localStamp(soon, new Date(soon).getTimezoneOffset()) }, soon, 's').events.some((e) => e.k === 'welcome')).toBe(false)
  })

  test('the HUD line is cut to the band', () => {
    expect(hudText({ ...newGame(), exp: 100 }, 80)).toMatch(/^Lv 4 ━*─* 第 1 章$/)
    expect(width(hudText(newGame(), 12))).toBeLessThanOrEqual(12)
  })
})

describe('W3-c: the real world begins only on the player\'s press', () => {
  const DAY = 86_400_000
  /** A save from the α–β test world: progress, a world, no `world` field (written before v0.7.0). */
  const alphaSave = () => {
    const { world: _w, ...g } = { ...newGame(), exp: 500, toast: false, seed: 12345, origin: 1, partyOrder: [1, 0, 2, 3, 4, 5, 6], story: ['テストの最近'], n: { ...newGame().n, turns: 40 } }
    return g
  }
  const banner = { 'image:global': { w: 2, h: 1, rgb: 'AAAA', name: 'mine.png' }, 'view:global': { zoom: 1.5, x: 0.2, y: 0.4 } }
  const band = (db: Map<string, unknown>) => structuredClone(Object.fromEntries([...db].filter(([k]) => !k.startsWith('game'))))
  const heroPanes = (w: { panes: any[] }) => w.panes.filter((p) => p.id === 'pixelband-hero')

  test('a test-world save opens the 冒険の書 on the question once a session, without the keyboard; nothing changes until a press', async ($, on) => {
    const sid = { v: 'sessA' }
    const w = world(on, { saved: { game: alphaSave(), ...banner }, sid })
    await $.session.start(SESSION)
    expect(heroPanes(w).length).toBe(1)
    expect(heroPanes(w)[0].focus).toBeFalsy()
    expect(w.panes.some((p) => p.id === 'pixelband-start')).toBe(false)  // the toast question waits behind it
    const g0 = w.game()!
    expect([g0.world, g0.exp, g0.seed, askWorld(g0)]).toEqual([null, 500, 12345, true])
    const pane = await $.ui.mount(HERO_PANE(32))
    const all = (await lines(pane)).join('\n')
    expect(all).toMatch(/v0\.7\.0「旅立ち」/)
    expect(all).toMatch(/Lv \d+・40 ターン/)
    expect(all).toMatch(/テストの記録（Lv・実績・装備）は、すべてのセッションで消える/)
    expect(all).toMatch(/押すまで何も変わらない/)
    expect((await pane.find({ key: 'hero-world-real' }))?.props.label).toBe('本番の世界を始める（テストの記録は消える）')
    expect((await pane.find({ key: 'hero-world-test' }))?.props.label).toBe('テストの世界を続ける')
    await pane.unmount()
    // Until a press the test world plays on, and the question is asked again in each new session (once).
    await $.turn.complete(complete())
    expect(w.game()!.exp).toBeGreaterThan(500)
    expect(w.game()!.world).toBe(null)
    await $.session.start(SESSION)
    expect(heroPanes(w).length).toBe(1)                                // the same session: not again
    sid.v = 'sessB'
    await $.session.start(SESSION)
    expect(heroPanes(w).length).toBe(2)
    expect(w.db.get('image:global')).toEqual(banner['image:global'])
    expect(w.db.get('view:global')).toEqual(banner['view:global'])
  })

  test('「本番の世界を始める」: Lv 1, a new seed and the prologue for every session; banners, pixelband and 冒険の書 settings untouched', async ($, on) => {
    const w = world(on, { saved: { game: { ...alphaSave(), ui: { entry: false }, hud: false }, ...banner } })
    await $.session.start(SESSION)
    const before = band(w.db)
    const pane = await $.ui.mount(HERO_PANE(32))
    await pane.press({ key: 'hero-world-real' })
    await settle()
    const g = w.game()!
    expect([g.world, g.exp, g.n.turns, levelOf(g.exp)]).toEqual(['real', 0, 0, 1])
    expect(g.seed).not.toBe(0)
    expect(g.seed).not.toBe(12345)
    expect(g.story).toEqual(prologueOf(g))
    expect(g.ach.c.turns).toBe(0)
    expect([g.toast, g.ui.entry, g.hud, g.on]).toEqual([false, false, false, true])
    expect(band(w.db)).toEqual(before)                                 // banner images and the band's config: not one key changed
    expect(w.toasts).toContain('本番の世界が始まった。Lv 1 から')
    expect((await lines(pane)).join('\n')).not.toMatch(/旅立ち/)       // back to the tabs
    await pane.unmount()
    // The real world goes on: its seed stays, turns count, and no question is asked again.
    await $.turn.complete(complete())
    const g2 = w.game()!
    expect([g2.world, g2.seed, g2.n.turns]).toEqual(['real', g.seed, 1])
    const opened = heroPanes(w).length
    await $.session.start(SESSION)
    expect(heroPanes(w).length).toBe(opened)
  })

  test('「テストの世界を続ける」 keeps everything and asks no more; 設定 › 世界 can still begin the real world', async ($, on) => {
    const sid = { v: 'sessA' }
    const w = world(on, { saved: { game: alphaSave() }, sid })
    await $.session.start(SESSION)
    let pane = await $.ui.mount(HERO_PANE(32))
    await pane.press({ key: 'hero-world-test' })
    await settle()
    const g = w.game()!
    expect([g.world, g.exp, g.seed, g.n.turns, g.story]).toEqual(['test', 500, 12345, 40, ['テストの最近']])
    expect(w.toasts).toContain('テストの世界を続ける（本番は 設定 からいつでも）')
    await pane.unmount()
    sid.v = 'sessB'
    await $.session.start(SESSION)
    expect(heroPanes(w).length).toBe(1)                                // a new session: no question
    await $.command.run(pix('game'))
    pane = await $.ui.mount(HERO_PANE(32))
    expect((await lines(pane)).join('\n')).not.toMatch(/旅立ち/)       // the tabs, not the question
    await pane.press({ key: 'hero-tab-settings' })
    const set = (await lines(pane)).join('\n')
    expect(set).toMatch(/世界/)
    expect(set).toMatch(/テスト/)
    await pane.press({ key: 'set-world' })
    expect((await lines(pane)).join('\n')).toMatch(/v0\.7\.0「旅立ち」/)
    expect(w.game()!.exp).toBe(500)                                    // asking changes nothing
    await pane.press({ key: 'hero-world-real' })
    await settle()
    expect([w.game()!.world, w.game()!.exp]).toEqual(['real', 0])
    await pane.unmount()
  })

  test('a new install is the real world from the start: no question', async ($, on) => {
    const w = world(on)
    await $.session.start(SESSION)
    expect(heroPanes(w).length).toBe(0)
    await $.turn.complete(complete())
    expect(w.game()!.world).toBe('real')
    expect(askWorld(w.game()!)).toBe(false)
    // A test-world save that never played is no loss either: it becomes the real world as it starts.
    const empty = loadGame({ exp: 0 })
    expect([empty.world, askWorld(empty)]).toEqual([null, false])
    const t: Turn = { reason: 'answer', durationMs: 5_000, now: T0, local: LOCAL0, tools: 1, steps: 0, tests: 0 }
    expect(HERO_RULES.apply(empty, t, { sid: 's', id: 's:1', at: T0 }).state.world).toBe('real')
    expect(HERO_RULES.apply(loadGame(alphaSave()), t, { sid: 's', id: 's:1', at: T0 }).state.world).toBe(null)
  })

  test('the pane closed on a question puts it away: the next open shows the tabs', async ($, on) => {
    const w = world(on, { saved: { game: { ...newGame(), exp: 400 } } })
    await $.session.start(SESSION)
    await $.command.run(pix('game reset'))
    await w.clock.advance(1000)
    await $.command.run(pix('game'))                                   // closes it (Esc does the same)
    expect(w.closed.some((c) => c.id === 'pixelband-hero')).toBe(true)
    await w.clock.advance(1000)
    await $.command.run(pix('game'))
    const pane = await $.ui.mount(HERO_PANE(32))
    expect((await lines(pane)).join('\n')).not.toMatch(/始め直しますか/)
    await pane.unmount()
    expect(w.game()!.exp).toBe(400)
  })
})

describe('W3-c review fixes', () => {
  const sessionOn = async (db: Map<string, unknown>, sid: string, clock: { t: number }, store?: (io: any) => void) => {
    const hero = newHero()
    const io: any = { ...memIo(db, sid, clock), bump: () => 0, log: () => 0, toast: () => 0, entry: () => 0, panes: async () => [], open: async () => ({ isPlaced: true }), close: async () => 0, menu: async () => 0, openQuiet: async () => ({ isPlaced: true }), prologue: () => 0 }
    store?.(io)
    hero.io = io
    await heroSessionStart(hero)
    return hero
  }
  const end = (hero: Hero, turnId: string) => { hero.acc = { tools: 1, steps: 0, tests: 0, edits: 0, reads: 0, runs: 0 }; return heroTurnComplete(hero, complete({ turnId })) }

  test('a read that is not whole writes nothing over this session\'s shard; the turns are held and recorded once it reads', async () => {
    const db = new Map<string, unknown>()
    const clock = { t: T0 }
    let a = await sessionOn(db, 'A', clock)
    for (let i = 0; i < 2; i++) { clock.t += 60_000; await end(a, `a${i}`) }
    expect((db.get('game:s:A') as any).entries.length).toBe(2)
    // The mod reloads (nothing in memory), and this session's own shard cannot be read for a while.
    const broken = { on: true }
    a = await sessionOn(db, 'A', clock, (io) => {
      const get = io.store.get
      io.store.get = async (k: string) => { if (broken.on && k === 'game:s:A') throw new Error('busy'); return get(k) }
    })
    clock.t += 60_000
    expect(await end(a, 'a2')).toEqual([])
    expect((db.get('game:s:A') as any).entries.length).toBe(2)          // the two stored turns are still there
    expect(a.safety.readFail).toMatch(/game:s:A/)
    expect(a.safety.errors).toBe(0)                                    // store trouble, not a game error
    expect(statusLines(a).join('')).toMatch(/記録を読めませんでした/)
    broken.on = false
    clock.t += 60_000
    await end(a, 'a3')
    expect((db.get('game:s:A') as any).entries.map((e: any) => e.id)).toEqual(['A:a0', 'A:a1', 'A:a2', 'A:a3'])
    expect(shownOf(db)!.n.turns).toBe(4)
    expect(a.safety.readFail).toBe(null)
  })

  test('an unreadable base never shows as a near-empty record', async () => {
    const db = new Map<string, unknown>([['game', { ...newGame(), exp: 900, sh: { folded: {}, ids: [] } }]])
    const clock = { t: T0 }
    const ok = await sessionOn(db, 'A', clock)
    expect(ok.game.exp).toBe(900)
    const a = await sessionOn(db, 'A', clock, (io) => {
      const get = io.store.get
      io.store.get = async (k: string) => { if (k === 'game') throw new Error('busy'); return get(k) }
    })
    expect(a.game.exp).toBe(0)                                         // nothing read yet: never shown as the player's
    expect(a.safety.readFail).toMatch(/game: read failed/)
    clock.t += 60_000
    expect(await end(a, 'b1')).toEqual([])                             // no false 「Lv 2 になった」
    expect(db.has('game:s:A')).toBe(false)
  })

  test('paused as one session last read it, resumed by another: its turns count again', async () => {
    const db = new Map<string, unknown>()
    const clock = { t: T0 }
    const a = await sessionOn(db, 'A', clock), b = await sessionOn(db, 'B', clock)
    clock.t += 1000; await heroSetting(a, 'on', false)
    clock.t += 60_000; await end(b, 'b0')                              // B now holds the game as paused
    expect(b.game.on).toBe(false)
    clock.t += 1000; await heroSetting(a, 'on', true)
    clock.t += 60_000; await end(b, 'b1')
    expect(shownOf(db)!.n.turns).toBe(1)
    expect(b.game.on).toBe(true)
  })

  test('a full list of counted plan steps forgets the oldest only: a list sent again counts nothing new', () => {
    const hero = newHero()
    const todos = Array.from({ length: 500 }, (_, i) => ({ content: `t${i}`, status: 'completed' }))
    expect(planSteps(hero, { tool: 'TodoWrite', todos })).toBe(500)
    expect(planSteps(hero, { tool: 'TodoWrite', todos: [...todos.slice(1), { content: 'new', status: 'completed' }] })).toBe(1)
  })
})

describe('themes.ts', () => {
  test('splitBar finds a bar run and its fill and track; short runs and plain lines are not bars', () => {
    expect(splitBar('EXP ━━━───── 3')).toEqual({ head: 'EXP ', fill: '━━━', track: '─────', tail: ' 3' })
    expect(splitBar('━━━━ 642 / 1,000 ターン')).toEqual({ head: '', fill: '━━━━', track: '', tail: ' 642 / 1,000 ターン' })
    expect(splitBar('HP  ────────')?.fill).toBe('')
    expect(splitBar('第 2 章 ささやきの森')).toBeNull()
    expect(splitBar('a ━─ b')).toBeNull()
  })
})

describe('the pane focus guard (PLAN 29)', () => {
  test('a focus move to where the ring already is is kept without a draw; a real move goes on', async () => {
    const hero = newHero()
    const calls: unknown[] = []
    const next = async (e: unknown) => { calls.push(e); return {} }
    expect(await heroFocus(hero, { element: 'hero-tab-adventure' }, next)).toEqual({})
    expect(calls.length).toBe(1)                                       // the first landing draws
    await heroFocus(hero, { element: 'hero-tab-adventure' }, next)
    await heroFocus(hero, { element: 'hero-tab-adventure' }, next)
    expect(calls.length).toBe(1)                                       // the same place again: kept, no draw
    await heroFocus(hero, { element: 'hero-tab-ach' }, next)
    expect(calls.length).toBe(2)                                       // Tab to another button: moves
    await heroFocus(hero, {}, next)
    await heroFocus(hero, {}, next)
    expect(calls.length).toBe(3)                                       // off the buttons once, then kept
    expect(hero.draws).toMatchObject({ focus: 6, kept: 3 })
  })
})

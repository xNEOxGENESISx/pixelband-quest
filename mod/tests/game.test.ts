import { describe, expect, test, tier } from 'claude-code/testing'
import {
  applyTurn, bossOf, chapterOf, expAt, gameDay, levelOf, loadGame, localStamp, needFor, newGame,
  type GameState, type Turn,
} from '../hooks/game'

tier('user')

const MIN = 60_000
const T0 = Date.UTC(2026, 9, 22, 1, 0) // 10:00 JST

// A plain short main turn: +10 and nothing else.
const turn = (o: Partial<Turn> = {}): Turn => ({
  reason: 'answer', durationMs: 5_000, now: T0, local: '2026-10-22T10:00', tools: 0, steps: 0, tests: 0, ...o,
})

// Past the day's first 3 turns and no break: no rested bonus.
const warm = (o: Partial<GameState> = {}): GameState => ({
  ...newGame(), day: '2026-10-22', dayTurns: 3, dayExp: 100, lastTurnAt: T0 - 10 * MIN, ...o,
})

const gain = (s: GameState, t: Partial<Turn>) => applyTurn(s, turn(t)).state.exp - s.exp

describe('game: the EXP table (GAME-DESIGN §4.1)', () => {
  test('a finished main turn earns +10', async () => {
    expect(gain(warm(), {})).toBe(10)
  })

  test('work time: +1 per 20 s, at most +6 (two minutes)', async () => {
    expect(gain(warm(), { durationMs: 19_999 })).toBe(10)
    expect(gain(warm(), { durationMs: 20_000 })).toBe(11)
    expect(gain(warm(), { durationMs: 100_000 })).toBe(15)
    expect(gain(warm(), { durationMs: 120_000 })).toBe(16)
  })

  test('a turn over two minutes is a mid-boss: +5, not more for longer turns', async () => {
    expect(gain(warm(), { durationMs: 120_001 })).toBe(21)
    expect(gain(warm(), { durationMs: 3_600_000 })).toBe(21)
    expect(applyTurn(warm(), turn({ durationMs: 130_000 })).state.n.longTurns).toBe(1)
  })

  test('tool successes: +1 each, at most +6', async () => {
    expect(gain(warm(), { tools: 3 })).toBe(13)
    expect(gain(warm(), { tools: 40 })).toBe(16)
  })

  test('plan steps: +3 each, at most +9', async () => {
    expect(gain(warm(), { steps: 2 })).toBe(16)
    expect(gain(warm(), { steps: 7 })).toBe(19)
  })

  test('tests passed: +3 once per turn', async () => {
    expect(gain(warm(), { tests: 1 })).toBe(13)
    expect(gain(warm(), { tests: 5 })).toBe(13)
  })

  test('every cap at once: 44', async () => {
    expect(gain(warm({ lastWasError: true }), { durationMs: 600_000, tools: 99, steps: 99, tests: 99 })).toBe(44)
  })

  test('an error or aborted turn earns +2 and loses nothing', async () => {
    for (const reason of ['error', 'aborted', 'refusal'] as const) {
      const s = warm({ exp: 500 })
      const r = applyTurn(s, turn({ reason, tools: 6, steps: 3, durationMs: 300_000 }))
      expect(r.state.exp).toBe(502)
      expect(r.state.lastWasError).toBe(true)
      expect(r.events).toEqual([])
    }
  })

  test('recovering: the first finished turn after an error gets +5, once', async () => {
    const e = applyTurn(warm(), turn({ reason: 'error' })).state
    expect(e.errStreak).toBe(1)
    const r = applyTurn(e, turn({ now: T0 + MIN }))
    expect(r.state.exp - e.exp).toBe(15)
    expect(r.state.n.recovers).toBe(1)
    expect(r.state.errStreak).toBe(0)
    expect(gain(r.state, { now: T0 + 2 * MIN })).toBe(10)
  })

  test('10× the tokens → the same EXP (usage is never read)', async () => {
    const small = { ...turn({ tools: 2 }), usage: { input_tokens: 1_000, output_tokens: 200 } } as Turn
    const big = { ...turn({ tools: 2 }), usage: { input_tokens: 10_000, output_tokens: 2_000 } } as Turn
    expect(applyTurn(warm(), big)).toEqual(applyTurn(warm(), small))
  })

  test('a subagent turn earns nothing and changes nothing', async () => {
    const s = warm()
    const r = applyTurn(s, turn({ agentId: 'a1', tools: 6, steps: 3 }))
    expect(r.state).toEqual(s)
    expect(r.events).toEqual([])
  })

  test('bad counts are read as 0', async () => {
    expect(gain(warm(), { tools: -3, steps: Number.NaN, tests: Infinity, durationMs: -1 })).toBe(10)
  })

  test('the input state is not changed', async () => {
    const s = warm()
    const copy = JSON.parse(JSON.stringify(s))
    applyTurn(s, turn({ tools: 4 }))
    expect(s).toEqual(copy)
  })
})

describe('game: rested ×2', () => {
  test('the first 3 finished turns of a day are doubled, the 4th is not', async () => {
    let s = { ...newGame(), lastTurnAt: T0 - 5 * MIN, day: '2026-10-22' }
    const got: number[] = []
    for (let i = 0; i < 4; i++) {
      const r = applyTurn(s, turn({ now: T0 + i * MIN, tools: 1 }))
      got.push(r.state.exp - s.exp)
      s = r.state
    }
    expect(got).toEqual([22, 22, 22, 11])
    expect(s.n.rests).toBe(3)
  })

  test('error turns do not use up the 3 rested turns', async () => {
    let s = { ...newGame(), lastTurnAt: T0 - 5 * MIN, day: '2026-10-22' }
    s = applyTurn(s, turn({ reason: 'error' })).state
    expect(s.exp).toBe(2)
    expect(s.dayTurns).toBe(0)
  })

  test('the first finished turn after a 60-minute break is doubled', async () => {
    const s = warm()
    const end = s.lastTurnAt + 60 * MIN + 30_000
    expect(gain(s, { now: end, durationMs: 30_000 })).toBe(22) // started exactly 60 min after the last turn
    expect(gain(s, { now: end - 1, durationMs: 30_000 })).toBe(11)
  })

  test('a break and the first turns of a day do not stack (×2, not ×4)', async () => {
    const s = { ...newGame(), day: '2026-10-21', lastTurnAt: T0 - 600 * MIN }
    expect(gain(s, {})).toBe(20)
  })
})

describe('game: the daily soft cap (600, then ×0.25)', () => {
  test('EXP past 600 counts a quarter', async () => {
    expect(gain(warm({ dayExp: 590 }), { tools: 6, durationMs: 80_000 })).toBe(12.5) // 20: 10 under the cap + 10 × 0.25
    expect(gain(warm({ dayExp: 700 }), {})).toBe(2.5)
    expect(applyTurn(warm({ dayExp: 590 }), turn({ tools: 6, durationMs: 80_000 })).state.dayExp).toBe(610)
  })

  test('rested EXP is doubled before the cap', async () => {
    const s = warm({ dayExp: 590, dayTurns: 2 })
    expect(gain(s, {})).toBe(10 + 10 * 0.25)
  })

  test('an error turn past the cap counts a quarter too', async () => {
    expect(gain(warm({ dayExp: 650 }), { reason: 'error' })).toBe(0.5)
  })

  test('the day turns at 05:00 local time', async () => {
    expect(gameDay('2026-10-23T04:59')).toBe('2026-10-22')
    expect(gameDay('2026-10-23T05:00')).toBe('2026-10-23')
    expect(gameDay('2026-01-01T00:30')).toBe('2025-12-31')
    expect(() => gameDay('yesterday')).toThrow()
  })

  test('at 04:59 the cap still holds, at 05:00 it resets and rested turns come back', async () => {
    const s = warm({ dayExp: 700, lastTurnAt: Date.UTC(2026, 9, 22, 19, 50) })
    const late = applyTurn(s, turn({ now: Date.UTC(2026, 9, 22, 19, 59), local: '2026-10-23T04:59' }))
    expect(late.state.exp - s.exp).toBe(2.5)
    expect(late.state.day).toBe('2026-10-22')
    const next = applyTurn(late.state, turn({ now: Date.UTC(2026, 9, 22, 20, 0), local: '2026-10-23T05:00' }))
    expect(next.state.exp - late.state.exp).toBe(20)
    expect(next.state.day).toBe('2026-10-23')
    expect(next.state.dayExp).toBe(20)
    expect(next.state.dayTurns).toBe(1)
    expect(next.state.n.days).toBe(s.n.days + 1)
  })

  test('a clock that goes back does not reopen the day', async () => {
    const s = warm({ day: '2026-10-23', dayExp: 700 })
    const r = applyTurn(s, turn({ local: '2026-10-22T12:00' }))
    expect(r.state.day).toBe('2026-10-23')
    expect(r.state.exp - s.exp).toBe(2.5)
  })

  test('localStamp gives the local wall clock from the offset getTimezoneOffset reports', async () => {
    expect(localStamp(Date.UTC(2026, 9, 22, 19, 59), -540)).toBe('2026-10-23T04:59')
    expect(localStamp(Date.UTC(2026, 9, 22, 19, 59), 0)).toBe('2026-10-22T19:59')
  })
})

describe('game: level curve, chapters, bosses (WORLD-MAP §1–2)', () => {
  test('EXP to the next level = max(10, round(14 × Lv^0.8))', async () => {
    expect(needFor(1)).toBe(14)
    expect(needFor(2)).toBe(24)
    expect(needFor(100)).toBe(557)
    expect(needFor(300)).toBe(1342)
    expect(needFor(499)).toBe(2017) // WORLD-MAP's "Lv499→500 は 2,020" is needFor(500)
    expect(needFor(500)).toBe(2020)
  })

  test('cumulative EXP and levels, capped at 500', async () => {
    expect(expAt(1)).toBe(0)
    expect(expAt(2)).toBe(14)
    expect(expAt(3)).toBe(38)
    expect(levelOf(0)).toBe(1)
    expect(levelOf(13.75)).toBe(1)
    expect(levelOf(14)).toBe(2)
    expect(levelOf(expAt(300))).toBe(300)
    expect(levelOf(expAt(300) - 0.25)).toBe(299)
    expect(levelOf(expAt(500))).toBe(500)
    expect(levelOf(1e12)).toBe(500)
  })

  test('part 1 chapter gates: 1/10/19/28/37/46/54/62', async () => {
    const at = [1, 9, 10, 18, 19, 28, 37, 45, 46, 53, 54, 61, 62, 68, 69, 500].map(chapterOf)
    expect(at).toEqual([1, 1, 2, 2, 3, 4, 5, 5, 6, 6, 7, 7, 8, 8, 8, 8])
  })

  test('boss HP = EXP left to the next gate', async () => {
    expect(bossOf(0)).toEqual({ chapter: 1, hp: expAt(10), max: expAt(10) })
    expect(bossOf(expAt(10) - 5)).toEqual({ chapter: 1, hp: 5, max: expAt(10) })
    expect(bossOf(expAt(10))).toEqual({ chapter: 2, hp: expAt(19) - expAt(10), max: expAt(19) - expAt(10) })
    expect(bossOf(expAt(62) + 1).chapter).toBe(8)
    expect(bossOf(expAt(62) + 1).hp).toBe(expAt(69) - expAt(62) - 1) // the part 1 boss guards Lv69 (part 2)
    expect(bossOf(expAt(80)).hp).toBe(0)
  })

  test('crossing a gate: levelUp, bossDefeated, chapterOpened', async () => {
    const s = warm({ exp: expAt(10) - 3 })
    const r = applyTurn(s, turn({}))
    expect(r.events).toEqual([
      { k: 'levelUp', from: 9, to: 10 },
      { k: 'bossDefeated', chapter: 1 },
      { k: 'chapterOpened', chapter: 2 },
    ])
  })

  test('one turn can jump several levels: one levelUp event', async () => {
    const r = applyTurn({ ...newGame(), day: '2026-10-21' }, turn({ tools: 6, steps: 3, tests: 1, durationMs: 130_000 }))
    expect(r.state.exp).toBe(78) // (10+6+6+9+3+5) ×2
    expect(r.events).toEqual([{ k: 'levelUp', from: 1, to: levelOf(78) }])
    expect(levelOf(78)).toBe(4)
  })

  test('no events when nothing is crossed', async () => {
    expect(applyTurn(warm(), turn({})).events).toEqual([])
  })
})

describe('game: the saved state v1', () => {
  test('nothing saved → a new game', async () => {
    expect(loadGame(undefined)).toEqual(newGame())
    expect(loadGame('junk')).toEqual(newGame())
    expect(newGame().v).toBe(1)
  })

  test('a partial v1 record loads with defaults for the rest', async () => {
    const g = loadGame({ v: 1, exp: 512.25, n: { turns: 40 }, day: '2026-10-22' })
    expect(g.exp).toBe(512.25)
    expect(g.day).toBe('2026-10-22')
    expect(g.n.turns).toBe(40)
    expect(g.n.steps).toBe(0)
    expect(g.dayExp).toBe(0)
    expect(g.on).toBe(true)
    expect(g.toast).toBe(null)
    expect(g.ach.c.turns).toBe(0)
    expect(g.ach.seenIds.turn).toEqual([])
  })

  test('values that cannot be read fall back to defaults', async () => {
    const g = loadGame({ v: 1, exp: 'lots', dayExp: -4, n: { turns: 'x', steps: 3 }, day: 7, toast: 'maybe', name: 42 })
    expect(g.exp).toBe(0)
    expect(g.dayExp).toBe(0)
    expect(g.n.turns).toBe(0)
    expect(g.n.steps).toBe(3)
    expect(g.day).toBe('')
    expect(g.toast).toBe(null)
    expect(g.name).toBe(null)
  })

  test('fields this version does not know are kept', async () => {
    const g = loadGame({ v: 1, exp: 3, seen: 'AAAA', future: { x: 1 } }) as GameState & Record<string, unknown>
    expect(g.seen).toBe('AAAA')
    expect(g.future).toEqual({ x: 1 })
  })

  test('a state survives JSON and plays on', async () => {
    const a = applyTurn(newGame(), turn({ tools: 2 })).state
    const back = loadGame(JSON.parse(JSON.stringify(a)))
    expect(back).toEqual(a)
    expect(applyTurn(back, turn({ now: T0 + MIN })).state).toEqual(applyTurn(a, turn({ now: T0 + MIN })).state)
  })
})

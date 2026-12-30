import { describe, expect, test, tier } from 'claude-code/testing'
import { localStamp, newGame, type Turn } from '../hooks/game'
import { flush, forSession, gameOn, guard, guardAsync, MAX_ERRORS, newSafety, notes, queue, type Safety } from '../hooks/safety'
import { BASE_KEY, gameRules, readStore, record, shardKey, shown, view, type Shard, type ShardStore } from '../hooks/shards'

tier('user')

const MIN = 60_000
const T0 = Date.UTC(2026, 9, 22, 1, 0) // 10:00 JST
const turn = (now: number): Turn => ({ reason: 'answer', durationMs: 5_000, now, local: localStamp(now, -540), tools: 0, steps: 0, tests: 0 })
const boom = () => { throw new TypeError('x is undefined') }

describe('safety: game-code errors', () => {
  test('a throw is counted and returned, never swallowed; the fallback comes back', () => {
    const r = guard(newSafety('A'), 'turn.complete', boom, 'plain')
    expect(r.value).toBe('plain')
    expect(r.error).toBe('turn.complete: TypeError: x is undefined')
    expect(r.safety.errors).toBe(1)
    expect(r.safety.log).toEqual(['turn.complete: TypeError: x is undefined'])
    expect(gameOn(r.safety)).toBe(true)
  })

  test('3 errors → paused for the session, with the reason for the panel', () => {
    let s = newSafety('A')
    for (let i = 0; i < MAX_ERRORS; i++) s = guard(s, i === 2 ? 'scene' : 'turn.complete', boom, null).safety
    expect(s.paused).toBe(true)
    expect(gameOn(s)).toBe(false)
    expect(s.reason).toBe('scene: TypeError: x is undefined')
    expect(notes(s)[0]).toBe('休止中（scene: TypeError: x is undefined）')
  })

  test('while paused, game code does not run at all', () => {
    let s = newSafety('A')
    for (let i = 0; i < MAX_ERRORS; i++) s = guard(s, 'w', boom, null).safety
    let ran = false
    const r = guard(s, 'w', () => { ran = true; return 1 }, 0)
    expect(ran).toBe(false)
    expect(r).toEqual({ value: 0, safety: s, ran: false, error: null })
  })

  test('two errors do not pause; successes in between do not reset the count', () => {
    let s = newSafety('A')
    s = guard(s, 'w', boom, null).safety
    s = guard(s, 'w', () => 1, 0).safety
    s = guard(s, 'w', boom, null).safety
    expect(s.paused).toBe(false)
    expect(notes(s)).toEqual([])
    s = guard(s, 'w', boom, null).safety
    expect(s.paused).toBe(true)
  })

  test('a new session starts unpaused', () => {
    let s = newSafety('A')
    for (let i = 0; i < MAX_ERRORS; i++) s = guard(s, 'w', boom, null).safety
    expect(forSession(s, 'A')).toBe(s) // same session: still paused
    const b = forSession(s, 'B')
    expect(b.paused).toBe(false)
    expect(b.errors).toBe(0)
    expect(b.reason).toBe(null)
    expect(guard(b, 'w', () => 7, 0).value).toBe(7)
  })

  test('async game code is guarded the same way', async () => {
    let s = newSafety('A')
    for (let i = 0; i < MAX_ERRORS; i++) s = (await guardAsync(s, 'load', async () => { throw new Error('bad') }, null)).safety
    expect(s.paused).toBe(true)
    expect(s.reason).toBe('load: Error: bad')
  })
})

/** A store whose writes fail while `down` is set: throwing (quota) or denying (permission). */
function flaky(mode: 'throw' | 'deny') {
  const db = new Map<string, unknown>()
  const st = { down: true }
  const set = async (k: string, v: unknown) => {
    if (st.down) { if (mode === 'throw') throw new Error('QuotaExceeded: store is full'); return { deny: 'not allowed' } }
    db.set(k, structuredClone(v))
    return undefined
  }
  const store: ShardStore = { get: async (k) => structuredClone(db.get(k)), set, del: async (k) => { db.delete(k) }, keys: async () => [...db.keys()] }
  return { db, st, set, store }
}

describe('safety: a failed write is kept and retried', () => {
  test('a throwing write stays queued, warns, and is stored at the next flush', async () => {
    const { db, st, set } = flaky('throw')
    let s = queue(newSafety('A'), 'k', { n: 1 })
    let f = await flush(s, set)
    s = f.safety
    expect(f.failed).toEqual([{ key: 'k', reason: 'Error: QuotaExceeded: store is full' }])
    expect(s.pending).toEqual({ k: { n: 1 } })
    expect(notes(s)).toEqual(['保存できませんでした。記録は手元にあり、次のターンの終わりにもう一度保存します。'])
    expect(s.errors).toBe(0) // a store failure is not a game error
    st.down = false
    f = await flush(s, set)
    expect(f.written).toEqual(['k'])
    expect(f.safety.pending).toEqual({})
    expect(f.safety.writeFail).toBe(null)
    expect(notes(f.safety)).toEqual([])
    expect(db.get('k')).toEqual({ n: 1 })
  })

  test('a denied write ({ deny }) is a failure too', async () => {
    const { set } = flaky('deny')
    const f = await flush(queue(newSafety('A'), 'k', 1), set)
    expect(f.failed).toEqual([{ key: 'k', reason: 'denied: not allowed' }])
    expect(f.safety.pending).toEqual({ k: 1 })
  })

  test('a paused game still saves what it already has', async () => {
    const { db, st, set } = flaky('throw')
    st.down = false
    let s = queue(newSafety('A'), 'k', 5)
    for (let i = 0; i < MAX_ERRORS; i++) s = guard(s, 'w', boom, null).safety
    await flush(s, set)
    expect(db.get('k')).toBe(5)
  })

  test('with shards: a turn whose write failed is not lost when the next turn is saved', async () => {
    const { db, st, store } = flaky('throw')
    const rules = gameRules()
    let s = newSafety('A')
    let mine: Shard<Turn> | null = null
    const endTurn = async (t: Turn, id: string) => {
      const r = record(view(await readStore(store), rules), 'A', mine, t, id, t.now, rules)
      mine = r.shard
      s = queue(s, shardKey('A'), r.shard)
      s = (await flush(s, store.set)).safety
    }
    db.set(BASE_KEY, newGame())
    await endTurn(turn(T0), 't1') // the store is full
    expect(db.has(shardKey('A'))).toBe(false)
    expect(s.writeFail).not.toBe(null)
    st.down = false
    await endTurn(turn(T0 + MIN), 't2')
    expect(s.pending).toEqual({})
    const state = shown(view(await readStore(store), rules), rules).state
    expect(state.n.turns).toBe(2)
    expect((db.get(shardKey('A')) as Shard<Turn>).entries.map((e) => e.id)).toEqual(['t1', 't2'])
  })

  test('a session changing keeps the queued writes', () => {
    const s: Safety = queue(newSafety('A'), 'k', 1)
    expect(forSession(s, 'B').pending).toEqual({ k: 1 })
  })
})

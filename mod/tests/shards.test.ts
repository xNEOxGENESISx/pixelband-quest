import { describe, expect, test, tier } from 'claude-code/testing'
import { applyTurn, localStamp, newGame, type GameState, type Turn } from '../hooks/game'
import {
  BASE_KEY, compact, DAY_MS, FOLD_AFTER_MS, gameRules, KEEP_BAD, LOCK_KEY, LOCK_TTL_MS, readStore, readTurn, record, shardKey, shown, view,
  writeBase, type Shard, type ShardStore,
} from '../hooks/shards'

tier('user')

const MIN = 60_000
const T0 = Date.UTC(2026, 9, 22, 1, 0) // 10:00 JST
const rules = gameRules()

// A plain short main turn ending at `now`: +10 (×2 while rested).
const turn = (now: number, o: Partial<Turn> = {}): Turn => ({
  reason: 'answer', durationMs: 5_000, now, local: localStamp(now, -540), tools: 0, steps: 0, tests: 0, ...o,
})

// Past the day's first 3 turns and no break: no rested bonus.
const warm = (o: Partial<GameState> = {}): GameState => ({
  ...newGame(), day: '2026-10-22', dayTurns: 3, dayExp: 100, lastTurnAt: T0 - 10 * MIN, ...o,
})

/** A shared store, as `$.store` is across sessions (PLAN task 17): every write is read back at once. */
function memStore(init: Record<string, unknown> = {}) {
  const db = new Map<string, unknown>(Object.entries(init).map(([k, v]) => [k, structuredClone(v)]))
  const fail = { set: new Set<string>(), del: new Set<string>() } // keys whose next write / delete throws once
  const store: ShardStore = {
    get: async (k) => structuredClone(db.get(k)),
    set: async (k, v) => { if (fail.set.delete(k)) throw new Error('crash'); db.set(k, structuredClone(v)) },
    del: async (k) => { if (fail.del.delete(k)) throw new Error('crash'); db.delete(k) },
    keys: async () => [...db.keys()],
  }
  return { db, store, fail }
}

/** One session: read everything, record a turn, write its own shard. Returns what it would show. */
async function play(store: ShardStore, sid: string, t: Turn, id: string, mine: Shard<Turn> | null = null) {
  const v = view(await readStore(store), rules)
  const r = record(v, sid, mine, t, id, t.now, rules)
  if (!r.dup) await store.set(shardKey(sid), r.shard)
  return r
}

const thrown = async (p: Promise<unknown>) => { try { await p; return null } catch (err) { return (err as Error).message } }

const showNow = async (store: ShardStore) => shown(view(await readStore(store), rules), rules)

describe('shards: each session writes only its own key', () => {
  test('two sessions finishing turns at the same moment lose nothing', async () => {
    const { db, store } = memStore({ [BASE_KEY]: warm() })
    // Both read before either writes.
    const va = view(await readStore(store), rules)
    const vb = view(await readStore(store), rules)
    const a = record(va, 'A', null, turn(T0, { tools: 2 }), 'a1', T0, rules)
    const b = record(vb, 'B', null, turn(T0, { tools: 4 }), 'b1', T0, rules)
    await store.set(shardKey('B'), b.shard) // in either order
    await store.set(shardKey('A'), a.shard)
    expect(db.get(BASE_KEY)).toEqual(warm()) // nobody wrote the base
    const s = (await showNow(store)).state
    expect(s.n.turns).toBe(2)
    expect(s.exp).toBe(12 + 14)
    // The same as one session playing both turns in a row.
    const seq = applyTurn(applyTurn(warm(), turn(T0, { tools: 2 })).state, turn(T0, { tools: 4 })).state
    expect(s.exp).toBe(seq.exp)
    expect(s.dayExp).toBe(seq.dayExp)
  })

  test('many sessions, interleaved: the shown record is every turn once', async () => {
    const { store } = memStore()
    let expected = newGame()
    for (let i = 0; i < 12; i++) {
      const t = turn(T0 + i * MIN, { tools: i % 5 })
      await play(store, `s${i % 3}`, t, `t${i}`)
      expected = applyTurn(expected, t).state
    }
    const s = (await showNow(store)).state
    expect(s.n.turns).toBe(12)
    expect(s.exp).toBe(expected.exp)
  })

  test("a session's own events come from its own turn on the shared record", async () => {
    const { store } = memStore({ [BASE_KEY]: warm({ exp: 30 }) }) // Lv 3 at 38 total EXP
    const r = await play(store, 'A', turn(T0), 'a1')
    expect(r.events).toEqual([{ k: 'levelUp', from: 2, to: 3 }])
    const r2 = await play(store, 'B', turn(T0 + MIN), 'b1')
    expect(r2.events).toEqual([])
  })
})

describe('shards: the daily target counts all sessions', () => {
  test('the ×0.25 applies across sessions', async () => {
    const { store } = memStore({ [BASE_KEY]: warm({ dayExp: 590 }) })
    await play(store, 'A', turn(T0), 'a1') // 590 → 600: all of it counts
    await play(store, 'B', turn(T0 + MIN), 'b1') // past 600: a quarter
    const s = (await showNow(store)).state
    expect(s.dayExp).toBe(610)
    expect(s.exp).toBe(10 + 2.5)
  })

  test('even when both read the record before either wrote', async () => {
    const { store } = memStore({ [BASE_KEY]: warm({ dayExp: 590 }) })
    const va = view(await readStore(store), rules)
    const vb = view(await readStore(store), rules)
    await store.set(shardKey('A'), record(va, 'A', null, turn(T0), 'a1', T0, rules).shard)
    await store.set(shardKey('B'), record(vb, 'B', null, turn(T0 + MIN), 'b1', T0 + MIN, rules).shard)
    expect((await showNow(store)).state.exp).toBe(12.5)
  })

  test('five sessions do not earn five days', async () => {
    const { store } = memStore()
    for (let i = 0; i < 100; i++) await play(store, `s${i % 5}`, turn(T0 + i * MIN, { durationMs: 120_000, tools: 6, steps: 3, tests: 1 }), `t${i}`)
    let one = newGame()
    for (let i = 0; i < 100; i++) one = applyTurn(one, turn(T0 + i * MIN, { durationMs: 120_000, tools: 6, steps: 3, tests: 1 })).state
    expect((await showNow(store)).state.exp).toBe(one.exp)
  })
})

describe('shards: a turn id counts once', () => {
  test('a write retried with the same turn id is a repeat', async () => {
    const { store } = memStore({ [BASE_KEY]: warm() })
    const first = await play(store, 'A', turn(T0), 'a1')
    const again = await play(store, 'A', turn(T0), 'a1', first.shard)
    expect(again.dup).toBe(true)
    expect(again.events).toEqual([])
    expect(again.shard.entries.length).toBe(1)
    expect((await showNow(store)).state.n.turns).toBe(1)
  })

  test('the same id in two shards (a resumed session under a new id) counts once', async () => {
    const { store } = memStore({ [BASE_KEY]: warm() })
    const a = record(view(await readStore(store), rules), 'A', null, turn(T0), 'x1', T0, rules)
    const b = record(view(await readStore(store), rules), 'B', null, turn(T0), 'x1', T0, rules)
    await store.set(shardKey('A'), a.shard)
    await store.set(shardKey('B'), b.shard)
    const s = (await showNow(store)).state
    expect(s.n.turns).toBe(1)
    expect(s.exp).toBe(warm().exp + 10)
  })

  test('an id already folded into the base counts once', async () => {
    const { store } = memStore({ [BASE_KEY]: warm() })
    const old = T0 - 3 * DAY_MS
    await play(store, 'A', turn(old), 'a1')
    const done = await compact(store, 'C', T0, rules)
    expect(done.done).toBe(true)
    const before = (await showNow(store)).state
    const again = await play(store, 'A', turn(old), 'a1')
    expect(again.dup).toBe(true)
    expect((await showNow(store)).state).toEqual(before)
  })

  test('memory and store are united by seq, nothing twice', async () => {
    const { store } = memStore()
    const r1 = await play(store, 'A', turn(T0), 't1')
    const r2 = await play(store, 'A', turn(T0 + MIN), 't2', r1.shard)
    expect(r2.shard.entries.map((e) => e.seq)).toEqual([1, 2])
    expect((await showNow(store)).state.n.turns).toBe(2)
  })
})

describe('shards: a failed write keeps the turn', () => {
  test('the shard held in memory is written whole at the next turn', async () => {
    const { store, fail } = memStore({ [BASE_KEY]: warm() })
    fail.set.add(shardKey('A'))
    const r1 = record(view(await readStore(store), rules), 'A', null, turn(T0), 't1', T0, rules)
    expect(await thrown(store.set(shardKey('A'), r1.shard))).toBe('crash')
    expect((await showNow(store)).state.n.turns).toBe(0) // not stored yet
    const r2 = await play(store, 'A', turn(T0 + MIN), 't2', r1.shard)
    expect(r2.shard.entries.map((e) => e.id)).toEqual(['t1', 't2'])
    expect((await showNow(store)).state.n.turns).toBe(2)
  })
})

describe('shards: compaction', () => {
  const idle = async () => {
    const { db, store, fail } = memStore({ [BASE_KEY]: warm() })
    const old = T0 - 3 * DAY_MS
    for (let i = 0; i < 5; i++) await play(store, 'A', turn(old + i * MIN), `a${i}`)
    await play(store, 'B', turn(T0 - MIN), 'b0') // recent: stays live
    return { db, store, fail }
  }

  test('folds old entries into the base, deletes the idle shard, shows the same record', async () => {
    const { db, store } = await idle()
    const before = (await showNow(store)).state
    const r = await compact(store, 'C', T0, rules)
    expect(r).toEqual({ done: true, folded: 5, deleted: [shardKey('A')], problems: [] })
    expect(db.has(shardKey('A'))).toBe(false)
    expect(db.has(shardKey('B'))).toBe(true)
    expect(db.has(LOCK_KEY)).toBe(false)
    expect((db.get(BASE_KEY) as any).sh.folded).toEqual({ A: 5 })
    const after = (await showNow(store)).state
    expect(after).toEqual(before)
    expect(after.n.turns).toBe(6)
  })

  test('nothing old: no write, the lock is released', async () => {
    const { db, store } = memStore({ [BASE_KEY]: warm() })
    await play(store, 'A', turn(T0), 'a0')
    expect(await compact(store, 'C', T0, rules)).toEqual({ done: false, why: 'nothing to fold', problems: [] })
    expect(db.has(LOCK_KEY)).toBe(false)
    expect(db.get(BASE_KEY)).toEqual(warm())
  })

  test('a held lock blocks a second fold', async () => {
    const { store } = await idle()
    await store.set(LOCK_KEY, { sid: 'X', at: T0 - 1000 })
    expect((await compact(store, 'C', T0, rules)).done).toBe(false)
  })

  test('a crashed compaction (lock held, never released) recovers after expiry', async () => {
    const { db, store, fail } = await idle()
    const before = (await showNow(store)).state
    fail.set.add(BASE_KEY) // the process stops while writing the base
    expect(await thrown(compact(store, 'C', T0, rules))).toBe('crash')
    expect((db.get(LOCK_KEY) as any).sid).toBe('C')
    expect((await showNow(store)).state).toEqual(before) // nothing lost meanwhile
    expect(await compact(store, 'D', T0 + 10_000, rules)).toEqual({ done: false, why: 'locked', problems: [] })
    const r = await compact(store, 'D', T0 + LOCK_TTL_MS, rules)
    expect(r.done).toBe(true)
    const after = (await showNow(store)).state
    expect(after.n.turns).toBe(before.n.turns)
    expect(after.exp).toBe(before.exp)
    expect(db.has(LOCK_KEY)).toBe(false)
  })

  test('a crash after the base is written counts nothing twice', async () => {
    const { db, store, fail } = await idle()
    const before = (await showNow(store)).state
    fail.del.add(shardKey('A')) // base written, then the process stops before deleting
    expect(await thrown(compact(store, 'C', T0, rules))).toBe('crash')
    expect(db.has(shardKey('A'))).toBe(true)
    const mid = (await showNow(store)).state
    expect(mid.n.turns).toBe(before.n.turns) // A's entries are at or below the fold: not counted again
    expect(mid.exp).toBe(before.exp)
    const r = await compact(store, 'D', T0 + LOCK_TTL_MS, rules)
    expect(r.done).toBe(true)
    expect(db.has(shardKey('A'))).toBe(false)
    expect((await showNow(store)).state.exp).toBe(before.exp)
  })

  test('a session folded while away carries on after its fold', async () => {
    const { store } = await idle()
    await compact(store, 'C', T0, rules)
    const r = await play(store, 'A', turn(T0 + MIN), 'a9') // A comes back with an empty memory
    expect(r.shard.entries.map((e) => e.seq)).toEqual([6])
    expect((await showNow(store)).state.n.turns).toBe(7)
  })

  test('a busy session folded under it keeps only its newer entries', async () => {
    const { store } = memStore()
    const old = T0 - 3 * DAY_MS
    let mine: Shard<Turn> | null = null
    for (let i = 0; i < 3; i++) mine = (await play(store, 'A', turn(old + i * MIN), `o${i}`, mine)).shard
    mine = (await play(store, 'A', turn(T0 - MIN), 'n0', mine)).shard
    await compact(store, 'B', T0, rules) // A's key stays: A wrote it a minute ago
    const r = await play(store, 'A', turn(T0 + MIN), 'n1', mine)
    expect(r.shard.entries.map((e) => e.id)).toEqual(['n0', 'n1'])
    expect((await showNow(store)).state.n.turns).toBe(5)
  })
})

describe('shards: unreadable data is skipped and reported, never lost', () => {
  test('an unreadable shard is skipped, reported and kept through compaction', async () => {
    const { db, store } = memStore({ [BASE_KEY]: warm(), [shardKey('Z')]: 'garbage' })
    await play(store, 'A', turn(T0 - 3 * DAY_MS), 'a0')
    const s = await showNow(store)
    expect(s.state.n.turns).toBe(1)
    expect(s.problems).toEqual([{ key: shardKey('Z'), reason: 'unreadable shard (skipped, kept)' }])
    await compact(store, 'C', T0, rules)
    expect(db.get(shardKey('Z'))).toBe('garbage')
  })

  test('an unreadable entry is kept in the shard and reported; the rest counts', async () => {
    const { db, store } = memStore({
      [shardKey('A')]: { v: 1, sid: 'A', at: T0, entries: [{ seq: 1, id: 'a1', at: T0, op: turn(T0) }, { seq: 2, id: 'a2', at: T0, op: { reason: 'nope' } }] },
    })
    const s = await showNow(store)
    expect(s.state.n.turns).toBe(1)
    expect(s.problems).toEqual([{ key: shardKey('A'), reason: '1 unreadable entry (skipped, kept)' }])
    await play(store, 'A', turn(T0 + MIN), 'a3') // A writes its shard again
    expect((db.get(shardKey('A')) as any).bad).toEqual([{ seq: 2, id: 'a2', at: T0, op: { reason: 'nope' } }])
    expect((db.get(shardKey('A')) as any).entries.map((e: any) => e.seq)).toEqual([1, 3])
  })

  test('our own key, unreadable, moves into bad instead of being written over', async () => {
    const { db, store } = memStore({ [shardKey('A')]: [1, 2, 3] })
    await play(store, 'A', turn(T0), 'a1')
    expect((db.get(shardKey('A')) as any).bad).toEqual([[1, 2, 3]])
  })

  test('W3-c: a stored turn is checked as the game reads it, and only its known fields come back', () => {
    const t = turn(T0)
    expect(readTurn({ ...t, local: 'not a time' })).toBe(null)          // gameDay would throw on it: unreadable, not an error
    expect(readTurn({ ...t, id: 7 })).toBe(null)
    expect(readTurn({ ...t, id: 'x1', extra: { huge: 'x'.repeat(100) }, __proto__: { polluted: true } })).toEqual({ ...t, id: 'x1' })
    expect(readTurn({ ...t, kinds: { edits: 2, reads: 'a' } })).toEqual({ ...t, kinds: { edits: 2, reads: 0, runs: 0 } })
  })

  test('W3-c: a shard keeps only the latest unreadable entries', async () => {
    const junk = Array.from({ length: KEEP_BAD + 10 }, (_, i) => ({ seq: i + 1, id: `j${i}`, at: T0, op: { reason: 'nope' } }))
    const { db, store } = memStore({ [shardKey('A')]: { v: 1, sid: 'A', at: T0, entries: junk } })
    await play(store, 'A', turn(T0 + MIN), 'a1')
    const bad = (db.get(shardKey('A')) as any).bad
    expect(bad.length).toBe(KEEP_BAD)
    expect(bad[bad.length - 1].id).toBe(`j${KEEP_BAD + 9}`)
    expect((db.get(shardKey('A')) as any).entries.map((e: any) => e.id)).toEqual(['a1'])
  })

  test('an entry the game cannot apply is skipped, reported, and never folded', async () => {
    const { db, store } = memStore()
    const old = T0 - 3 * DAY_MS
    await play(store, 'A', turn(old), 'a0')
    await play(store, 'A', turn(old + MIN, { local: '2026-13-45T99:99' }), 'a1')
    await play(store, 'A', turn(old + 2 * MIN), 'a2')
    const s = await showNow(store)
    expect(s.state.n.turns).toBe(2)
    expect(s.problems.map((p) => p.id)).toEqual(['a1'])
    await compact(store, 'C', T0, rules)
    expect((db.get(BASE_KEY) as any).sh.folded).toEqual({ A: 1 }) // stops before a1
    expect((db.get(shardKey('A')) as any).entries.map((e: any) => e.id)).toEqual(['a0', 'a1', 'a2'])
    expect((await showNow(store)).state.n.turns).toBe(2)
  })

  test('a failed read of the base is reported and the fold does not write over it', async () => {
    const { db, store } = memStore({ [BASE_KEY]: warm() })
    await play(store, 'A', turn(T0 - 3 * DAY_MS), 'a0')
    const get = store.get
    store.get = async (k) => { if (k === BASE_KEY) throw new Error('busy'); return get(k) }
    const snap = await readStore(store)
    expect(snap.baseOk).toBe(false)
    expect(snap.problems).toEqual([{ key: BASE_KEY, reason: 'read failed: busy' }])
    expect((await compact(store, 'C', T0, rules)).done).toBe(false)
    expect(db.get(BASE_KEY)).toEqual(warm())
    expect(db.has(LOCK_KEY)).toBe(false)
  })
})

describe('shards: the base', () => {
  test('an α save (one `game` key, no fold marks) is the base as it is', async () => {
    const { store } = memStore({ [BASE_KEY]: warm({ exp: 500 }) })
    const s = (await showNow(store)).state
    expect(s.exp).toBe(500)
  })

  test('the stored base is the game itself, with the fold marks beside it', () => {
    const raw = writeBase({ state: warm(), folded: { A: 3 }, ids: ['a1'] }) as any
    expect(raw.exp).toBe(0)
    expect(raw.sh).toEqual({ folded: { A: 3 }, ids: ['a1'] })
  })

  test('FOLD_AFTER_MS is two days', () => {
    expect(FOLD_AFTER_MS).toBe(2 * DAY_MS)
  })
})

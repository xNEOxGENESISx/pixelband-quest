/**
 * pixelband クエスト: one record, many sessions (docs/BUILD-STRATEGY.md §1-1, §1-2; PLAN task 17: `$.store` is shared
 * across sessions and read back at once).
 *
 * Pure: no `$`. The store comes in as plain functions (`ShardStore`) or as a snapshot of raw values by key.
 *
 * - Each session writes only its own key `game:s:<sessionId>`: a shard holding what it did since the last fold, as
 *   entries `{ seq, id, at, op }` (an op is a finished turn, or any other change to the game).
 * - The shown state replays every live entry of every shard, in time order, on top of the base `game`. So the daily
 *   target (and its ×0.25), the rested turns and the decks count all sessions together, exactly, even when two sessions
 *   finish a turn at the same moment: neither write touches the other's key.
 * - An entry's id is the turn id: an id already in the base's recent ids or in any shard counts once.
 * - Compaction folds entries older than `FOLD_AFTER_MS` into the base, only while holding `game:lock` (a session id and
 *   a time; a lock older than `LOCK_TTL_MS` is stale and may be taken). The base remembers, per session, the highest seq
 *   folded (`sh.folded`): an entry at or below it is never counted again, so a fold that crashed half way, or a shard
 *   written again after its fold, changes nothing. Fully folded shards of idle sessions are deleted.
 * - An unreadable shard or entry is skipped and reported (`Problem`), kept as it is in the store, and never deleted.
 *
 * Only compaction (and, once, the α save's `migrate`) writes `game`. Everything else that changes the game goes through an op in the session's shard.
 */

import { applyTurn, loadGame, type GameEvent, type GameState, type Turn } from './game'

export const BASE_KEY = 'game'
export const SHARD_PREFIX = 'game:s:'
export const LOCK_KEY = 'game:lock'
export const DAY_MS = 86_400_000
export const FOLD_AFTER_MS = 2 * DAY_MS // entries older than this are folded into the base
export const LOCK_TTL_MS = 60_000 // a lock held longer than this is stale (its holder crashed or quit)
export const KEEP_IDS = 256 // folded entry ids the base remembers for dedupe
export const KEEP_BAD = 16 // unreadable entries a shard keeps (the latest), so a broken writer cannot grow it without end

export interface Entry<Op> { seq: number; id: string; at: number; op: Op }

/** What one session wrote: its live entries, plus anything unreadable it found in its own key (kept, never dropped). */
export interface Shard<Op> { v: 1; sid: string; at: number; entries: Entry<Op>[]; bad?: unknown[] }

export interface Problem { key: string; id?: string; reason: string }

export interface Meta { sid: string; id: string; at: number }

/** How a game is read and moved. `apply` may throw: that entry is skipped and reported, never folded. */
export interface Rules<S, Op, Ev> {
  load: (raw: unknown) => S
  /** The op as stored, checked; null = unreadable. */
  op: (raw: unknown) => Op | null
  apply: (state: S, op: Op, meta: Meta) => { state: S; events: Ev[] }
}

export interface ShardStore {
  get: (key: string) => Promise<unknown>
  set: (key: string, value: unknown) => Promise<unknown>
  del: (key: string) => Promise<unknown>
  keys: () => Promise<readonly string[]>
}

/** Raw store values: `base` is undefined when there is no `game` yet. */
export interface Snapshot {
  base: unknown
  baseOk: boolean // false: the read failed (not merely missing), so the base must not be written from this snapshot
  shards: Record<string, unknown> // by full key
  lock: unknown
  problems: Problem[]
}

export interface Base<S> { state: S; folded: Record<string, number>; ids: string[] }

export interface View<S, Op> {
  base: Base<S>
  shards: Shard<Op>[] // readable shards, live entries only
  stale: Shard<Op>[] // the same shards as read, with entries at or below the fold (for compaction)
  unreadable: Record<string, unknown> // shards that are not shards at all, raw, by key
  problems: Problem[]
}

export const shardKey = (sid: string) => SHARD_PREFIX + sid

// ---- reading -------------------------------------------------------------------------------------------------

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null)
const posInt = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x > 0
const time = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= 0
const why = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 120)

/** Read `game`, every shard and the lock. A failed read is reported; it never stops the others. */
export async function readStore(store: ShardStore): Promise<Snapshot> {
  const problems: Problem[] = []
  const snap: Snapshot = { base: undefined, baseOk: true, shards: {}, lock: undefined, problems }
  try { snap.base = await store.get(BASE_KEY) } catch (err) { snap.baseOk = false; problems.push({ key: BASE_KEY, reason: `read failed: ${why(err)}` }) }
  try { snap.lock = await store.get(LOCK_KEY) } catch (err) { problems.push({ key: LOCK_KEY, reason: `read failed: ${why(err)}` }) }
  let keys: readonly string[] = []
  try { keys = (await store.keys()) ?? [] } catch (err) { problems.push({ key: SHARD_PREFIX + '*', reason: `keys failed: ${why(err)}` }) }
  for (const key of keys) {
    if (!key.startsWith(SHARD_PREFIX)) continue
    try { snap.shards[key] = await store.get(key) } catch (err) { problems.push({ key, reason: `read failed: ${why(err)}` }) }
  }
  return snap
}

export function readBase<S>(raw: unknown, load: (raw: unknown) => S): Base<S> {
  const o = obj(raw) ?? {}
  const { sh, ...rest } = o
  const s = obj(sh) ?? {}
  const folded: Record<string, number> = {}
  for (const [sid, seq] of Object.entries(obj(s.folded) ?? {})) if (posInt(seq)) folded[sid] = seq as number
  const ids = Array.isArray(s.ids) ? s.ids.filter((x): x is string => typeof x === 'string') : []
  return { state: load(raw === undefined ? undefined : rest), folded, ids }
}

/** The stored form of a base: the game itself, with the fold's bookkeeping under `sh` (older code keeps unknown fields). */
export function writeBase<S>(b: Base<S>): unknown {
  const { sh: _old, ...state } = (obj(b.state) ?? {}) as Record<string, unknown>
  return { ...state, sh: { folded: b.folded, ids: b.ids.slice(-KEEP_IDS) } }
}

/** One stored shard: unreadable entries go to `bad` (kept), a shard that is not a shard at all is null. */
export function readShard<Op>(key: string, raw: unknown, op: (raw: unknown) => Op | null, problems: Problem[]): Shard<Op> | null {
  const o = obj(raw)
  const sid = key.slice(SHARD_PREFIX.length)
  if (!o || o.v !== 1 || o.sid !== sid || !Array.isArray(o.entries) || !time(o.at)) {
    problems.push({ key, reason: 'unreadable shard (skipped, kept)' })
    return null
  }
  const entries: Entry<Op>[] = []
  const bad: unknown[] = Array.isArray(o.bad) ? o.bad.slice(-KEEP_BAD) : []
  for (const e of o.entries) {
    const r = obj(e)
    const parsed = r && posInt(r.seq) && typeof r.id === 'string' && r.id && time(r.at) ? op(r.op) : null
    if (r && parsed !== null) entries.push({ seq: r.seq as number, id: r.id as string, at: r.at as number, op: parsed })
    else bad.push(e)
  }
  if (bad.length) problems.push({ key, reason: `${bad.length} unreadable entr${bad.length === 1 ? 'y' : 'ies'} (skipped, kept)` })
  return { v: 1, sid, at: o.at as number, entries, ...(bad.length ? { bad: bad.slice(-KEEP_BAD) } : {}) }
}

export function view<S, Op, Ev>(snap: Snapshot, rules: Rules<S, Op, Ev>): View<S, Op> {
  const problems = [...snap.problems]
  const base = readBase(snap.base, rules.load)
  const shards: Shard<Op>[] = []
  const stale: Shard<Op>[] = []
  const unreadable: Record<string, unknown> = {}
  for (const key of Object.keys(snap.shards).sort()) {
    const sh = readShard(key, snap.shards[key], rules.op, problems)
    if (!sh) { unreadable[key] = snap.shards[key]; continue }
    stale.push(sh)
    const done = base.folded[sh.sid] ?? 0
    shards.push({ ...sh, entries: sh.entries.filter((e) => e.seq > done) })
  }
  return { base, shards, stale, unreadable, problems }
}

// ---- the shown state -----------------------------------------------------------------------------------------

type Live<Op> = Entry<Op> & { sid: string }

const order = <Op>(a: Live<Op>, b: Live<Op>) => a.at - b.at || (a.sid < b.sid ? -1 : a.sid > b.sid ? 1 : 0) || a.seq - b.seq

const live = <Op>(shards: readonly Shard<Op>[]) => shards.flatMap((sh) => sh.entries.map((e) => ({ ...e, sid: sh.sid }))).sort(order)

/**
 * Replay entries on a state in time order. An id seen before (in `seen`, or earlier in the list) counts once; an entry
 * whose `apply` throws is skipped and reported. `watch` collects the events of the entries it names.
 */
function replay<S, Op, Ev>(
  state: S, entries: readonly Live<Op>[], seen: Set<string>, rules: Rules<S, Op, Ev>, problems: Problem[],
  watch?: { sid: string; seq: number }, onApplied?: (e: Live<Op>) => void,
): { state: S; events: Ev[]; failed: Live<Op>[] } {
  let s = state
  const events: Ev[] = []
  const failed: Live<Op>[] = []
  for (const e of entries) {
    if (seen.has(e.id)) continue
    try {
      const r = rules.apply(s, e.op, { sid: e.sid, id: e.id, at: e.at })
      s = r.state
      seen.add(e.id)
      if (watch && e.sid === watch.sid && e.seq === watch.seq) events.push(...r.events)
      onApplied?.(e)
    } catch (err) {
      failed.push(e)
      problems.push({ key: shardKey(e.sid), id: e.id, reason: `apply failed (skipped, kept): ${why(err)}` })
    }
  }
  return { state: s, events, failed }
}

/**
 * The view with this session's stored shard united with the one it holds in memory (by seq), so entries a failed
 * write never stored still show. Entries the base has folded are dropped.
 */
export function withMine<S, Op>(v: View<S, Op>, sid: string, mine: Shard<Op> | null): View<S, Op> {
  if (!mine || mine.sid !== sid) return v
  const done = v.base.folded[sid] ?? 0
  const stored = v.shards.find((sh) => sh.sid === sid)
  const bySeq = new Map<number, Entry<Op>>()
  for (const e of [...(stored?.entries ?? []), ...mine.entries]) if (e.seq > done) bySeq.set(e.seq, e)
  const own: Shard<Op> = { ...(stored ?? mine), entries: [...bySeq.values()].sort((a, b) => a.seq - b.seq) }
  return { ...v, shards: [...v.shards.filter((sh) => sh.sid !== sid), own] }
}

/** What the 冒険の書 and the band show: the base plus every live entry of every shard. */
export function shown<S, Op, Ev>(v: View<S, Op>, rules: Rules<S, Op, Ev>): { state: S; problems: Problem[] } {
  const problems = [...v.problems]
  const r = replay(v.base.state, live(v.shards), new Set(v.base.ids), rules, problems)
  return { state: r.state, problems }
}

// ---- a turn --------------------------------------------------------------------------------------------------

export interface Recorded<S, Op, Ev> {
  shard: Shard<Op> // write this under `shardKey(sid)` (and keep it in memory until the write succeeds)
  state: S // the shown state with this entry
  events: Ev[] // what this entry did (empty for a repeat)
  dup: boolean // the id was already counted: nothing new to write
  problems: Problem[]
}

/**
 * Record one op for session `sid`. `mine` is the shard this session holds in memory (null after a restart): it may
 * hold entries a failed write never stored, so the stored shard and it are united by seq. Entries the base has folded
 * are dropped.
 */
export function record<S, Op, Ev>(
  v: View<S, Op>, sid: string, mine: Shard<Op> | null, op: Op, id: string, at: number, rules: Rules<S, Op, Ev>,
): Recorded<S, Op, Ev> {
  const done = v.base.folded[sid] ?? 0
  const stored = v.shards.find((sh) => sh.sid === sid)
  const bySeq = new Map<number, Entry<Op>>()
  for (const e of [...(stored?.entries ?? []), ...(mine?.sid === sid ? mine.entries : [])]) if (e.seq > done) bySeq.set(e.seq, e)
  const own = [...bySeq.values()].sort((a, b) => a.seq - b.seq)
  // Our own key, if unreadable, is about to be written over: its raw value moves into `bad` (still reported, kept).
  const ownRaw = v.unreadable[shardKey(sid)]
  const bad = [...(v.stale.find((sh) => sh.sid === sid)?.bad ?? []), ...(ownRaw !== undefined ? [ownRaw] : [])].slice(-KEEP_BAD)
  const others = v.shards.filter((sh) => sh.sid !== sid)
  const merged = (entries: Entry<Op>[]): Shard<Op> => ({ v: 1, sid, at, entries, ...(bad.length ? { bad } : {}) })

  const seen = new Set(v.base.ids)
  const already = seen.has(id) || own.some((e) => e.id === id) || others.some((sh) => sh.entries.some((e) => e.id === id))
  if (already) {
    const problems = [...v.problems]
    const r = replay(v.base.state, live([...others, merged(own)]), seen, rules, problems)
    return { shard: merged(own), state: r.state, events: [], dup: true, problems }
  }

  // Past every seq this session ever used: folded, live, in memory, or held unreadable in `bad`.
  const badSeqs = bad.map((b) => obj(b)?.seq).filter((x): x is number => posInt(x))
  const seq = Math.max(done, ...own.map((e) => e.seq), ...badSeqs) + 1
  const shard = merged([...own, { seq, id, at, op }])
  const problems = [...v.problems]
  const r = replay(v.base.state, live([...others, shard]), seen, rules, problems, { sid, seq })
  return { shard, state: r.state, events: r.events, dup: false, problems }
}

// ---- compaction ----------------------------------------------------------------------------------------------

export interface Lock { sid: string; at: number }

export function readLock(raw: unknown): Lock | null {
  const o = obj(raw)
  return o && typeof o.sid === 'string' && time(o.at) ? { sid: o.sid, at: o.at as number } : null
}

/** Free, stale (held too long, or unreadable), or held by this session. */
export function lockFree(raw: unknown, sid: string, now: number): boolean {
  if (raw === undefined || raw === null) return true
  const l = readLock(raw)
  return !l || l.sid === sid || now - l.at >= LOCK_TTL_MS
}

export function needsFold<S, Op>(v: View<S, Op>, now: number): boolean {
  const cutoff = now - FOLD_AFTER_MS
  return v.shards.some((sh) => sh.entries.some((e) => e.at < cutoff)) || deletable(v.stale, v.base, now).length > 0
}

/** Shards of idle sessions that the base has fully folded and that hold nothing unreadable. */
function deletable<S, Op>(stale: readonly Shard<Op>[], base: Base<S>, now: number): string[] {
  return stale
    .filter((sh) => now - sh.at >= FOLD_AFTER_MS && !sh.bad?.length && sh.entries.every((e) => e.seq <= (base.folded[sh.sid] ?? 0)))
    .map((sh) => shardKey(sh.sid))
}

/**
 * The fold, pure: each session's entries older than the cutoff, as a prefix in seq order (it stops before an entry
 * that fails to apply, which stays live and reported), replayed in time order onto the base.
 */
export function fold<S, Op, Ev>(v: View<S, Op>, now: number, rules: Rules<S, Op, Ev>): { base: Base<S>; folded: number; problems: Problem[] } {
  const cutoff = now - FOLD_AFTER_MS
  const problems = [...v.problems]
  const take: Live<Op>[] = []
  for (const sh of v.shards) {
    let last = -Infinity
    for (const e of [...sh.entries].sort((a, b) => a.seq - b.seq)) {
      if (e.at >= cutoff || e.at < last) break // a clock that went back ends the prefix: time order = seq order
      take.push({ ...e, sid: sh.sid })
      last = e.at
    }
  }
  take.sort(order)
  const seen = new Set(v.base.ids)
  const blocked = new Map<string, number>() // sid → first seq that failed
  const folded = { ...v.base.folded }
  const ids = [...v.base.ids]
  let n = 0
  let s = v.base.state
  for (const e of take) {
    const stop = blocked.get(e.sid)
    if (stop !== undefined && e.seq > stop) continue
    const r = replay(s, [e], seen, rules, problems, undefined, () => { n++; ids.push(e.id) })
    if (r.failed.length) { blocked.set(e.sid, e.seq); continue }
    s = r.state
    folded[e.sid] = Math.max(folded[e.sid] ?? 0, e.seq) // a repeated id is folded too: it never counts again
  }
  return { base: { state: s, folded, ids: ids.slice(-KEEP_IDS) }, folded: n, problems }
}

export type FoldResult =
  | { done: true; folded: number; deleted: string[]; problems: Problem[] }
  | { done: false; why: 'locked' | 'lost the lock' | 'nothing to fold' | 'base unreadable'; problems: Problem[] }

/**
 * Compaction under the lock. Steps: take the lock (free or stale), read it back, read everything, fold, check the
 * lock is still ours, write the base, read the base back, delete the idle shards it now covers, release the lock.
 * Any step may fail or the process may stop: the lock then expires and the next fold starts over, counting nothing twice.
 */
export async function compact<S, Op, Ev>(store: ShardStore, sid: string, now: number, rules: Rules<S, Op, Ev>): Promise<FoldResult> {
  const mine: Lock = { sid, at: now }
  const ours = async () => { const l = readLock(await store.get(LOCK_KEY)); return !!l && l.sid === sid && l.at === now }
  if (!lockFree(await store.get(LOCK_KEY), sid, now)) return { done: false, why: 'locked', problems: [] }
  await store.set(LOCK_KEY, mine)
  if (!(await ours())) return { done: false, why: 'lost the lock', problems: [] }
  const release = async () => { if (await ours()) await store.del(LOCK_KEY) }

  const snap = await readStore(store)
  const v = view(snap, rules)
  if (!snap.baseOk) { await release(); return { done: false, why: 'base unreadable', problems: v.problems } }
  if (!needsFold(v, now)) { await release(); return { done: false, why: 'nothing to fold', problems: v.problems } }
  const f = fold(v, now, rules)
  if (!(await ours())) return { done: false, why: 'lost the lock', problems: f.problems }
  await store.set(BASE_KEY, writeBase(f.base))
  // Delete only what the base as stored now covers (another fold may have written after us).
  const after = readBase(await store.get(BASE_KEY), rules.load)
  const deleted: string[] = []
  for (const key of deletable(v.stale, after, now)) {
    // Read again just before: a session that woke up and wrote since the snapshot keeps its key.
    const again = readShard(key, await store.get(key), rules.op, [])
    if (!again || again.at !== v.stale.find((sh) => shardKey(sh.sid) === key)?.at) continue
    await store.del(key)
    deleted.push(key)
  }
  await release()
  return { done: true, folded: f.folded, deleted, problems: f.problems }
}

/**
 * α kept the whole game under `game`, written by every session. Once, under the lock, that save becomes the base: it
 * gets the fold's bookkeeping (`sh`), and every other field stays as it was. A base that has `sh` is left alone, so
 * this runs once however many sessions start. May throw (store failure): the caller logs it and tries next start.
 */
export async function migrate(store: ShardStore, sid: string, now: number): Promise<'migrated' | 'already' | 'none' | 'locked'> {
  const raw = await store.get(BASE_KEY)
  if (raw === undefined) return 'none'
  if (obj(raw)?.sh !== undefined) return 'already'
  if (!lockFree(await store.get(LOCK_KEY), sid, now)) return 'locked'
  await store.set(LOCK_KEY, { sid, at: now })
  const ours = async () => { const l = readLock(await store.get(LOCK_KEY)); return !!l && l.sid === sid && l.at === now }
  if (!(await ours())) return 'locked'
  const again = obj(await store.get(BASE_KEY)) // read again under the lock: another session may have just done it
  const done = !again || again.sh !== undefined
  if (!done) await store.set(BASE_KEY, { ...again, sh: { folded: {}, ids: [] } })
  if (await ours()) await store.del(LOCK_KEY)
  return done ? 'already' : 'migrated'
}

// ---- the game's rules ----------------------------------------------------------------------------------------

const REASONS = ['answer', 'aborted', 'error', 'refusal']
const count = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= 0

/** A stored turn op, checked field by field (journey's and achievements' inputs come with β's wiring). */
export function readTurn(raw: unknown): Turn | null {
  const o = obj(raw)
  // `local` is checked as game.ts `gameDay` reads it: a stamp it would throw on is unreadable here, not a replay error.
  if (!o || !REASONS.includes(o.reason as string) || !count(o.durationMs) || !time(o.now) || typeof o.local !== 'string' || !LOCAL.test(o.local)) return null
  if (!count(o.tools) || !count(o.steps) || !count(o.tests)) return null
  if (o.agentId !== undefined && typeof o.agentId !== 'string') return null
  if (o.id !== undefined && typeof o.id !== 'string') return null
  const k = obj(o.kinds)
  // Only the known fields: whatever else a stored value carries never reaches the game.
  return {
    ...(o.agentId !== undefined ? { agentId: o.agentId as string } : {}),
    ...(o.id !== undefined ? { id: o.id as string } : {}),
    reason: o.reason as Turn['reason'], durationMs: o.durationMs as number, now: o.now as number, local: o.local,
    tools: o.tools as number, steps: o.steps as number, tests: o.tests as number,
    ...(k ? { kinds: { edits: Number(k.edits) || 0, reads: Number(k.reads) || 0, runs: Number(k.runs) || 0 } } : {}),
  }
}

const LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/

/**
 * Turns replayed through `play` (default: game.ts `applyTurn`; β passes hero.ts `playTurn(s, t, meta.at, meta.sid)` so
 * the journey moves too).
 */
export function gameRules<Ev = GameEvent>(
  play: (s: GameState, t: Turn, meta: Meta) => { state: GameState; events: Ev[] } = (s, t) => applyTurn(s, t) as { state: GameState; events: Ev[] },
): Rules<GameState, Turn, Ev> {
  return { load: loadGame, op: readTurn, apply: play }
}

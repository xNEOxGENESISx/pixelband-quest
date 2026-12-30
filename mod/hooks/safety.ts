/**
 * pixelband クエスト: safe mode and saves that never lose a turn (docs/BUILD-STRATEGY.md §1-6, §1-7).
 *
 * Pure: no `$`. The state lives in the session's memory, not the store, so a new session starts unpaused.
 *
 * - Every game call goes through `guard`: a throw is counted and logged (never swallowed), and the caller gets its
 *   fallback. After `MAX_ERRORS` in one session the game pauses for that session: the band falls back to the plain
 *   quest scene and the 冒険の書 shows 「休止中（理由）」 (`notes`).
 * - Writes go through `queue` + `flush`: a write that throws or is denied (quota, permission) stays queued in memory,
 *   the 冒険の書 shows a warning, and the next `flush` (the next turn end) tries again. The latest value for a key wins.
 *   Store failures are not game-code errors: they never pause the game.
 */

export const MAX_ERRORS = 3
const KEEP_LOG = 10

export interface Safety {
  sid: string
  errors: number // game-code errors this session
  paused: boolean
  reason: string | null // why the game paused: the error that made it the third
  log: string[] // the latest errors, 'where: message', for `$.ui.log`
  pending: Record<string, unknown> // writes not stored yet: key → value
  writeFail: string | null // why the last write failed (null once everything is stored)
  /** Why the record could not be read whole (the base, the shard list or this session's own shard): changes are held
   *  in memory and recorded once a read succeeds, so a partial read never writes over what it could not see. */
  readFail: string | null
}

export function newSafety(sid: string): Safety {
  return { sid, errors: 0, paused: false, reason: null, log: [], pending: {}, writeFail: null, readFail: null }
}

/** A new session starts unpaused with no errors; writes still queued are kept (they are progress, not errors). */
export function forSession(s: Safety, sid: string): Safety {
  return s.sid === sid ? s : { ...newSafety(sid), pending: s.pending, writeFail: s.writeFail }
}

const why = (err: unknown) => (err instanceof Error ? `${err.name}: ${err.message}` : String(err)).replace(/\s+/g, ' ').slice(0, 120)

/** Count one game-code error; the third pauses the game for the session. */
export function noteError(s: Safety, where: string, err: unknown): Safety {
  const line = `${where}: ${why(err)}`
  const errors = s.errors + 1
  const pause = !s.paused && errors >= MAX_ERRORS
  return {
    ...s,
    errors,
    paused: s.paused || pause,
    reason: pause ? line.slice(0, 60) : s.reason,
    log: [...s.log, line].slice(-KEEP_LOG),
  }
}

export interface Guarded<T> { value: T; safety: Safety; ran: boolean; error: string | null }

/** Run game code unless paused. A throw is counted and returned as `error` (for `$.ui.log`); the value is `fallback`. */
export function guard<T>(s: Safety, where: string, fn: () => T, fallback: T): Guarded<T> {
  if (s.paused) return { value: fallback, safety: s, ran: false, error: null }
  try {
    return { value: fn(), safety: s, ran: true, error: null }
  } catch (err) {
    const next = noteError(s, where, err)
    return { value: fallback, safety: next, ran: true, error: next.log[next.log.length - 1] }
  }
}

export async function guardAsync<T>(s: Safety, where: string, fn: () => Promise<T>, fallback: T): Promise<Guarded<T>> {
  if (s.paused) return { value: fallback, safety: s, ran: false, error: null }
  try {
    return { value: await fn(), safety: s, ran: true, error: null }
  } catch (err) {
    const next = noteError(s, where, err)
    return { value: fallback, safety: next, ran: true, error: next.log[next.log.length - 1] }
  }
}

// ---- saves ---------------------------------------------------------------------------------------------------

/** Queue a write; it is stored at the next `flush`. A later value for the same key replaces an unwritten one. */
export function queue(s: Safety, key: string, value: unknown): Safety {
  return { ...s, pending: { ...s.pending, [key]: value } }
}

export interface Flushed { safety: Safety; written: string[]; failed: { key: string; reason: string }[] }

/**
 * Try every queued write. `set` failing = it throws, or answers `{ deny }` (the engine's refusal). Failed writes stay
 * queued for the next flush; nothing is dropped. Runs while paused too: the progress already made still gets saved.
 */
export async function flush(s: Safety, set: (key: string, value: unknown) => Promise<unknown>): Promise<Flushed> {
  const pending = { ...s.pending }
  const written: string[] = []
  const failed: Flushed['failed'] = []
  for (const [key, value] of Object.entries(s.pending)) {
    try {
      const r = await set(key, value)
      const deny = r && typeof r === 'object' ? (r as { deny?: unknown }).deny : undefined
      if (deny) { failed.push({ key, reason: `denied: ${String(deny).slice(0, 80)}` }); continue }
      delete pending[key]
      written.push(key)
    } catch (err) {
      failed.push({ key, reason: why(err) })
    }
  }
  return { safety: { ...s, pending, writeFail: failed.length ? failed[0].reason : null }, written, failed }
}

// ---- what the player sees ------------------------------------------------------------------------------------

/** The band draws the game only while this is true; otherwise quest plays as it did before the game. */
export const gameOn = (s: Safety) => !s.paused

/** Lines for the 冒険の書 (empty when all is well). */
export function notes(s: Safety): string[] {
  const out: string[] = []
  if (s.paused) out.push(`休止中（${s.reason ?? 'エラー'}）`, 'このセッションではゲームを止めています。新しいセッションで再開します。')
  if (s.readFail) out.push('記録を読めませんでした。進んだ分は手元にあり、読めたときに記録します。')
  if (s.writeFail) out.push('保存できませんでした。記録は手元にあり、次のターンの終わりにもう一度保存します。')
  return out
}

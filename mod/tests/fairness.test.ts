/**
 * End-to-end fairness (JOURNEY §0, §6; RELEASES §2.7): 1,000 worlds play one fixed 120-day trace through the hooks' own
 * turn path, hero.ts `playTurn` (ensureWorld → game.ts applyTurn → journey.ts stepJourney), each seed made on the
 * world's first turn as in play. Progress must never read the seed; what the seed picks must differ.
 */
import { describe, expect, test, tier } from 'claude-code/testing'
import { chapterOf, DAY_TARGET, levelOf, localStamp, newGame, type GameState, type Turn } from '../hooks/game'
import { playTurn } from '../hooks/hero'
import { joined, ORIGINS, ownedCount, REGIONS, worldName } from '../hooks/journey'

tier('user')

const MIN = 60_000
const DAY = 86_400_000
const DAY0 = Date.UTC(2026, 10, 16) // a Monday, 09:00 JST
const DAYS = 120
const SEEDS = 1_000
// Every seed plays days 1–40 (all of part 1's chapters, companions and regions); every 4th plays all 120 days. The
// whole 1,000 × 120 takes ~15 s on the runner, this ~8 s.
const SHORT = 40
const FULL_EVERY = 4

const mix = (a: number, b: number) => {
  let h = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 7, 0x85ebca6b)
  h ^= h >>> 15
  h = Math.imul(h, 0x2c1b3c6d)
  return (h ^ (h >>> 13)) >>> 0
}
const at = (now: number): Pick<Turn, 'now' | 'local'> => ({ now, local: localStamp(now, -540) })

/**
 * Turns a day, Monday to Sunday: normal, normal, heavy (past the daily target), light, normal, a day off, light; every
 * 20th day from the 10th is an extreme day of 120. Turns run 10:00–20:00 JST with a 70-minute lunch break. Mixed in:
 * errors, aborts and refusals, subagent turns (earn nothing), turns over 2 minutes, a heavy day's last turn at 01:30
 * the next morning (still the same game day), and on day 61 a clock that went back to the evening before.
 */
const TRACE: Turn[][] = Array.from({ length: DAYS }, (_, d) => {
  const n = d % 20 === 9 ? 120 : [25, 25, 60, 8, 25, 0, 8][d % 7]
  const out: Turn[] = []
  if (d === 60) out.push({ reason: 'answer', durationMs: 40_000, ...at(DAY0 + d * DAY - 10 * 60 * MIN), tools: 3, steps: 0, tests: 0 })
  for (let i = 0; i < n; i++) {
    const h = mix(d, i)
    const t = at(DAY0 + d * DAY + Math.round((60 + (540 * i) / n + (i >= n / 3 ? 70 : 0)) * MIN))
    if (h % 9 === 0) out.push({ agentId: 'sub', reason: 'answer', durationMs: 30_000, ...t, tools: 6, steps: 2, tests: 1 })
    out.push({
      reason: h % 97 === 3 ? 'refusal' : h % 47 === 5 ? 'aborted' : h % 13 === 0 ? 'error' : 'answer',
      durationMs: ((h >>> 8) % 300) * 1_000, ...t,
      tools: (h >>> 4) % 11, steps: (h >>> 12) % 4 === 0 ? 1 + ((h >>> 16) % 3) : 0, tests: (h >>> 20) % 5 === 0 ? 1 : 0,
    })
  }
  if (n === 60) out.push({ reason: 'answer', durationMs: 90_000, ...at(DAY0 + d * DAY + 990 * MIN), tools: 4, steps: 1, tests: 1 })
  return out
})

/** Numbers kept at the end of each day: none may depend on the seed. */
const DAY_FIELDS = ['exp', 'level', 'chapter', 'drops', 'items', 'joined', 'regions', 'turns', 'rests', 'foes', 'bosses', 'chests', 'weeks'] as const
const F = DAY_FIELDS.length

/**
 * Play the trace's first `upTo` days on world `i` (its seed made on the first turn from the time and a session id, as in play). Returns
 * the day numbers, the seeded picks, and per-turn deck facts: the longest run of finished turns without a drop while
 * under the daily target, of any finished turns, and the rare-foe and idle-event counts (seeded places, so ±1).
 */
function play(i: number, upTo = DAYS) {
  let s: GameState = newGame()
  const days = new Float64Array(upTo * F)
  const rare = new Int32Array(upTo), idle = new Int32Array(upTo)
  let drops = 0, rares = 0, idles = 0, under = 0, all = 0, longestUnder = 0, longestAll = 0
  const now0 = DAY0 + i * 7_919, session = `fair-${i}`
  for (let d = 0; d < upTo; d++) {
    for (const t of TRACE[d]) {
      const before = s
      const r = playTurn(s, t, now0, session)
      s = r.state
      let dropped = 0
      for (const e of r.events) {
        if (e.k === 'drop') dropped++
        else if (e.k === 'rare') rares++
        else if (e.k === 'idle') idles++
      }
      drops += dropped
      if (s.n.turns > before.n.turns) {
        const past = (s.day === before.day ? before.dayExp : 0) >= DAY_TARGET
        if (dropped) under = all = 0
        else {
          if (!past) longestUnder = Math.max(longestUnder, ++under)
          longestAll = Math.max(longestAll, ++all)
        }
      }
    }
    const lv = levelOf(s.exp)
    days.set([s.exp, lv, chapterOf(lv), drops, ownedCount(s), joined(s).length, s.route.length, s.n.turns, s.n.rests,
      s.ach.c.foes, s.ach.c.bosses, s.ach.c.chests, s.ach.c.weeks], d * F) // the achievements count the same for everyone (W3-a)
    rare[d] = rares
    idle[d] = idles
  }
  const picks = { name: worldName(s.seed), origin: s.origin, route: s.route.join(''), party: s.partyOrder.join('') }
  return { s, days, rare, idle, picks, longestUnder, longestAll }
}

/** The seeded picks of every world played below (filled by the seed tests, read by the last one). */
const seen: ReturnType<typeof play>['picks'][] = []

const dayLine = (days: Float64Array, d: number) => DAY_FIELDS.map((k, j) => `${k} ${days[d * F + j]}`).join(', ')

describe('fairness: 1,000 seeds (250 × 120 days, 750 × 40 days) through playTurn (JOURNEY §6)', () => {
  const ref = play(0)
  const last = (k: (typeof DAY_FIELDS)[number], d = DAYS - 1) => ref.days[d * F + DAY_FIELDS.indexOf(k)]

  test('the trace covers what fairness is about: part 1 to its last chapter, both drop rates, all three companions', async () => {
    expect(TRACE.flat().length).toBeGreaterThan(2_500)
    expect(last('chapter')).toBe(8)
    expect(last('joined')).toBe(3)
    expect(last('regions')).toBe(REGIONS.length)
    expect(last('drops')).toBeGreaterThan(250)
    expect(last('chapter', SHORT - 1)).toBe(8) // so the short plays enter every chapter of part 1 too
    // Chapter 1 is left after a drop or two, and its other items stay unfound: 3 of 32 here.
    expect(last('items')).toBe(29)
    expect(ref.longestAll).toBeGreaterThan(8) // some days pass the target, where drops come every 32nd turn
    const daily = Array.from({ length: DAYS }, (_, d) => last('exp', d) - (d ? last('exp', d - 1) : 0))
    expect(daily.filter((x) => x === 0).length).toBeGreaterThan(10) // the days off
    expect(daily.some((x) => x > DAY_TARGET)).toBe(true)
  })

  const PARTS = 8 // 125 seeds a test: the runner allows 5 s each
  for (let part = 0; part < PARTS; part++) {
    const from = (part * SEEDS) / PARTS, to = ((part + 1) * SEEDS) / PARTS
    test(`seeds ${from}–${to - 1}: identical daily EXP, level, chapter, drops, items, companions, regions; drops never late`, async () => {
      for (let i = from; i < to; i++) {
        const r = play(i, i % FULL_EVERY === 0 ? DAYS : SHORT)
        seen.push(r.picks)
        for (let k = 0; k < r.days.length; k++) {
          if (r.days[k] !== ref.days[k]) {
            const d = Math.floor(k / F)
            throw new Error(`seed #${i} differs on day ${d + 1}:\n  ${dayLine(r.days, d)}\n  ${dayLine(ref.days, d)}`)
          }
        }
        for (let d = 0; d < r.days.length / F; d++) {
          if (Math.abs(r.rare[d] - ref.rare[d]) > 1 || Math.abs(r.idle[d] - ref.idle[d]) > 1) {
            throw new Error(`seed #${i} day ${d + 1}: rare ${r.rare[d]} / idle ${r.idle[d]} vs ${ref.rare[d]} / ${ref.idle[d]}`)
          }
        }
        // Under the daily target the 8th finished turn always drops; past it, the 32nd.
        if (r.longestUnder > 7 || r.longestAll > 31) throw new Error(`seed #${i}: ${r.longestUnder} / ${r.longestAll} turns without a drop`)
      }
    })
  }
})

describe('fairness: the seed changes the story', () => {
  test('the 1,000 worlds above differ in origin, regions and party order; the same seed plays the same world', async () => {
    expect(seen.length).toBe(SEEDS)
    const key = (p: (typeof seen)[number]) => `${p.origin}|${p.route}|${p.party}`
    expect(new Set(seen.map(key)).size).toBeGreaterThan(SEEDS * 0.98) // 5 origins × 2^8 routes × 3!·4! orders ≈ 184,000
    expect(new Set(seen.map((p) => p.name)).size).toBeGreaterThan(SEEDS * 0.98)
    for (let o = 0; o < ORIGINS.length; o++) expect(seen.filter((p) => p.origin === o).length).toBeGreaterThan(SEEDS / ORIGINS.length / 2)
    for (let c = 0; c < REGIONS.length; c++) {
      const second = seen.filter((p) => p.route[c] === '1').length
      expect(Math.min(second, SEEDS - second)).toBeGreaterThan(SEEDS / 4)
    }
    expect(new Set(seen.map((p) => p.party[0])).size).toBe(3)

    const a = play(3), b = play(3)
    expect(b.picks).toEqual(a.picks)
    expect(JSON.stringify(b.s)).toBe(JSON.stringify(a.s))
    expect(play(4).picks).not.toEqual(a.picks)
  })
})

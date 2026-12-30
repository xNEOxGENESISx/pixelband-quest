import { describe, expect, test, tier } from 'claude-code/testing'
import { applyTurn, chapterOf, DAY_TARGET, expAt, levelOf, loadGame, localStamp, newGame, type GameState, type Turn } from '../hooks/game'
import {
  COMPANIONS, ensureWorld, itemOf, makeSeed, ORIGINS, ownedCount, ownedItems, party, REGIONS, regionOf, stepJourney,
  worldName, type JourneyEvent, type Region,
} from '../hooks/journey'

tier('user')

const MIN = 60_000
const T0 = Date.UTC(2026, 9, 22, 1, 0) // 10:00 JST
const world = (i: number): GameState => ensureWorld(newGame(), T0 + i * 7_919, `session-${i}`)

// A fixed working pattern: 25 turns a day for 120 days, 10:00–19:30 JST with a lunch break, every 11th turn an error.
// Two days in three stay under the daily target; every third is a heavy day that passes it, so both drop rates are used.
const DAYS = 120
const PER_DAY = 25
const TRACE: Turn[] = (() => {
  const out: Turn[] = []
  for (let d = 0; d < DAYS; d++) {
    const base = Date.UTC(2026, 9, 23 + d, 1, 0)
    for (let i = 0; i < PER_DAY; i++) {
      const now = base + i * 20 * MIN + (i >= 10 ? 70 * MIN : 0)
      out.push({
        reason: (d * PER_DAY + i) % 11 === 10 ? 'error' : 'answer',
        durationMs: ((i * 37 + d * 11) % 170) * 1_000,
        now, local: localStamp(now, -540),
        tools: d % 3 === 2 ? 6 : (i * 7 + d) % 9, steps: d % 3 === 2 ? 3 : i % 3 === 0 ? 1 + (d % 3) : 0, tests: i % 5 === 0 ? 1 : 0,
      })
    }
  }
  return out
})()

/**
 * Play the trace on one world; a line per day of the numbers that must not depend on the seed. `longestUnder` is the
 * most finished turns under the daily target in a row without a drop, `longestAll` the most finished turns of any kind.
 */
function play(s0: GameState, turns = TRACE, keep = false) {
  let s = s0
  let drops = 0, under = 0, all = 0, longestUnder = 0, longestAll = 0
  const days: string[] = []
  const events: JourneyEvent[] = []
  turns.forEach((t, k) => {
    const before = s
    const after = applyTurn(s, t).state
    const j = stepJourney(before, after)
    s = j.state
    if (keep) events.push(...j.events)
    const dropped = j.events.filter((e) => e.k === 'drop').length
    drops += dropped
    if (after.n.turns > before.n.turns) {
      const past = (after.day === before.day ? before.dayExp : 0) >= DAY_TARGET
      if (dropped) under = all = 0
      else {
        if (!past) longestUnder = Math.max(longestUnder, ++under)
        longestAll = Math.max(longestAll, ++all)
      }
    }
    if (k % PER_DAY === PER_DAY - 1) {
      const lv = levelOf(s.exp)
      days.push([s.exp, lv, chapterOf(lv), drops, ownedCount(s)].join(' '))
    }
  })
  return { s, days, drops, events, longestUnder, longestAll }
}

describe('journey: the world seed (JOURNEY §1)', () => {
  test('made once from the time and session id; never redrawn', async () => {
    const a = ensureWorld(newGame(), T0, 'abc')
    expect(a.seed).toBe(makeSeed(T0, 'abc'))
    expect(a.seed).toBeGreaterThan(0)
    expect(ensureWorld(a, T0 + 999, 'other')).toEqual(a)
    expect(makeSeed(T0, 'abc')).not.toBe(makeSeed(T0, 'abd'))
    expect(makeSeed(T0, 'abc')).not.toBe(makeSeed(T0 + 1, 'abc'))
  })

  test('same seed → same world: name, origin, party, route, items', async () => {
    const view = (s: GameState) => ({
      name: worldName(s.seed), origin: s.origin, party: party(s), route: s.route.map((_, i) => regionOf(s, i + 1)),
      items: [1, 2, 3, 4, 5, 6, 7, 8].flatMap((c) => [0, 1, 2, 3, 4].map((n) => itemOf(s.seed, c, n))),
    })
    const a = world(3), b = ensureWorld(newGame(), T0 + 3 * 7_919, 'session-3')
    expect(view(a)).toEqual(view(b))
    expect(play(a, TRACE.slice(0, 600), true).events).toEqual(play(b, TRACE.slice(0, 600), true).events)
    expect(worldName(a.seed)).toMatch(/^.+の世界 #[0-9A-F]{4}$/)
    expect(view(world(4))).not.toEqual(view(a))
  })

  test('origin (5), seeded party of 7 with names, a region for chapter 1', async () => {
    const s = world(1)
    expect(ORIGINS.length).toBe(5)
    expect(s.origin).toBeGreaterThanOrEqual(0)
    expect(s.origin).toBeLessThan(5)
    const p = party(s)
    expect(p.length).toBe(7)
    expect(new Set(p.map((c) => c.id)).size).toBe(7)
    expect(new Set(p.map((c) => c.name)).size).toBe(7)
    // RELEASES §2.6 W2-b: mage, priest and warrior join in chapters 1–3 (their order is the seed's).
    expect(p.slice(0, 3).map((c) => c.id).sort()).toEqual(['mage', 'priest', 'warrior'])
    expect(s.route.length).toBe(1)
    expect(regionOf(s, 1).name).toBeTruthy()
  })
})

describe('journey: fairness (JOURNEY §0, §6)', () => {
  // 1,000 seeds in four parts: the runner gives each test 5 s.
  const ref = play(world(0))
  test('the trace reaches the last chapter of part 1, passes the daily target on some days, and drops', async () => {
    expect(chapterOf(levelOf(ref.s.exp))).toBe(8)
    expect(ref.longestAll).toBeGreaterThan(8)
    expect(ref.drops).toBeGreaterThan(200)
    expect(ownedCount(ref.s)).toBe(ref.s.decks.items.reduce((a, n) => a + Math.min(n, 4), 0))
    expect(ref.s.decks.items[7]).toBeGreaterThan(4) // the last chapter: all 4 owned, then repeats
  })
  for (const part of [0, 1, 2, 3]) {
    test(`1,000 seeds × 120 days (${part * 250 + 1}–${part * 250 + 250}): daily EXP, level, chapter, drops, items identical`, async () => {
      for (let i = part * 250 + 1; i <= part * 250 + 250; i++) {
        const r = play(world(i % 1_000))
        if (r.days.join('|') !== ref.days.join('|')) {
          const d = r.days.findIndex((x, k) => x !== ref.days[k])
          throw new Error(`seed #${i} differs on day ${d + 1}: ${r.days[d]} vs ${ref.days[d]}`)
        }
      }
    })
  }

  test('never more than 8 finished turns without a drop (32 past the daily target)', async () => {
    for (const i of [0, 1, 2, 77, 500]) {
      const r = play(world(i))
      expect(r.longestUnder).toBeLessThanOrEqual(7)
      expect(r.longestAll).toBeLessThanOrEqual(31)
    }
  })

  test('a chapter gives its unowned items first; seeds differ only in the order', async () => {
    const orders = new Set<string>()
    for (let i = 0; i < 50; i++) {
      const seed = world(i).seed
      const first = [0, 1, 2, 3].map((n) => itemOf(seed, 2, n))
      expect(new Set(first.map((x) => `${x.kind}/${x.rare}`)).size).toBe(4)
      expect(first.every((x) => !x.dup && x.chapter === 2)).toBe(true)
      expect(itemOf(seed, 2, 4).dup).toBe(true)
      orders.add(first.map((x) => `${x.kind}/${x.rare}`).join())
    }
    expect(orders.size).toBeGreaterThan(5)
  })

  test('item names: seeded epithet × chapter material × sword or shield', async () => {
    const seed = world(9).seed
    const x = itemOf(seed, 3, 0)
    expect(x.name).toMatch(/^.+の(銅|鉄|鋼|銀|蒼鉄|紅鋼|霧銀|黒鋼)(短剣|剣|大剣|小盾|盾)$/)
    expect(itemOf(seed, 3, 0)).toEqual(x)
    const owned = ownedItems({ ...world(9), decks: { pts: 0, items: [0, 0, 2] } })
    expect(owned.map((o) => o.chapter)).toEqual([3, 3])
  })
})

describe('journey: seeds spread evenly', () => {
  test('origins, regions and companions over 1,000 seeds', async () => {
    const origins = [0, 0, 0, 0, 0]
    const firsts: Record<string, number> = {}
    const fourths: Record<string, number> = {}
    const regions = REGIONS.map(() => [0, 0])
    const names = new Set<string>()
    for (let i = 0; i < 1_000; i++) {
      const s = world(i)
      origins[s.origin]++
      const p = party(s)
      firsts[p[0].id] = (firsts[p[0].id] ?? 0) + 1
      fourths[p[3].id] = (fourths[p[3].id] ?? 0) + 1
      const all = ensureWorld({ ...s, exp: expAt(62) }, T0, 'x')
      all.route.forEach((r, c) => regions[c][r]++)
      names.add(worldName(s.seed).split(' ')[0])
    }
    for (const n of origins) expect(n >= 150 && n <= 250).toBe(true)
    expect(Object.keys(firsts).length).toBe(3)
    for (const n of Object.values(firsts)) expect(n >= 270 && n <= 400).toBe(true)
    expect(Object.keys(fourths).length).toBe(4)
    for (const n of Object.values(fourths)) expect(n >= 200 && n <= 300).toBe(true)
    for (const [a, b] of regions) expect(a >= 430 && a <= 570 && a + b === 1_000).toBe(true)
    expect(names.size).toBeGreaterThan(40)
    expect(COMPANIONS.length).toBe(7)
  })
})

describe('journey: the route (JOURNEY §2.2)', () => {
  test('a region is chosen on entering a chapter and saved', async () => {
    const s = world(5)
    const before = { ...s, exp: expAt(10) - 1 }
    const after = applyTurn(before, { reason: 'answer', durationMs: 5_000, now: T0, local: '2026-10-22T10:00', tools: 6, steps: 3, tests: 1 }).state
    expect(chapterOf(levelOf(after.exp))).toBe(2)
    const j = stepJourney(before, after)
    expect(j.state.route.length).toBe(2)
    expect(j.events).toContainEqual({ k: 'region', chapter: 2, region: regionOf(j.state, 2).id })
  })

  test('adding regions later never changes a saved route', async () => {
    const more: Region[][] = REGIONS.map((rs, c) => [...rs, { id: `new${c}`, name: `新しい地方${c}` }, { id: `newer${c}`, name: '更に' }])
    let moved = 0
    for (let i = 0; i < 200; i++) {
      const s = ensureWorld({ ...world(i), exp: expAt(28) }, T0, 'x') // chapters 1–4 saved
      const later = ensureWorld({ ...s, exp: expAt(62) }, T0, 'x', more)
      expect(later.route.slice(0, 4)).toEqual(s.route)
      for (let c = 1; c <= 4; c++) expect(regionOf(later, c, more)).toEqual(regionOf(s, c))
      if (later.route.slice(4).some((r) => r >= 2)) moved++
    }
    expect(moved).toBeGreaterThan(0) // unsaved chapters do see the new regions
  })
})

describe('journey: the saved state', () => {
  test('a W1 (v1) save without journey fields loads and gets its world', async () => {
    const w1 = { v: 1, on: true, hud: true, toast: null, exp: expAt(12), day: '2026-10-22', dayExp: 120, dayTurns: 6, n: { turns: 40 } }
    const g = loadGame(w1)
    expect([g.seed, g.origin, g.route, g.decks, g.partyOrder]).toEqual([0, -1, [], { pts: 0, items: [] }, []])
    expect(() => stepJourney(g, g)).toThrow()
    const s = ensureWorld(g, T0, 'sess')
    expect(s.exp).toBe(g.exp)
    expect(s.n).toEqual(g.n)
    expect(s.route.length).toBe(2) // chapters 1 and 2: it is already in chapter 2
    expect(loadGame(JSON.parse(JSON.stringify(s)))).toEqual(s)
  })

  test('broken journey fields fall back without touching progress', async () => {
    const g = loadGame({ v: 1, exp: 50, seed: -3, origin: 9, route: [1, 'x', 7.5], decks: { pts: 'a', items: [2, -1] }, partyOrder: [1, 1, 2] })
    expect([g.exp, g.seed, g.origin, g.route, g.decks, g.partyOrder]).toEqual([50, 0, -1, [1], { pts: 0, items: [2, 0] }, []])
    const s = ensureWorld({ ...g, seed: 12_345 }, T0, 'x')
    expect(s.route[0]).toBe(1) // a saved route entry is kept
    expect(s.partyOrder.length).toBe(7)
    expect(s.origin).toBeGreaterThanOrEqual(0)
  })
})

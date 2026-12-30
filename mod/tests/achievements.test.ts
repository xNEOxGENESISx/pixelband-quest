import { describe, expect, test, tier } from 'claude-code/testing'
import {
  ENGINE, SPECIALS, TRACKS, applyAch, availableEntries, compile, decodeBits, doneEntries, encodeBits, isDone,
  isOpen, isoWeek, loadAch, newAch, nextGoals, refreshAch,
  type AchEvent, type AchInput, type AchState, type Engine,
} from '../hooks/achievements'

tier('user')

const V = '0.7.0'
const ids = (r: { unlocked: { id: string }[] }) => r.unlocked.map((e) => e.id)

// Feed inputs in order; returns the final state and every id unlocked on the way.
const feed = (inputs: AchInput[], version = V, s: AchState = newAch(), eng?: Engine) => {
  const all: string[] = []
  for (const i of inputs) {
    const r = applyAch(s, i, version, eng)
    s = r.state
    all.push(...ids(r))
  }
  return { state: s, all }
}

const turnInput = (id: string, day = '2026-10-22', ms = 30_000, extra: AchEvent[] = []): AchInput => ({
  turn: id, events: [{ k: 'dayActive', day }, { k: 'turnCompleted', durationMs: ms }, ...extra],
})

describe('achievements: the catalog (§3, §4, §12)', () => {
  test('16 tracks × 5 tiers + 20 specials = 100 entries with stable ids and bits', async () => {
    expect(TRACKS.length).toBe(16)
    expect(SPECIALS.length).toBe(20)
    expect(ENGINE.entries.length).toBe(100)
    expect(new Set(ENGINE.entries.map((e) => e.id)).size).toBe(100)
    expect(ENGINE.entries.map((e) => e.index)).toEqual([...Array(100).keys()])
    const at = (id: string) => ENGINE.entries.find((e) => e.id === id)?.index
    expect(at('turns_completed.1')).toBe(0)
    expect(at('turns_completed.4')).toBe(3)
    expect(at('scenes_discovered.5')).toBe(79)
    expect(at('first_win')).toBe(80)
    expect(at('first_legendary_achievement')).toBe(99)
  })

  test('the §12 thresholds', async () => {
    const tiers = (id: string) => TRACKS.find((t) => t.id === id)!.tiers
    expect(tiers('player_level')).toEqual([10, 50, 150, 300, 500])
    expect(tiers('bestiary_unique')).toEqual([10, 40, 90, 140, 190])
    expect(tiers('equipment_unique')).toEqual([5, 20, 40, 65, 89])
    expect(tiers('scenes_discovered')).toEqual([5, 15, 30, 45, 57])
    expect(tiers('monsters_defeated')).toEqual([10, 200, 1000, 5000, 20000])
    expect(tiers('bosses_defeated')).toEqual([1, 5, 20, 75, 300])
  })

  test('rewards are cosmetic only; tiers I–II are badges', async () => {
    for (const e of ENGINE.entries) expect(e.reward).toMatch(/^(badge|(title|cape|fire|bar|frame|aura):.+)$/)
    for (const t of TRACKS) expect(t.reward.slice(0, 2)).toEqual(['badge', 'badge'])
  })

  test('exactly 56 entries are available at v0.7.0 (§6); 83 at v0.8.0', async () => {
    const at07 = availableEntries(V)
    expect(at07.length).toBe(56)
    expect(at07.filter((e) => e.tier === 0).map((e) => e.id).sort()).toEqual([
      'first_boss', 'first_camp_return', 'first_companion', 'first_legendary_achievement', 'first_new_chapter',
      'first_rare_drop', 'first_recovery', 'first_win', 'party_three',
    ])
    expect(at07.filter((e) => e.tier > 0 && e.id.startsWith('scenes_discovered')).map((e) => e.id)).toEqual(['scenes_discovered.1'])
    expect(at07.filter((e) => e.tier > 0 && e.id.startsWith('equipment_unique')).map((e) => e.id)).toEqual(['equipment_unique.1'])
    expect(availableEntries('0.8.0').length).toBe(83)
  })

  test('a malformed catalog does not compile', async () => {
    const t = TRACKS[0]
    expect(() => compile([t, t], [])).toThrow()
    expect(() => compile([{ ...t, avail: ['0.8', '0.7', '0.7', '0.7', '0.7'] }], [])).toThrow()
    expect(() => compile([{ ...t, tiers: [10, 10, 20, 30, 40] }], [])).toThrow()
  })

  test('versions compare by major.minor; planned is never open', async () => {
    expect(isOpen('0.7', '0.7.0')).toBe(true)
    expect(isOpen('0.8', '0.7.9')).toBe(false)
    expect(isOpen('0.8', '0.10.0')).toBe(true)
    expect(isOpen('planned', '99.0.0')).toBe(false)
    expect(() => applyAch(newAch(), { events: [] }, 'v-next')).toThrow()
  })
})

describe('achievements: counting (§10.1)', () => {
  test('one finished turn is one turnCompleted, whatever the tools or tokens', async () => {
    const plain = applyAch(newAch(), turnInput('t1'), V).state
    const noisy = applyAch(newAch(), turnInput('t1', '2026-10-22', 30_000), V).state
    const heavy = { k: 'turnCompleted', durationMs: 30_000, tools: 30, usage: { output_tokens: 1_000_000 } } as unknown as AchEvent
    const loud = applyAch(newAch(), { turn: 't1', events: [{ k: 'dayActive', day: '2026-10-22' }, heavy] }, V).state
    expect(plain.c.turns).toBe(1)
    expect(loud).toEqual(plain)
    expect(noisy).toEqual(plain)
  })

  test('exploration steps: one per 10 s, at most 12 a turn; work minutes at most 10 a turn', async () => {
    const s = feed([turnInput('a', '2026-10-22', 25_000), turnInput('b', '2026-10-22', 3_600_000)]).state
    expect(s.c.steps).toBe(2 + 12)
    expect(s.c.workMin).toBe(10.42)
  })

  test('foes count at most 6 a turn; party turns need a companion', async () => {
    const s = feed([
      { turn: 'a', events: [{ k: 'foesDefeated', n: 40 }, { k: 'turnCompleted', durationMs: 1000, party: 0 }] },
      { turn: 'b', events: [{ k: 'foesDefeated', n: 3 }, { k: 'turnCompleted', durationMs: 1000, party: 2 }] },
    ]).state
    expect(s.c.foes).toBe(9)
    expect(s.c.partyTurns).toBe(1)
  })

  test('first win on the first finished turn; 冒険の足跡 I at the 10th', async () => {
    const r = feed(Array.from({ length: 10 }, (_, i) => turnInput(`t${i}`)))
    expect(r.all).toEqual(['first_win', 'turns_completed.1'])
    expect(r.state.recent).toEqual([[80, '2026-10-22'], [0, '2026-10-22']])
  })
})

describe('achievements: replays (§10.2)', () => {
  test('the same turn id twice counts once', async () => {
    const once = applyAch(newAch(), turnInput('t1', '2026-10-22', 30_000, [{ k: 'foesDefeated', n: 3 }]), V).state
    const again = applyAch(once, turnInput('t1', '2026-10-22', 30_000, [{ k: 'foesDefeated', n: 3 }]), V)
    expect(again.state).toBe(once)
    expect(again.unlocked).toEqual([])
    expect(once.c.turns).toBe(1)
    expect(once.c.foes).toBe(3)
  })

  test('a session counted twice (hot reload re-runs session.start) and a task id twice count once', async () => {
    const s = feed([
      { session: 's1', events: [{ k: 'sessionCounted' }] },
      { session: 's1', events: [{ k: 'sessionCounted' }] },
      { task: 'k1', events: [{ k: 'stepCompleted' }] },
      { task: 'k1', events: [{ k: 'stepCompleted' }] },
    ], '0.8.0').state
    expect(s.c.sessions).toBe(1)
    expect(s.c.quests).toBe(1)
  })

  test('the last 32 ids are kept, oldest dropped first', async () => {
    const s = feed(Array.from({ length: 40 }, (_, i) => ({ turn: `t${i}`, events: [] }))).state
    expect(s.seenIds.turn.length).toBe(32)
    expect(s.seenIds.turn[0]).toBe('t8')
    expect(s.seenIds.turn[31]).toBe('t39')
  })
})

describe('achievements: tiers (§10.3, §10.9)', () => {
  test('a jump 9 → 250 unlocks I, II and III once each, not IV', async () => {
    const a = applyAch(newAch(), { events: [{ k: 'levelReached', level: 9 }] }, V)
    expect(ids(a)).toEqual([])
    const b = applyAch(a.state, { events: [{ k: 'levelReached', level: 250 }] }, V)
    expect(ids(b)).toEqual(['player_level.1', 'player_level.2', 'player_level.3'])
    const c = applyAch(b.state, { events: [{ k: 'levelReached', level: 250 }, { k: 'levelReached', level: 299 }] }, V)
    expect(ids(c)).toEqual([])
    expect(isDone(c.state, 'player_level.3')).toBe(true)
    expect(isDone(c.state, 'player_level.4')).toBe(false)
  })

  test('a level never goes down', async () => {
    const s = feed([{ events: [{ k: 'levelReached', level: 60 }] }, { events: [{ k: 'levelReached', level: 3 }] }]).state
    expect(s.hi.level).toBe(60)
  })

  test('a tier not open in this version waits, and opens with the version', async () => {
    const r = applyAch(newAch(), { events: [{ k: 'sceneSeen', kinds: 57 }] }, V)
    expect(ids(r)).toEqual(['scenes_discovered.1'])
    expect(ids(refreshAch(r.state, V))).toEqual([])
    const r8 = refreshAch(r.state, '0.8.0')
    expect(ids(r8)).toEqual(['scenes_discovered.2', 'scenes_discovered.3'])
    // III–V bring a title, a cape and a frame (ファッションマスター I), and V is a first Legendary.
    expect(ids(refreshAch(r8.state, '0.9.0'))).toEqual([
      'scenes_discovered.4', 'scenes_discovered.5', 'cosmetics_unlocked.1', 'first_legendary_achievement',
    ])
  })

  test('specials not open in this version do not unlock (and do not count as done later)', async () => {
    const r = applyAch(newAch(), { events: [{ k: 'itemFound', rarity: 'legendary', kinds: 1 }] }, V)
    expect(ids(r)).toEqual(['first_rare_drop'])
    const r8 = applyAch(r.state, { events: [{ k: 'itemFound', rarity: 'legendary', kinds: 2 }] }, '0.8.0')
    expect(ids(r8)).toEqual(['first_legendary_drop'])
  })

  test('planned entries never unlock and never show, at any version', async () => {
    const far = '99.0.0'
    let s = newAch()
    s = { ...s, c: { ...s.c, workMin: 1e9 } }
    const r = feed([
      { turn: 'x', events: [{ k: 'turnCompleted', durationMs: 600_000 }] },
      { events: [{ k: 'levelReached', level: 500 }, { k: 'sceneSeen', kinds: 57 }, { k: 'bestiaryAdded', kinds: 190 }] },
      { events: [{ k: 'itemFound', rarity: 'common', kinds: 89 }, { k: 'foesDefeated', n: 6 }] },
    ], far, s)
    const planned = ENGINE.entries.filter((e) => e.avail === 'planned').map((e) => e.id)
    expect(planned.sort()).toEqual([
      'active_work_hours.1', 'active_work_hours.2', 'active_work_hours.3', 'active_work_hours.4', 'active_work_hours.5',
      'cosmetics_unlocked.4', 'cosmetics_unlocked.5',
    ])
    for (const id of planned) expect(isDone(r.state, id)).toBe(false)
    expect(availableEntries(far).some((e) => e.avail === 'planned')).toBe(false)
    expect(nextGoals(r.state, far, 100).some((g) => g.id.startsWith('active_work_hours'))).toBe(false)
  })
})

describe('achievements: no self-feeding (§10.4)', () => {
  test('unlocks move no counter and return no events', async () => {
    const r = applyAch(newAch(), { events: [{ k: 'levelReached', level: 500 }] }, '0.8.0')
    expect(ids(r)).toEqual([
      'player_level.1', 'player_level.2', 'player_level.3', 'player_level.4', 'player_level.5',
      'cosmetics_unlocked.1', 'first_legendary_achievement',
    ])
    expect(Object.keys(r).sort()).toEqual(['state', 'unlocked'])
    expect(r.state.c).toEqual(newAch().c)
    expect({ ...r.state.hi, level: 1 }).toEqual(newAch().hi)
  })

  test('derived entries run once and do not count their own rewards', async () => {
    // Three cosmetic rewards (title, cape, frame) → ファッションマスター I. Its own rewards add nothing.
    const r = applyAch(newAch(), { events: [{ k: 'levelReached', level: 500 }] }, '0.8.0')
    const again = applyAch(r.state, { events: [{ k: 'knockedDown' }, { k: 'recovered' }] }, '0.8.0')
    expect(ids(again)).toEqual(['first_recovery'])
    expect(isDone(again.state, 'cosmetics_unlocked.2')).toBe(false)
  })

  test('nothing unlocks without an event that moves it', async () => {
    const r = applyAch(newAch(), { events: [{ k: 'knockedDown' }] }, V)
    expect(ids(r)).toEqual([])
    expect(r.state.done).toBe('')
  })
})

describe('achievements: reading (§10.5)', () => {
  test('reading goals and unlocked entries changes nothing', async () => {
    const s = feed(Array.from({ length: 12 }, (_, i) => turnInput(`t${i}`, `2026-10-${String(10 + i).padStart(2, '0')}`))).state
    const before = JSON.stringify(s)
    const goals = nextGoals(s, V, 3)
    doneEntries(s)
    isDone(s, 'first_win')
    expect(JSON.stringify(s)).toBe(before)
    expect(goals.length).toBe(3)
    // 12 days from Sat 10-10: three qualifying weeks of the next four; 36 of 50 steps next.
    expect(goals.map((g) => g.id)).toEqual(['qualifying_weeks.2', 'exploration_steps.1', 'active_days.3'])
    expect(goals[0]).toMatchObject({ value: 3, target: 4 })
  })
})

describe('achievements: saved state (§7, §10.6)', () => {
  test('the bitset round-trips', async () => {
    const b = new Uint8Array(16)
    for (const i of [0, 7, 8, 63, 80, 99, 127]) b[i >> 3] |= 1 << (i & 7)
    const s = encodeBits(b)
    expect(s.length).toBe(22)
    expect(decodeBits(s, 16)).toEqual(b)
  })

  test('a corrupt state loads, and the unlocked bits stay', async () => {
    const good = feed([turnInput('t1'), { events: [{ k: 'levelReached', level: 60 }] }]).state
    const raw = { c: 'oops', hi: [1, 2], done: good.done, recent: [[1], 'x', [3, 4]], day: null, seenIds: { turn: 7 } }
    const s = loadAch(raw)
    expect(doneEntries(s).map((e) => e.id)).toEqual(['player_level.1', 'player_level.2', 'first_win'])
    expect(s.c).toEqual(newAch().c)
    expect(s.hi.level).toBe(1)
    expect(s.recent).toEqual([])
    expect(s.day).toEqual({ last: '', week: '', weekDays: 0 })
    // The next turn keeps the old bits and adds nothing it already has.
    const next = applyAch(s, turnInput('t2', '2026-10-23'), V)
    expect(ids(next)).toEqual([])
    expect(isDone(next.state, 'player_level.2')).toBe(true)
  })

  test('a damaged character in `done` loses only its own bits', async () => {
    const good = feed([turnInput('t1'), { events: [{ k: 'levelReached', level: 60 }] }]).state
    const broken = '!' + good.done.slice(1) // the first character holds entries 2–7 only
    const s = loadAch({ done: broken })
    expect(isDone(s, 'first_win')).toBe(true)
    expect(isDone(s, 'player_level.1')).toBe(true)
  })

  test('bits from a newer catalog are kept', async () => {
    const b = new Uint8Array(24)
    b[20] = 0b1010
    const r = applyAch(loadAch({ done: encodeBits(b) }), turnInput('t1'), V)
    expect(decodeBits(r.state.done, 16)[20]).toBe(0b1010)
  })

  test('nothing or garbage loads as a new state', async () => {
    expect(loadAch(undefined)).toEqual(newAch())
    expect(loadAch('x')).toEqual(newAch())
    expect(loadAch([1, 2])).toEqual(newAch())
  })
})

describe('achievements: days and weeks (§10.10)', () => {
  test('ISO weeks', async () => {
    expect(isoWeek('2026-10-22')).toBe('2026-W43')
    expect(isoWeek('2027-01-01')).toBe('2026-W53')
    expect(isoWeek('2027-01-04')).toBe('2027-W01')
    expect(() => isoWeek('22/10/2026')).toThrow()
  })

  test('rest days, a time zone change and a clock going back lose nothing', async () => {
    const r = feed([
      turnInput('a', '2026-10-19'), // Mon, W43
      turnInput('b', '2026-10-19'), // same day
      turnInput('c', '2026-10-20'), // 2nd day of W43 → a qualifying week
      turnInput('d', '2026-10-30'), // ten days off: nothing lost, nothing back-filled
      turnInput('e', '2026-10-29'), // TZ moved west: an earlier day does not count again
      turnInput('f', '2026-10-12'), // clock rolled back
      turnInput('g', '2026-10-31'), // 2nd day of W44
    ])
    const s = r.state
    expect(s.c.days).toBe(4)
    expect(s.c.weeks).toBe(2)
    expect(s.c.turns).toBe(7)
    expect(s.day).toEqual({ last: '2026-10-31', week: '2026-W44', weekDays: 2 })
    expect(r.all).toEqual(['first_win', 'qualifying_weeks.1', 'active_days.1'])
  })

  test('counts and unlocks never go down across any day sequence', async () => {
    const days = ['2026-10-22', '2026-10-21', '2026-11-30', '2026-01-01', '2026-11-30', '2026-12-01']
    let s = newAch()
    let prev = s
    days.forEach((d, i) => {
      s = applyAch(s, turnInput(`t${i}`, d), V).state
      for (const k of Object.keys(s.c) as (keyof AchState['c'])[]) expect(s.c[k]).toBeGreaterThanOrEqual(prev.c[k])
      for (const e of doneEntries(prev)) expect(isDone(s, e.id)).toBe(true)
      prev = s
    })
  })
})

describe('achievements: cost (§10.7)', () => {
  // 100, 500 and 1,000 definitions: copies of the 16 tracks plus the 20 specials.
  const synth = (n: number) =>
    compile(Array.from({ length: (n - 20) / 5 }, (_, i) => ({ ...TRACKS[i % 16], id: `${TRACKS[i % 16].id}_${i}` })), SPECIALS)

  const script = (n: number): AchInput[] => Array.from({ length: n }, (_, i) => {
    const day = new Date(Date.UTC(2026, 0, 1) + Math.floor(i / 25) * 86_400_000).toISOString().slice(0, 10)
    const events: AchEvent[] = [
      { k: 'dayActive', day },
      { k: 'turnCompleted', durationMs: 20_000 + (i % 7) * 15_000, party: i > 50 ? 1 : 0 },
      { k: 'foesDefeated', n: 1 + (i % 6) },
      { k: 'levelReached', level: 1 + Math.floor(i / 10) },
    ]
    if (i % 10 === 0) events.push({ k: 'chestOpened' })
    if (i % 50 === 0) events.push({ k: 'bossDefeated', boss: 'mid' })
    return { turn: `t${i}`, events }
  })

  test('per-event time stays small at 100, 500 and 1,000 definitions', async () => {
    const inputs = script(2000)
    const events = inputs.reduce((n, i) => n + i.events.length, 0)
    const now = () => globalThis.performance?.now() ?? Date.now()
    const perEvent: Record<number, number> = {}
    for (const n of [100, 500, 1000]) {
      const eng = synth(n)
      expect(eng.entries.length).toBe(n)
      feed(inputs.slice(0, 200), V, newAch(), eng) // warm up
      const t0 = now()
      const r = feed(inputs, V, newAch(), eng)
      perEvent[n] = (now() - t0) / events
      expect(r.state.c.turns).toBe(2000)
    }
    console.log(`achievements: ms per event — 100: ${perEvent[100].toFixed(4)}, 500: ${perEvent[500].toFixed(4)}, 1000: ${perEvent[1000].toFixed(4)}`)
    // §10.7 aims under 0.1 ms on a real machine; the test bound is loose so a busy CI does not flake.
    for (const n of [100, 500, 1000]) expect(perEvent[n]).toBeLessThanOrEqual(1)
  })
})

import { describe, expect, mock, test, tier } from 'claude-code/testing'
import { expAt, localStamp, newGame, PART1_GATES, type GameState, type Turn } from '../hooks/game'
import { adventureLines, demoRun, gameView, midFoeOf, playTurn, storyOf, width } from '../hooks/hero'
import { ensureWorld, equipped, itemOf, REGIONS, regionOf } from '../hooks/journey'
import { LANDS } from '../hooks/lands'
import { foesOf, makeScene } from '../hooks/scenes'
import * as P from '../hooks/texts-part1'

tier('user')

// v0.7.1: chapters 5 (海辺の洞窟 / 珊瑚の入り江) and 6 (火山 / 灰の荒野) wired from lands.ts and texts-part1.ts.

const T0 = Date.UTC(2026, 9, 22, 1, 0) // 10:00 JST
const MIN = 60_000
const turnAt = (now: number, o: Partial<Turn> = {}): Turn => ({
  reason: 'answer', durationMs: 45_000, now, local: localStamp(now, new Date(now).getTimezoneOffset()), tools: 3, steps: 1, tests: 0, ...o,
})
const seeded = (i = 0): GameState => ensureWorld(newGame(), T0 + i * 7_919, `session-${i}`)
/** A world one EXP short of chapter `ch`'s gate, then the turn that crosses it. */
function gateInto(ch: number, i = 0) {
  const s = { ...seeded(i), exp: expAt(PART1_GATES[ch - 1]) - 1 }
  return playTurn(s, turnAt(T0 + 60 * MIN), T0 + 60 * MIN, 'sess')
}
const regionIds = (ch: number) => REGIONS[ch - 1].map((r) => r.id)
const BOSS = { 5: 'クラーケン', 6: '炎竜' } as const

describe('chapters 5–6: the gate turn and the 冒険 tab', () => {
  for (const ch of [5, 6] as const) {
    test(`chapter ${ch}: the gate turn opens it with its region's opening, the 冒険 tab names the region and ${BOSS[ch]}`, () => {
      const { state, events } = gateInto(ch)
      expect(events.some((e) => e.k === 'bossDefeated' && e.chapter === ch - 1)).toBe(true)
      expect(events.some((e) => e.k === 'chapterOpened' && e.chapter === ch)).toBe(true)
      const region = regionOf(state, ch).id
      expect(regionIds(ch)).toContain(region)
      expect(state.story.slice(0, 2)).toEqual([...P.REGION_OPENINGS[region]])
      const tab = adventureLines(state, T0 + 61 * MIN, 32).map((l) => l.text)
      expect(tab).toContain(`第 ${ch} 章 ${regionOf(state, ch).name}`)
      expect(tab).toContain(`ボス ${BOSS[ch]}`)
      for (const l of tab) expect(width(l)).toBeLessThanOrEqual(32)
    })
  }

  test('both regions of each chapter come up across worlds, and each has its opening', () => {
    for (const ch of [5, 6]) {
      const seen = new Set<string>()
      for (let i = 0; i < 40; i++) seen.add(regionOf(gateInto(ch, i).state, ch).id)
      expect([...seen].sort()).toEqual([...regionIds(ch)].sort())
      for (const id of regionIds(ch)) expect(storyOf({ k: 'region', chapter: ch, region: id })).toEqual([...P.REGION_OPENINGS[id]])
    }
  })

  test('chapters 7–8 are not wired yet: their openings stay out of 最近', () => {
    for (const id of [...regionIds(7), ...regionIds(8)]) expect(storyOf({ k: 'region', chapter: 7, region: id })).toBeNull()
  })
})

describe('chapters 5–6: foes, the mid-boss and the knock-down', () => {
  test('the road foes and the boss come from lands.ts', () => {
    for (const ch of [5, 6]) for (const id of regionIds(ch)) expect(foesOf(ch)).toEqual(LANDS[id].foes)
    expect(foesOf(5)).toEqual(['crab', 'jellyfish'])
    expect(foesOf(6)).toEqual(['fireball', 'lavaLizard'])
    expect(foesOf(7)).toEqual(foesOf(6)) // the last drawn until chapter 7 is wired
  })

  test('a long turn in chapters 5–6 fells the chapter\'s own foe, named', () => {
    for (const [ch, names] of [[5, ['カニ', 'クラゲ']], [6, ['火の玉', '溶岩トカゲ']]] as const) {
      const s = gateInto(ch).state
      expect(foesOf(ch)).toContain(midFoeOf(s))
      const r = playTurn(s, turnAt(T0 + 2 * 60 * MIN, { durationMs: 150_000 }), T0 + 2 * 60 * MIN, 'sess')
      const mid = r.events.find((e) => e.k === 'midBoss')
      expect(mid && 'foe' in mid ? mid.foe : null).toBe(midFoeOf(s))
      const line = storyOf(mid as any)!.join('')
      expect(names.some((n) => line.includes(`大きな${n}`))).toBe(true)
      expect(line).not.toContain('魔物')
    }
  })

  test('a turn ending in an error knocks him down on the chapter\'s own ground', () => {
    for (const [ch, ground] of [[5, '濡れた岩'], [6, '灰の上']] as const) {
      const r = playTurn(gateInto(ch).state, turnAt(T0 + 2 * 60 * MIN, { reason: 'error', durationMs: 30_000 }), T0 + 2 * 60 * MIN, 'sess')
      const down = r.events.find((e) => e.k === 'down')
      expect(storyOf(down as any)!.join('')).toContain(ground)
    }
  })
})

describe('chapters 5–6: the item decks', () => {
  test('each chapter deals its 4 items (蒼鉄 / 紅鋼, the great sword) before any copy', () => {
    for (const [ch, material] of [[5, '蒼鉄'], [6, '紅鋼']] as const) {
      const s = seeded(3)
      const four = [0, 1, 2, 3].map((n) => itemOf(s.seed, ch, n))
      expect(new Set(four.map((it) => `${it.kind}:${it.rare}`)).size).toBe(4)
      for (const it of four) { expect(it.name).toContain(material); expect(it.dup).toBe(false); expect(it.chapter).toBe(ch) }
      expect(four.filter((it) => it.kind === 'sword').every((it) => it.shape === 'swordGreat')).toBe(true)
      expect(four.filter((it) => it.kind === 'shield').every((it) => it.shape === 'shield')).toBe(true)
      expect(itemOf(s.seed, ch, 4).dup).toBe(true)
    }
  })

  test('a drop in chapter 5 comes from chapter 5\'s deck, and chapter 6 gear is worn over it', () => {
    let s = { ...gateInto(5).state }
    s = { ...s, decks: { ...s.decks, pts: 31 } } // the next finished turn is a drop
    const r = playTurn(s, turnAt(T0 + 2 * 60 * MIN), T0 + 2 * 60 * MIN, 'sess')
    const drop = r.events.find((e) => e.k === 'drop')
    expect(drop && 'item' in drop ? drop.item.chapter : null).toBe(5)
    expect(r.state.decks.items[4]).toBe(1)
    const both = { ...r.state, exp: expAt(PART1_GATES[5]), decks: { ...r.state.decks, items: [...r.state.decks.items.slice(0, 5), 4] } }
    const worn = equipped(both)
    expect([worn.sword?.chapter, worn.shield?.chapter]).toEqual([6, 6])
  })
})

describe('chapters 5–6: the band', () => {
  test('gameView carries the route\'s regions, chapter 1 first', () => {
    const s = gateInto(6).state
    const v = gameView(s, [], null)
    expect(v.regions).toEqual(s.route.map((_, i) => regionOf(s, i + 1).id))
    expect(v.regions?.[4]).toMatch(/^(seacave|coralbay)$/)
    expect(v.regions?.[5]).toMatch(/^(volcano|ashfield)$/)
    expect(gameView(newGame(), [], null).regions).toBeUndefined()
  })

  const frame = (v: ReturnType<typeof gameView>, w = 120, h = 16) => {
    const r = makeScene('quest', w, h)
    let px = new Uint32Array()
    for (let t = 0; t <= 1000; t += 80) px = r({ t, energy: 0, flash: null, game: v })
    return px
  }
  const same = (a: Uint32Array, b: Uint32Array) => a.length === b.length && a.every((x, i) => x === b[i])

  test('each region of chapters 5–6 is a land of its own, and the boss shows in the last fifth', () => {
    const base = gameView(gateInto(5).state, [], null)
    const at = (chapter: number, regions: string[], bossHp = 0.7) => ({ ...base, chapter, bossHp, regions: ['meadow', 'whisperwood', 'snowpass', 'ruins', ...regions] })
    const looks = [at(4, []), at(5, ['seacave']), at(5, ['coralbay']), at(6, ['seacave', 'volcano']), at(6, ['seacave', 'ashfield'])].map((v) => frame(v).join())
    expect(new Set(looks).size).toBe(5)
    for (const [ch, rs] of [[5, ['seacave']], [6, ['coralbay', 'ashfield']]] as const) {
      expect(same(frame(at(ch, [...rs], 0.12)), frame(at(ch, [...rs], 0.25)))).toBe(false)
      expect(frame(at(ch, [...rs], 0.12), 250, 48).length).toBe(250 * 48)
    }
  })
})

describe('chapters 5–6: the demos', () => {
  test('demoRun chapter5 / chapter6: the gate turn into the chapter on a copy, the region named', () => {
    const g = seeded(1)
    for (const ch of [5, 6]) {
      const r = demoRun(g, `chapter${ch}` as 'chapter5', T0)
      expect(r.events.some((e) => e.k === 'chapterOpened' && e.chapter === ch)).toBe(true)
      expect(r.events.some((e) => e.k === 'bossDefeated' && e.chapter === ch - 1)).toBe(true)
      expect(r.note).toMatch(new RegExp(`^第 ${ch} 章 (${REGIONS[ch - 1].map((x) => x.name).join('|')})。`))
      expect(r.note).toContain(P.REGION_OPENINGS[regionOf(r.state, ch).id][0])
    }
    expect(g.exp).toBe(0)
  })

  test('/pixelband game demo chapter5 | chapter6 shows in the pane and never saves', async ($, on) => {
    const db = new Map<string, unknown>([['game', { ...newGame(), exp: 100, toast: false }]])
    const open = new Set<string>()
    on('session.start', ($: any, e: any) => ({ cwd: e.cwd }))
    on('session.root', () => ({ value: '/work' }))
    on('session.id', () => ({ value: 'sess1234abcd' }))
    on('session.surfaces', () => ({ value: ['desktop'] }))
    on('command.register', ($: any, e: any) => ({ value: { command: e.name } }))
    on('ui.invalidate', () => ({ value: undefined }))
    on('ui.blit', () => ({ value: undefined }))
    on('ui.toast', () => ({ value: undefined }))
    on('ui.log', () => ({ value: undefined }))
    on('ui.open', ($: any, e: any) => { open.add(e.id); return { value: { isPlaced: true } } })
    on('ui.close', ($: any, e: any) => { open.delete(e.id); return { value: undefined } })
    on('ui.panes', () => ({ value: [...open].map((id) => ({ id, title: id, isShown: true, isFocused: false, isPlaced: true })) }))
    on('store.get', ($: any, e: any) => ({ value: db.get(e.key) }))
    on('store.set', ($: any, e: any) => { db.set(e.key, structuredClone(e.value)); return { value: undefined } })
    on('store.delete', ($: any, e: any) => { db.delete(e.key); return { value: undefined } })
    on('store.keys', () => ({ value: [...db.keys()] }))
    mock.env(on, { HOME: '/Users/me', TMPDIR: '/tmp' })
    const clock = mock.clock(on, { now: T0 })
    await $.session.start({ surface: 'desktop', isInteractive: false, cwd: '/work' } as any)
    for (const [ch, boss] of [[5, 'クラーケン'], [6, '炎竜']] as const) {
      const r: any = await $.command.run({ command: 'pixelband', args: `game demo chapter${ch}` } as any)
      expect(r?.text).toBeUndefined()
      const pane = await $.ui.mount({
        plugin: 'pixelband', surface: 'desktop', component: 'Pane', requestId: 'pixelband-hero',
        props: { title: '冒険の書', isFocused: true, bodyColumns: 32, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
      } as any)
      const all = [...(await pane.findAll({ type: 'Text' })).map((t: any) => String(t.text)),
        ...(await pane.findAll({ type: 'Svg' })).map((t: any) => String(t.props.alt)),
        ...(await pane.findAll({ type: 'Client' })).flatMap((t: any) => (t.props.props?.alt ?? []).map(String))].join('\n')  // the cards keep their lines in alt
      expect(all).toMatch(/デモ（保存しない）/)
      expect(all).toMatch(new RegExp(`第 ${ch} 章 (${REGIONS[ch - 1].map((x) => x.name).join('|')})[\\s\\S]*ボス ${boss}`))
      await pane.unmount()
    }
    await clock.advance(20_000)
    expect((db.get('game') as GameState).exp).toBe(100)
  })
})

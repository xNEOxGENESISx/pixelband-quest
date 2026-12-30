import { describe, expect, test, tier } from 'claude-code/testing'
import { REGIONS } from '../hooks/journey'
import { LANDS } from '../hooks/lands'
import { compileSprite, SPRITES, type Rgb, type SpriteId } from '../hooks/sprites'
import * as T from '../hooks/texts'
import * as P from '../hooks/texts-part1'

tier('user')

type Def = { kind: string; frames: readonly (readonly string[])[]; variantOf?: string; lives?: string }
const sprite = (id: string) => (SPRITES as Record<string, Def>)[id]
const regionIds = (ch: number) => REGIONS[ch - 1].map((r) => r.id)
const NEW_FOES = ['crab', 'jellyfish', 'fireball', 'lavaLizard', 'wisp', 'swampFrog', 'skeleton', 'armorGhost']
const NEW_BOSSES = ['kraken', 'flameDragon', 'mistWitch', 'demonKing']

// the sprite lint's contrast rule (tools/sprite-sheet.mts), held against each region's own ground and hills
const lum = (c: Rgb) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
const ratio = (a: Rgb, b: Rgb) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
const standsOff = (id: string, ground: Rgb) => {
  const opaque = compileSprite(id as SpriteId, 0).px.filter(Boolean) as Rgb[]
  return opaque.filter((p) => ratio(p, ground) >= 1.5).length / opaque.length >= 0.6
}

const LONGEST: Record<string, string> = { name: 'フィオナ' }
const fill = (s: string) => s.replace(/\{(\w+)\}/g, (_, k: string) => LONGEST[k] ?? `{?${k}}`)
function allLines(): { at: string; text: string }[] {
  const out: { at: string; text: string }[] = []
  const walk = (at: string, v: unknown) => {
    if (typeof v === 'string') out.push({ at, text: v })
    else if (Array.isArray(v)) v.forEach((x, i) => walk(`${at}[${i}]`, x))
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(`${at}.${k}`, x)
  }
  for (const [k, v] of Object.entries(P)) walk(k, v)
  return out
}

describe('lands (part 1)', () => {
  test('every region of chapters 1–8 has a land, in journey.ts order', () => {
    const want = REGIONS.slice(0, 8).flatMap((rs, i) => rs.map((r) => `${r.id}:${i + 1}`))
    expect(Object.entries(LANDS).map(([id, l]) => `${id}:${l.chapter}`)).toEqual(want)
  })

  test('colours are RGB triples, and every prop, foe and boss is a sprite of that kind', () => {
    const rgb = (c: Rgb) => c.length === 3 && c.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)
    for (const [id, l] of Object.entries(LANDS)) {
      for (const [k, c] of Object.entries(l.colors)) expect([id, k, rgb(c)]).toEqual([id, k, true])
      for (const p of l.props) expect([id, p.id, sprite(p.id)?.kind, p.per100 > 0]).toEqual([id, p.id, 'prop', true])
      for (const f of l.foes) expect([id, f, sprite(f)?.kind]).toEqual([id, f, 'foe'])
      if (l.boss) expect([id, l.boss, sprite(l.boss)?.kind]).toEqual([id, l.boss, 'boss'])
      expect([id, l.props.length >= 1 && l.props.length <= 3]).toEqual([id, true])
    }
  })

  test('chapters 3–8: two foes and a boss, the same in both regions; 5–8 use the new sprites', () => {
    for (let ch = 3; ch <= 8; ch++) {
      const [a, b] = regionIds(ch).map((id) => LANDS[id])
      expect([ch, a.foes.length, a.boss !== undefined]).toEqual([ch, 2, true])
      expect([ch, b.foes, b.boss]).toEqual([ch, a.foes, a.boss])
    }
    const used = [5, 6, 7, 8].flatMap((ch) => [...LANDS[regionIds(ch)[0]].foes, LANDS[regionIds(ch)[0]].boss])
    expect([...used].sort()).toEqual([...NEW_FOES, ...NEW_BOSSES].sort())
  })

  test('every foe, boss and prop stands off its own region: the ground (fliers: the low sky), and from chapter 5 the far hills', () => {
    for (const [id, l] of Object.entries(LANDS)) {
      for (const s of [...l.foes, ...(l.boss ? [l.boss] : []), ...l.props.map((p) => p.id)]) {
        const near = sprite(s).lives === 'air' ? l.colors.sky1 : l.colors.grass
        expect([id, s, 'near', standsOff(s, near)]).toEqual([id, s, 'near', true])
        // chapters 1–4's hills are scenes.ts's (W2-c): the scorpion is too dark for the ruins' hills, flagged there
        if (l.chapter >= 5) expect([id, s, 'hills', standsOff(s, l.colors.mount)]).toEqual([id, s, 'hills', true])
      }
    }
  })

  test('the mist thickens toward the moor, and the omens come in their chapters (STORY §1)', () => {
    const most = (ch: number) => Math.max(...regionIds(ch).map((id) => LANDS[id].mist))
    for (let ch = 2; ch <= 7; ch++) expect([ch, most(ch) >= most(ch - 1)]).toEqual([ch, true])
    for (const [id, l] of Object.entries(LANDS)) {
      expect([id, l.mist >= 0 && l.mist <= 1]).toEqual([id, true])
      expect([id, l.omens.includes('townLights')]).toEqual([id, l.chapter === 1])
      expect([id, l.omens.includes('squareStars')]).toEqual([id, l.chapter >= 4])
      expect([id, l.omens.includes('cursorBlink')]).toEqual([id, l.chapter === 8])
    }
  })
})

describe('sprites (chapters 5–8)', () => {
  test('foes are 3–6 px a side with two frames; the wisp is of the fireball family', () => {
    for (const id of NEW_FOES) {
      const c = compileSprite(id as SpriteId, 0)
      expect([id, c.w >= 3 && c.w <= 6 && c.h >= 3 && c.h <= 6, sprite(id).frames.length]).toEqual([id, true, 2])
    }
    expect(sprite('wisp').variantOf).toBe('fireball')
  })

  test('bosses are 10–13 px tall: two frames and a fall that lies low', () => {
    for (const id of NEW_BOSSES) {
      const frames = sprite(id).frames, c = compileSprite(id as SpriteId, 0)
      expect([id, c.h >= 10 && c.h <= 13, frames.length]).toEqual([id, true, 3])
      const fall = frames[2], top = fall.findIndex((r) => r.replace(/\./g, '') !== '')
      expect([id, top >= Math.floor(fall.length / 2)]).toEqual([id, true])
    }
  })
})

describe('texts (chapters 5–8 and the end of part 1)', () => {
  test('every line is at most 40 characters once filled, uses only {name}, and never names Claude', () => {
    for (const { at, text } of allLines()) {
      const filled = fill(text)
      expect({ at, unknown: filled.includes('{?') }).toEqual({ at, unknown: false })
      expect({ at, long: [...filled].length > 40 }).toEqual({ at, long: false })
      expect({ at, claude: text.includes('Claude') }).toEqual({ at, claude: false })
    }
  })

  test('part 1 stays fantasy: no development or office words (the omens are only hinted)', () => {
    const words = ['バグ', 'コード', 'エラー', 'サーバ', 'デプロイ', 'オフィス', '会議', '締切', '残業', '出社', 'タスク', 'パソコン', 'ノート PC', '画面', 'カーソル']
    for (const { at, text } of allLines()) for (const w of words) expect({ at, w, found: text.includes(w) }).toEqual({ at, w, found: false })
  })

  test('every entry is one or two lines', () => {
    const tables = [P.REGION_OPENINGS, P.BOSS_APPEARS, P.BOSS_FALLS, P.KNOCKDOWN, P.PART1_ENDING.byRegion, P.PART1_ENDING.byCompanion]
    const entries = [...tables.flatMap((t) => Object.values(t)), ...P.PART1_ENDING.beats, P.PART1_ENDING.closing, ...Object.values(P.TRAVELLER_LINES).flat()]
    for (const lines of entries) expect(lines.length >= 1 && lines.length <= 2).toBe(true)
  })

  test('the tables cover chapters 5–8: regions, foes, bosses, knock-downs and travellers', () => {
    const regions = [5, 6, 7, 8].flatMap(regionIds)
    expect(Object.keys(P.REGION_OPENINGS).sort()).toEqual([...regions].sort())
    expect(Object.keys(P.FOE_NAMES).sort()).toEqual([...NEW_FOES, ...NEW_BOSSES].sort())
    for (const id of Object.keys(P.FOE_NAMES)) expect([id, ['foe', 'boss'].includes(sprite(id)?.kind)]).toEqual([id, true])
    expect(Object.keys(P.BOSS_APPEARS).sort()).toEqual([...NEW_BOSSES].sort())
    expect(Object.keys(P.BOSS_FALLS).sort()).toEqual([...NEW_BOSSES].sort())
    expect(Object.keys(P.KNOCKDOWN).sort()).toEqual(['5', '6', '7', '8'])
    for (const ch of [5, 6, 7, 8]) expect([ch, P.TRAVELLER_LINES[ch]?.length]).toEqual([ch, 3])
  })

  test('the ending has a line for each chapter 8 region and each possible first companion', () => {
    expect(Object.keys(P.PART1_ENDING.byRegion).sort()).toEqual([...regionIds(8)].sort())
    expect(Object.keys(P.PART1_ENDING.byCompanion).sort()).toEqual(['mage', 'priest', 'warrior'])
    expect(P.PART1_ENDING.beats.length).toBe(3)
  })

  test('no key clashes with texts.ts, so the tables merge as they are', () => {
    const clash = (a: object, b: object) => Object.keys(a).filter((k) => k in b)
    expect(clash(P.REGION_OPENINGS, T.REGION_OPENINGS)).toEqual([])
    expect(clash(P.FOE_NAMES, T.FOE_NAMES)).toEqual([])
    expect(clash(P.BOSS_APPEARS, T.BOSS_APPEARS)).toEqual([])
    expect(clash(P.KNOCKDOWN, T.KNOCKDOWN)).toEqual([])
  })
})

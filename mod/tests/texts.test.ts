import { describe, expect, test, tier } from 'claude-code/testing'
import { SPRITES } from '../hooks/sprites'
import * as T from '../hooks/texts'

tier('user')

// the longest thing each slot can hold (journey.ts names and classes; texts.ts foes and item parts)
const LONGEST: Record<string, string> = {
  name: 'フィオナ', cls: '魔法使い', foe: '砂のゴーレム', noun: '小盾', days: '365',
  item: `木漏れ日の${'霧銀'}${'大剣'}`,
}
const fill = (s: string) => s.replace(/\{(\w+)\}/g, (_, k: string) => LONGEST[k] ?? `{?${k}}`)
const sprite = (id: string) => (SPRITES as Record<string, { kind: string; variantOf?: string }>)[id]

/** Every line the tables hold, with where it came from. */
function allLines(): { at: string; text: string }[] {
  const out: { at: string; text: string }[] = []
  const walk = (at: string, v: unknown) => {
    if (typeof v === 'string') out.push({ at, text: v })
    else if (Array.isArray(v)) v.forEach((x, i) => walk(`${at}[${i}]`, x))
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(`${at}.${k}`, x)
  }
  for (const [k, v] of Object.entries(T)) walk(k, v)
  return out
}

describe('texts', () => {
  test('every line is at most 40 characters once its slots are filled, and uses only known slots', () => {
    for (const { at, text } of allLines()) {
      const filled = fill(text)
      expect({ at, unknown: filled.includes('{?') }).toEqual({ at, unknown: false })
      expect({ at, long: [...filled].length > 40 }).toEqual({ at, long: false })
    }
  })

  test('every entry is one or two lines', () => {
    const tables = [T.REGION_OPENINGS, T.BOSS_APPEARS, T.BOSS_FALLS, T.COMPANION_JOINS, T.ITEM_FOUND, T.KNOCKDOWN, T.RECOVERY]
    for (const t of tables) for (const lines of Object.values(t)) expect(lines.length >= 1 && lines.length <= 2).toBe(true)
    for (const lines of [T.MIDBOSS_APPEARS, T.MIDBOSS_FALLS, T.START_PANE.intro]) expect(lines.length <= 2).toBe(true)
  })

  test('「Claude」 appears only on the first-run pane', () => {
    const named = allLines().filter((l) => l.text.includes('Claude')).map((l) => l.at)
    expect(named.every((at) => at.startsWith('START_PANE'))).toBe(true)
  })

  test('the tables cover chapters 3–4 and the three first companions', () => {
    expect(Object.keys(T.REGION_OPENINGS).sort()).toEqual(['icelake', 'oasis', 'ruins', 'snowpass'])
    expect(Object.keys(T.COMPANION_JOINS).sort()).toEqual(['mage', 'priest', 'warrior'])
    expect(Object.keys(T.KNOCKDOWN).sort()).toEqual(['1', '2', '3', '4'])
    expect(Object.keys(T.RECOVERY).sort()).toEqual(['alone', 'mage', 'priest', 'warrior'])
    expect(T.ITEM_PARTS.materials.length).toBe(8)
  })

  test('names point at sprites that exist: foes and bosses, and a noun for every common gear shape', () => {
    for (const id of Object.keys(T.FOE_NAMES)) expect([id, ['foe', 'boss'].includes(sprite(id)?.kind)]).toEqual([id, true])
    for (const id of Object.keys(T.BOSS_APPEARS)) expect([id, sprite(id)?.kind, id in T.BOSS_FALLS]).toEqual([id, 'boss', true])
    const shapes = Object.keys(SPRITES).filter((id) => sprite(id).kind === 'gear' && !sprite(id).variantOf).sort()
    expect(Object.keys(T.ITEM_PARTS.nouns).sort()).toEqual(shapes)
  })
})

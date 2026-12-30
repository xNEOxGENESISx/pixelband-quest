import { describe, expect, test, tier } from 'claude-code/testing'
import { achCards, adventureCards, width, type CardsProps, type Row } from '../hooks/cards'
import { expAt, newGame, PART1_GATES, PART2_LEVEL, type GameState } from '../hooks/game'
import { adventureModel, CHAPTERS } from '../hooks/hero'
import { ensureWorld } from '../hooks/journey'
import { MEDAL_NAMES, type AchModel } from '../hooks/panel-svg'

tier('user')

const T0 = Date.UTC(2026, 9, 22, 1, 0)
/** The desktop pane's narrowest dock, the one people see, and a wide one. */
const COLS = [32, 60]

const lineWidth = (r: Extract<Row, { t: 'line' }>) => {
  const w = (xs: { text: string }[]) => xs.reduce((n, s) => n + width(s.text), 0)
  return w(r.left) + (r.right?.length ? 1 + w(r.right) : 0) // the Client leaves a cell between left and right
}
/** Every row that needs more cells than it has (the Client would cut it, or let it run over its neighbour). */
function overflows(p: CardsProps): string[] {
  const bad: string[] = []
  const check = (r: Row, room: number) => {
    if (r.t === 'line') { if (lineWidth(r) > room) bad.push(`${[...r.left, ...(r.right ?? [])].map((s) => s.text).join('|')}: ${lineWidth(r)} > ${room}`) }
    else if (r.t === 'bar' || r.t === 'rule' || r.t === 'tiles') { if (r.w > room) bad.push(`${r.t}: ${r.w} > ${room}`) }
    else if (r.t === 'pixels') { const w = Math.max(0, ...r.rows.map((runs) => runs.reduce((n, x) => n + x[0], 0))); if (w > room) bad.push(`pixels: ${w} > ${room}`) }
    else if (r.t === 'cols') {
      const fixed = r.parts.reduce((n, x) => n + (x.w ?? 0), 0) + r.parts.length - 1
      r.parts.forEach((x) => x.rows.forEach((y) => check(y, x.w ?? room - fixed)))
    }
  }
  for (const b of p.blocks) if (b.t === 'card') b.rows.forEach((r) => check(r, p.cols - 6)) // border 1 + padding 2, each side
  return bad
}
const texts = (rows: Row[]): string[] => rows.flatMap((r) => (r.t === 'line' ? [...r.left, ...(r.right ?? [])].map((s) => s.text) : r.t === 'cols' ? r.parts.flatMap((x) => texts(x.rows)) : []))
const at = (exp: number): GameState => ensureWorld({ ...newGame(), exp }, T0, 'cards')

describe('cards: nothing is cut', () => {
  for (const cols of COLS) {
    test(`冒険 at ${cols} columns: every chapter shows its boss's whole name and HP`, async () => {
      CHAPTERS.forEach((ch, i) => {
        for (const exp of [expAt(PART1_GATES[i]), expAt(PART1_GATES[i + 1] ?? PART2_LEVEL) - 1]) { // full HP, then almost none
          const p = adventureCards(adventureModel(at(exp), T0, false, true, { w: cols - 6, h: 16 }), cols)
          expect(overflows(p)).toEqual([])
          const card = p.blocks.find((b) => b.t === 'card' && b.key === 'chapter')
          expect(texts(card?.t === 'card' ? card.rows : [])).toContain(ch.boss)
        }
      })
    })

    test(`実績 at ${cols} columns: all five medals, two-digit counts`, async () => {
      const m: AchModel = { theme: 'moonlit', done: 100, open: 100, medals: [24, 23, 22, 21, 10], specials: { done: 10, open: 10 }, goals: [] } as AchModel
      const p = achCards(m, cols)
      expect(overflows(p)).toEqual([])
      const all = p.blocks.flatMap((b) => (b.t === 'card' ? texts(b.rows) : [])).join('')
      MEDAL_NAMES.forEach((name, i) => expect(all).toContain(`${name} ${m.medals[i]}`))
    })
  }
})

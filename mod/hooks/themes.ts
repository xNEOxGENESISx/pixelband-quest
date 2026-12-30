/**
 * The 冒険の書's two looks (docs/design-system/): 月夜 (DS02 Moonlit Chronicle, dark, the default) and 手帳
 * (DS01 Wanderer's Journal, light parchment). Data only: no `$`. The pane can't pick a font, so a theme is
 * colours on the pane's Box and Text, and the bar glyphs.
 */

export type ThemeId = 'moonlit' | 'journal'

export type Theme = {
  id: ThemeId
  /** The name the 設定 tab shows. */
  name: string
  // Text on the pane itself: the pane has no ground of its own (the app's shows through), so these follow the
  // person's theme (theme keys), and only the accent is the look's.
  /** Main text. */
  text: string
  /** Secondary text, in place of the terminal's dim. */
  sub: string
  /** Headings and the Lv line. */
  accent: string
  /** A bar's filled part, and its empty track. */
  fill: string
  track: string
  /** A boss's HP bar. */
  hp: string
  /** Good news (休息 ×2 is on). */
  good: string
  /** A problem the player should see (a paused game, a save not written yet). */
  warn: string
  // A card (the 設定 tab's sections): its own ground, so its text takes the look's colours.
  card: string
  line: string
  cardText: string
  cardSub: string
  cardAccent: string
}

export const THEMES: Record<ThemeId, Theme> = {
  moonlit: {
    id: 'moonlit', name: '月夜',
    text: 'text', sub: 'inactive', accent: '#E7C680',
    fill: '#E7C680', track: '#2A3550', hp: '#F87171', good: '#6FCF7A', warn: '#F87171',
    card: '#131B2E', line: '#2A3550', cardText: '#F8F1D9', cardSub: '#9CA3B8', cardAccent: '#E7C680',
  },
  journal: {
    id: 'journal', name: '手帳',
    text: 'text', sub: 'inactive', accent: '#D9A73A',
    fill: '#D4A017', track: '#C9B48C', hp: '#C4453C', good: '#6B8F3E', warn: '#E0645A',
    card: '#F4E6C8', line: '#B89968', cardText: '#2C2418', cardSub: '#5E4F3C', cardAccent: '#7A4F0E',
  },
}

/** The saved choice as a theme: `ui.journal` true is the parchment journal, else the moonlit night. */
export const themeOf = (journal: boolean): Theme => (journal ? THEMES.journal : THEMES.moonlit)

/** A bar's glyphs: the filled part and the track (one column each). */
export const FILL = '━'
export const TRACK = '─'

/**
 * Splits a line that holds a bar into its parts, so the pane can colour the fill and the track apart:
 * the text before it, the filled and empty runs, and the text after. Null when the line has no bar
 * (fewer than 4 bar glyphs in a row).
 */
export function splitBar(line: string): { head: string; fill: string; track: string; tail: string } | null {
  const m = /^(.*?)([━─]{4,})(.*)$/u.exec(line)
  if (!m) return null
  const run = /^(━*)(─*)$/u.exec(m[2])
  if (!run) return null
  return { head: m[1], fill: run[1], track: run[2], tail: m[3] }
}

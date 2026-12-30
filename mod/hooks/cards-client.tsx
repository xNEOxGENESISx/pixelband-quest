// The 冒険の書's cards on the desktop (cards.ts builds them). The surface keeps this instance across the pane's redraws,
// so nothing reloads: an Svg image reloaded on every redraw, and a focused pane redraws on its own, which flickered
// (PLAN 29). The motion runs here: once each time the cards change, bars fill and numbers count up; and while the pane
// is open the scene's camp fire and stars step through a few frames.

import type { ClientModule, ClientSurface, JsonValue } from 'claude-code'
import type { Block, CardsProps, PixelRow, Row, Span } from './cards.ts'

type State = { sig: string; k: number; f: number }
type Elements = ClientSurface<State>['elements']

const TICK_MS = 40
const PLAY_MS = 800
/** The scene's frame every this many ticks (≈ 3 frames a second: a slow, calm flicker). */
const FRAME_TICKS = 8
const ease = (p: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, p)), 3)

const parse = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16))
const isHex = (s: string) => /^#[0-9a-fA-F]{6}$/.test(s)
function mix(a: string, b: string, k: number): string {
  if (!isHex(a) || !isHex(b)) return a
  const x = parse(a), y = parse(b)
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('')
}

function spans(els: Elements, list: readonly Span[], p: number) {
  const { Text } = els
  return list.map((s, i) => {
    const text = s.n === undefined || p >= 1 ? s.text : s.text.replace(/\d[\d,]*/, Math.floor(s.n * p).toLocaleString('en-US'))
    return <Text key={`s${i}`} color={s.color} bold={s.bold} {...(s.bg ? { backgroundColor: s.bg } : {})}>{text}</Text>
  })
}

function pixels(els: Elements, key: string, rows: readonly PixelRow[]) {
  const { Box, Text } = els
  return (
    <Box key={key} flexDirection="column" flexShrink={0}>
      {rows.map((runs, y) => (
        <Box key={`p${y}`} flexDirection="row" height={1}>
          {runs.map(([n, top, bottom], i) =>
            top === bottom
              ? <Box key={`r${i}`} width={n} height={1} flexShrink={0} {...(top ? { backgroundColor: top } : {})} />
              : (
                <Box key={`r${i}`} width={n} height={1} flexShrink={0} overflow="hidden" {...(bottom ? { backgroundColor: bottom } : {})}>
                  <Text wrap="wrap" {...(top ? { color: top } : {})}>{top ? '▀'.repeat(n + 2) : ' '.repeat(n)}</Text>
                </Box>
              ))}
        </Box>
      ))}
    </Box>
  )
}

/**
 * `n` cells of one glyph, exactly `n` wide and one row tall. The app's font draws block glyphs a little wider than a
 * cell, so a run as long as its box wrapped onto a second row (every bar drew two rows, PLAN 32), and a truncated one
 * ends in an ellipsis. The box clips instead: the glyphs wrap out of sight and never show a "…".
 */
function clip(els: Elements, key: string, n: number, glyph: string, color: string) {
  const { Box, Text } = els
  return (
    <Box key={key} width={n} height={1} flexShrink={0} overflow="hidden">
      <Text wrap="wrap" color={color}>{glyph.repeat(n + 2)}</Text>
    </Box>
  )
}

/**
 * A bar half a row tall (a lower half block per cell, the way the scene's pixels are drawn, which the app draws true):
 * the fill in one colour, the track in another, on the card's own ground. While it fills, its leading cell is lit.
 */
function bar(els: Elements, key: string, r: Extract<Row, { t: 'bar' }>, p: number) {
  const { Box, Text } = els
  const f = r.max > 0 ? Math.max(0, Math.min(1, r.value / r.max)) : 0
  const fw = Math.min(r.w, Math.round(r.w * f * p))
  const lit = p < 1 && fw > 0
  const full = fw - (lit ? 1 : 0)
  return (
    <Box key={key} flexDirection="row" height={1} overflow="hidden">
      {full > 0 ? clip(els, 'f', full, '▄', r.to) : null}
      {lit ? clip(els, 'l', 1, '▄', mix(r.to, '#ffffff', 0.5)) : null}
      {r.w - fw > 0 ? clip(els, 't', r.w - fw, '▄', r.track) : null}
    </Box>
  )
}

function row(els: Elements, key: string, r: Row, p: number, f: number): any {
  const { Box, Text } = els
  if (r.t === 'gap') return <Box key={key} height={1} />
  if (r.t === 'badge') return <Box key={key} width={3} height={2} flexShrink={0} backgroundColor={r.bg} justifyContent="center" alignItems="center"><Text bold color={r.color}>{r.mark}</Text></Box>
  if (r.t === 'pixels') return pixels(els, key, r.frames && r.frames.length ? r.frames[f % r.frames.length] : r.rows)
  if (r.t === 'bar') return bar(els, key, r, p)
  if (r.t === 'rule') return <Box key={key} height={1} overflow="hidden"><Text color={r.color} wrap="wrap">{'┈'.repeat(r.w + 2)}</Text></Box>
  if (r.t === 'line') {
    return (
      <Box key={key} flexDirection="row" columnGap={1}>
        <Box flexGrow={1} flexShrink={1}><Text wrap="truncate-end">{spans(els, r.left, p)}</Text></Box>
        {r.right ? <Box flexShrink={0}><Text wrap="truncate-end">{spans(els, r.right, p)}</Text></Box> : null}
      </Box>
    )
  }
  if (r.t === 'tiles') {
    const tw = Math.floor((r.w - 1) / 2)
    const pairs: (typeof r.items)[] = []
    for (let i = 0; i < r.items.length; i += 2) pairs.push(r.items.slice(i, i + 2))
    return (
      <Box key={key} flexDirection="column">
        {pairs.map((pair, i) => (
          <Box key={`t${i}`} flexDirection="row" columnGap={1}>
            {pair.map((it, j) => (
              <Box key={`t${i}-${j}`} width={tw} flexShrink={0} borderStyle="round" borderColor={it.on ? r.on : r.off} {...(it.on ? { backgroundColor: r.ground } : {})}>
                <Text wrap="truncate-end" color={it.on ? r.on : r.off} bold={it.on}>{it.text}</Text>
              </Box>
            ))}
          </Box>
        ))}
      </Box>
    )
  }
  return (
    <Box key={key} flexDirection="row" columnGap={1}>
      {r.parts.map((part, i) => (
        <Box key={`c${i}`} flexDirection="column" {...(part.w ? { width: part.w, flexShrink: 0 } : { flexGrow: 1, flexShrink: 1 })}>
          {part.rows.map((x, j) => row(els, `c${i}-${j}`, x, p, f))}
        </Box>
      ))}
    </Box>
  )
}

function block(els: Elements, b: Block, i: number, p: number, f: number) {
  const { Box, Text } = els
  if (b.t === 'heading') {
    // The title never shrinks (a squeezed Text wraps a character a line, which drew the headings downwards); the
    // hairline takes what is left and stops at a diamond, as DS02's section rule does.
    const rule = Math.max(0, b.w - 6 - [...b.text].reduce((n, ch) => n + (/[ -~]/.test(ch) ? 1 : 2), 0))
    return (
      <Box key={`h${i}`} flexDirection="row" marginTop={1} paddingX={1}>
        <Box flexShrink={0}><Text wrap="truncate-end"><Text bold color={b.color}>{`${b.mark} ${b.text} `}</Text></Text></Box>
        <Box flexGrow={1} flexShrink={1} height={1} overflow="hidden"><Text color={b.rule} wrap="wrap">{'─'.repeat(rule + 2)}</Text></Box>
        <Box flexShrink={0}><Text color={b.rule}>◆</Text></Box>
      </Box>
    )
  }
  return (
    <Box key={b.key} flexDirection="column" borderStyle={b.style} borderColor={b.border} backgroundColor={b.bg} paddingX={2}>
      {b.rows.map((r, j) => row(els, `${b.key}-${j}`, r, p, f))}
    </Box>
  )
}

/** Per instance: whether its newest cards have a moving scene (read by its clock). */
const moving = new WeakMap<ClientSurface<State>, boolean>()
const hasFrames = (c: CardsProps) => c.blocks.some((b) => b.t === 'card' && b.rows.some((r) => r.t === 'pixels' && (r.frames?.length ?? 0) > 1))

const Cards: ClientModule<JsonValue, State> = (props, surface) => {
  const c = props as unknown as CardsProps
  if (surface.state === undefined) {
    surface.setState({ sig: c.sig, k: 0, f: 0 })
    // One clock: the opening motion for its 0.8 s, then (only when the cards have a moving scene) a frame every
    // FRAME_TICKS ticks; with neither, it does nothing.
    let tick = 0
    surface.every(TICK_MS, () => {
      const s = surface.state
      if (!s) return
      tick++
      const playing = s.k * TICK_MS < PLAY_MS
      const step = moving.get(surface) === true && tick % FRAME_TICKS === 0
      if (!playing && !step) return
      surface.setState({ ...s, k: playing ? s.k + 1 : s.k, f: step ? s.f + 1 : s.f })
    })
  } else if (surface.state.sig !== c.sig) {
    surface.setState({ ...surface.state, sig: c.sig, k: 0 }) // new content: play the opening once more
  }
  moving.set(surface, hasFrames(c))
  const st = surface.state
  const k = st?.sig === c.sig ? st.k : 0
  const p = ease((k * TICK_MS) / PLAY_MS)
  const { Box } = surface.elements
  return <Box flexDirection="column" rowGap={1}>{c.blocks.map((b, i) => block(surface.elements, b, i, p, st?.f ?? 0))}</Box>
}

export default Cards

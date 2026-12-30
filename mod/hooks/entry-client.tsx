// The band's 冒険の書 entry on graphical surfaces. The surface keeps this instance across the band's redraws (pixelband
// redraws the band several times a second), so a click is answered here and posted to the hooks module, which opens
// or closes the pane. A Button the hooks module drew would be named by a handle the next redraw retires.

import type { ClientModule, JsonValue } from 'claude-code'

type Props = { label: string; key: string }

const EntryButton: ClientModule<JsonValue> = (props, surface) => {
  const p = props as unknown as Props
  const { Button } = surface.elements
  // Its own key, not the hooks module's entry key: under that key the press also reached the module's ui.press hook, and
  // one click toggled the pane twice (open, then close) — probe run 4.
  return <Button key={p.key} label={p.label} onPress={() => surface.post({ kind: 'toggle' })} />
}

export default EntryButton

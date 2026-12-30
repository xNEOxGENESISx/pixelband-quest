# pixelband

**Pixel art above your Claude Code prompt that reacts while Claude works: your own image, or an animated scene.**

![pixelband: animated pixel-art scenes above the prompt. A spark between Michelangelo's two hands blazes while Claude works and floods out in a ring of light when it finishes; rain on a city gets heavier and lightning strikes; stars go to warp speed; the aurora brightens; the fire climbs](docs/demo.gif)

<sub>The scenes are pixelband's own output, rendered frame by frame. The prompt box and labels around it are a mock-up, and a real terminal will look slightly different depending on your font.</sub>

I spend a lot of hours in Claude Code, and it looks the same for everyone. So I wanted to make mine
*mine*: a picture of my choosing sitting right above the prompt, one that actually knows what's
going on. It shimmers while Claude is working, sparkles when a turn finishes, and glitches when
something errors. It's a small thing, but it makes the terminal feel like your own space.

## Try it

pixelband is a [Claude Code mod](https://code.claude.com/docs/en/plugins/mods/overview). Mods need
Claude Code 2.1.287 or later (`claude update`). Install it from your shell:

```bash
claude plugin marketplace add furqan-khan07/pixelband
claude plugin install pixelband@pixelband
```

or from inside a Claude Code session:

```
/plugin marketplace add furqan-khan07/pixelband
/plugin install pixelband@pixelband
```

Run `/reload-plugins` if a session was already open. It works in the `claude` command in a
terminal (including VS Code's, Cursor's and JetBrains' built-in terminals) and in the Code tab of
the Claude desktop app.

Then, inside Claude Code, type `/pixelband` to open the menu. Pick a scene, or drag an image into
the menu's image field (your newest downloads and screenshots are listed there too), and choose a
style, size and crop. Every change shows in the band straight away, and **Undo changes** puts it
all back.

If the menu doesn't respond to keys, press **ctrl+x** then **tab** to give it the keyboard. Tab and
the arrow keys move around it; Enter picks.

Or skip the menu:

```
/pixelband scene city
/pixelband set ~/Pictures/cat.jpg
```

Once mods ship properly, the flag won't be needed.

## Commands

| | |
|---|---|
| `/pixelband` | open the menu |
| `/pixelband scene <name>` | an animated scene: `creation`, `city` (rain on a city at night), `space`, `aurora`, `fire`, `matrix`, `aquarium`, `sakura` (cherry blossom by moonlight), `yozakura` (under lanterns), `yuzakura` (at sunset), `hanami` (on a spring day), `harusame` (in spring rain), `quest` (a hero, a campfire and slimes) or `lofi` (a rainy night desk and a cat) |
| `/pixelband set <image>` | use an image: PNG, JPEG, HEIC (iPhone photos), WebP and more. **Animated GIFs play**, looping, with their own timing |
| `/pixelband set <image> --here` | use it for **this project only**, so each repo gets its own banner |
| `/pixelband style <name>` | `original`, `gameboy`, `pico8`, `mono` or `sepia` |
| `/pixelband move <up\|down\|left\|right> [steps]` | aim the crop at the part of the picture you want |
| `/pixelband zoom <in\|out\|reset>` | zoom the crop in, up to 4x |
| `/pixelband layout <auto\|banner\|fit>` | `banner` fills the whole width with a crop; `fit` shows the whole image, centred. `auto` picks `fit` for logos and sprites with see-through backgrounds |
| `/pixelband size <rows\|auto>` | how tall the band is, 2 to 24 rows (two pixels per row). `auto`, the default, is about a quarter of the terminal |
| `/pixelband working <slim\|hide\|full>` | what the band does while Claude works: shrink to a 3-row strip, hide, or stay full size (the default) |
| `/pixelband colors <n>` | palette size for the `original` style, 2 to 32. Fewer colours reads more like pixel art |
| `/pixelband pixels <standard\|fine>` | `fine` puts four pixels in each character instead of two: sharper, and the right shape if pixels look wide (fonts with tight line spacing, like some macOS Terminal profiles). Saved per terminal app, since it depends on the font |
| `/pixelband colormode <auto\|full\|256>` | full colour, or the 256 colours older terminals show; `auto` detects macOS Terminal |
| `/pixelband animate on\|off` | pause a scene or GIF (it still reacts to Claude) |
| `/pixelband on` / `off` | show or hide it |
| `/pixelband clear [--here]` | forget the image |
| `/pixelband demo <mood>` | play `working`, `done`, `error` or `intro` on demand (good for screenshots) |
| `/pixelband game` | open or close the 冒険の書 (pixelband クエスト); the 「冒険の書 ▸」 button above the band (`b` in the terminal) does the same |
| `/pixelband game demo <levelup\|boss\|day\|join\|drop\|chapter3\|chapter4\|midboss\|down\|unlock>` | fast-forward a copy of your progress in the 冒険の書 (the quest band plays it too); nothing is saved |
| `/pixelband game demo prologue` | play the quest band's prologue again (it plays by itself once on a new game), its lines in the 冒険の書 |
| `/pixelband game toast on\|off` | level-up toasts. Off unless chosen: the first-run pane 「冒険をはじめる」 asks once (closing it is off), or the `levelUpToast` install option; this command wins over both |
| `/pixelband game reset` | start again from Lv 1, after a confirm in the 冒険の書 |
| 冒険の書 › 設定 | the entry above the band, the HUD (Lv / EXP while the entry is hidden), level-up toasts, pause the game, open the `/pixelband` menu, reset (with a confirm); shown for every session. 世界 says whether you play the real world or the test one (and begins the real world). 状態 says when the game paused itself after 3 errors in a session, or a save waits to be retried |

## pixelband クエスト (v0.7.0「旅立ち」)

**日本語** — いつもの Claude Code の作業が、そのまま小さな冒険になる放置 RPG です。メインのターンを終えるたびに勇者が EXP を得て、
Lv が上がり、章のボスを倒し、仲間と剣・盾が増えていきます。`quest` シーンのバンドに勇者が描かれ、バンドの上の「冒険の書 ▸」
（または `/pixelband game`）で冒険・実績・設定のタブが開きます。
- **トークンを使いません。** モデルへの呼び出しも会話への書き込みもなく、使ったトークンの量で得をすることもありません。進み方は誰でも同じです
  （1 日の目安 600 EXP、超えた分は 1/4）。
- 第 1 部「霧の王国」の 1〜4 章、仲間 3 人、宝箱の装備、中ボス、実績 56 個。複数のセッションを同時に使っても記録は合わせて数えます。
- α・β の間に遊んだ記録は**テスト用の世界**です。v0.7.0 で最初に開くと冒険の書が「本番の世界を始める（テストの記録は消える）」か
  「テストの世界を続ける」かを聞きます。押すまで何も変わりません。バナーの画像と pixelband の設定は残ります。

**English** — An idle RPG grown from your ordinary Claude Code work. Each main turn you finish gives the hero EXP: he levels up, beats
chapter bosses and gathers companions and gear, drawn in the `quest` band. 「冒険の書 ▸」 above the band (or `/pixelband game`) opens his
book: adventure, achievements and settings. It costs **zero tokens** (no model calls, nothing added to the conversation), token volume
is never rewarded, and progress is the same for everyone. v0.7.0 has part 1 chapters 1–4. A record from the α/β test builds is a
test world: on first open the book asks whether to start the real world (the test record is erased) or keep the test world; nothing
changes until you press one, and your banner images and pixelband settings stay. The game's text is Japanese only.

## Staying out of the way

The band keeps one height whether Claude is working or not, so nothing jumps when a turn starts.
`/pixelband working slim` slides it down to a 3-row strip during turns (the effects still play in
the strip) and grows it back when the turn finishes; `/pixelband working hide` hides it instead. Claude Code
also lets you collapse the band any time with its `[-]` mark or ctrl+x ctrl+a.

## Scenes

Each scene is drawn from code, not a video, and reacts to what Claude is doing:

| scene | idle | while Claude works | when it finishes |
|---|---|---|---|
| `creation` | Michelangelo's hands, a spark glowing in the gap between the fingertips | the room dims and the spark blazes and crackles | light floods out in a ring |
| `city` | rain, windows switching on and off, flickering neon, a wet street | the rain gets heavier | lightning |
| `space` | stars drifting past a ringed planet | warp speed | a hyperspace flash |
| `aurora` | northern lights over mountains and pines | brighter, faster curtains | a bright pulse |
| `fire` | low flames over your terminal's own background | the flames climb | a burst of embers |
| `matrix` | green code raining down | it pours | a bright scan sweeps down |
| `aquarium` | fish, bubbles and swaying weed | the fish dart about and the bubbles pick up | a burst of bubbles |
| `sakura` | a cherry tree in bloom, Fuji and a moonlit pond, petals drifting down; now and then a breeze, a cloud over the moon, a shooting star | the wind rises and builds into a gale: petals streak, gusts sweep through, clouds race, petals gather into rafts on the pond | a gust tears a cloud of petals off the tree |
| `yozakura` | the same tree on a moonless night, lit from below by paper lanterns along the shore | the gale, and the lanterns burn brighter | the lanterns flare as the petals fly |
| `yuzakura` | the same tree at sunset beside Fuji; birds fly home | the gale | a gust of petals across the evening sky |
| `hanami` | the same tree on a clear spring day: blue sky, white clouds, the sun on the pond | the gale | a gust of petals across the blue |
| `harusame` | the same tree in a spring drizzle, rings spreading on the pond | the rain gets heavier and slants in the gale | a gust of petals through the rain |
| `quest` | a hero camps by a fire in his chapter's land (pixelband クエスト: chapter 1 the meadow, home town lights far behind; chapter 2 the forest); every 9 s something happens (a log on the fire, a stretch, a shooting star, a foe come to look); after a minute he dozes off. In the last fifth before chapter 1's gate, the キングスライム's shadow waits behind the camp. A new game opens with a short prologue: he leaves his home town | he raises his sword, stamps out the fire and runs through the land, slaying its slimes or bats; near the gate he fights the キングスライム, its HP bar the EXP left | coins for a short turn, a treasure chest for a longer one; LV UP only when the turn really levels him up; on the gate turn the boss falls first; he trips if the turn is stopped |
| `lofi` | a desk on a rainy night, a ginger cat asleep; a stretch, distant lightning, a wave along the fairy lights, a passing car; after a minute the screen sleeps and the town goes dark | the screen boots and the cat looks up, then code pours; past 12 s the cat paws at the cursor; past 30 s dawn breaks, the rain stops, the coffee goes cold and the cat dozes | a tick on the screen; the cat leaps; after a long turn the morning sun pours in; a red ✗ and a startled cat if the turn is stopped |

`creation` is built from Michelangelo's *The Creation of Adam* (c. 1511), which is in the public
domain, via [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Michelangelo_-_Creation_of_Adam_(cropped).jpg).
The plugin ships only a small 256-colour strip of the arms, made by `tools/make_creation.py`.

The styles work on scenes too, so `/pixelband scene city` plus `/pixelband style gameboy` is a
four-green rainy city.

## Why pixel art and not the actual photo?

Because terminals are bad at photos. Real pixels only show up in a couple of terminals (Kitty and
Ghostty); everywhere else, even a full-width band is only about 100×24 pixels, and a photo shrunk that far
just looks like a smudge. So pixelband leans into it on purpose: it crops the image to the band's
shape (you choose which part with `move` and `zoom`), gives the colours a bit of punch, and cuts
it down to a small palette, so every block looks deliberate. The retro styles go further and map
the image onto a fixed palette with ordered dithering, the way a Game Boy or PICO-8 game would.

Each terminal cell shows two stacked pixels (the `▀` character in one colour over a background in
another), or four with `/pixelband pixels fine` (quarter-block characters, two colours per cell).
See-through parts of a PNG or GIF let your terminal's background show through, so logos and
sprites blend right in.

## How it works

- **Everything runs locally.** Nothing is uploaded anywhere.
- **No dependencies.** Mods run in a sandbox with no image decoders, no compression APIs and no
  WebAssembly, so pixelband decodes PNG itself (including the zlib decompression) in plain
  TypeScript.
- **GIFs are decoded in the mod too**, frames and timing and all, since macOS's `sips` only
  returns a GIF's first frame. Frames are shrunk as they're read, long GIFs keep every second or
  third frame, and the loop is stored as one shared palette so it fits in Claude Code's store.
- **Photos go through your OS.** For JPEG, HEIC, WebP and friends it asks macOS's built-in `sips`
  (or ImageMagick on Linux) to convert and shrink the image first, so a 20 MB iPhone photo never
  gets pulled through the mod.
- **The animation is cheap.** A timer swaps just the pixel grid 12 times a second, so nothing else
  in Claude Code redraws. With a still image, the timer only runs while an effect plays; a scene or
  GIF keeps it running (`/pixelband animate off` stops it).

`claude plugin validate` lists everything a mod touches, and for pixelband that's:

```
hooks: tool.call, ui.press{plugin=pixelband}, ui.message, ui.render{component=Pane} (×3), ui.close,
       session.start, turn.start, turn.complete, ui.render{component=AbovePrompt}, command.run{command=pixelband}
calls: $.clock.after, $.clock.every, $.clock.now, $.command.register, $.env.get, $.fs.list, $.fs.read, $.fs.stat,
       $.process.run, $.session.id, $.session.root, $.session.surfaces, $.state.get, $.state.set, $.store.delete,
       $.store.get, $.store.keys, $.store.set, $.ui.blit, $.ui.close, $.ui.invalidate, $.ui.log, $.ui.open,
       $.ui.panes, $.ui.resolve, $.ui.toast
env reads: COLORTERM, HOME, TERM_PROGRAM, TMPDIR
```

No `$.model`, `$.agent`, `prompt.*` or `session.append`: nothing reaches the model or the conversation. `tool.call` and
`turn.complete` pass the engine's result through unchanged (pixelband クエスト only counts what finished).

`$.process.run` is only ever `sips`, `magick`/`convert` (to convert a photo), `split` (to read a
GIF over 4 MB in pieces, since Claude Code reads at most 4 MB at once) and `rm` (to delete the
temporary files those make). `$.fs.list` and `$.fs.stat` only look at Downloads,
Desktop and Pictures, to list your newest images in the menu.

## Limitations

- **Terminal and desktop app.** In the terminal pixelband draws a grid of coloured cells; the
  desktop app has no such grid, so there it draws the same pixels as an SVG image and redraws it
  for each frame. The VS Code extension's chat panel draws no mods, so it shows nothing there.
- **Non-PNG images need `sips` or ImageMagick.** Every Mac has `sips`; on Linux, install
  ImageMagick or use a PNG.
- **Colours are best in a true-colour terminal** (iTerm2, Ghostty, kitty, WezTerm, VS Code, and
  macOS Terminal from macOS 26). Older macOS Terminal only shows 256 colours; pixelband spots it and
  picks from those 256 itself, keeping hues that plain rounding would turn grey, but dark night
  skies still come out greyer than they should. `/pixelband colormode full|256|auto` overrides the
  detection. Through tmux, enable true colour there too.
- Only your own turns animate it. Subagents working in the background don't.

## Development

To hack on it, clone the repo and load it straight from the folder:

```bash
git clone https://github.com/furqan-khan07/pixelband
claude --plugin-dir ./pixelband
```

```bash
tools/validate.sh                             # what the engine will load and refuse
claude plugin test .                          # the test suite
python tests/fixtures/make_fixtures.py        # rebuild the image fixtures (needs Pillow)
python tests/fixtures/make_gif_fixtures.py    # rebuild the GIF fixtures
```

The PNG, BMP and GIF decoders are checked pixel for pixel against Pillow, and against real `sips`
output for the photo path. For editor types, run `/plugin-types` inside Claude Code once. It writes the
declarations to `.claude/types`, which `tsconfig.json` picks up.

If pixelband makes your terminal a bit nicer, a star on the repo helps other people find it.

MIT licensed, see [LICENSE](LICENSE).

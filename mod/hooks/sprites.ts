/**
 * pixelband クエスト's sprite data (docs/ART-PIPELINE.md, sprite kit K1): one master palette, every sprite as rows of
 * palette keys, the anchor points gear is drawn on, and colour variants. Data only: no `$`, no drawing.
 * `tools/sprite-sheet.mts` renders all of it at real size and lints it (K2, K3).
 *
 * Rules the lint holds the data to: a key a sprite uses is in its `pal`, and every `pal` entry names a PALETTE colour;
 * at most `maxColors` colours (4 by default); every frame of a sprite is the same size; foes don't share a silhouette;
 * a rare variant differs in shape from its common form (not only in colour), so it still reads in `mono` and `gameboy`.
 */

export type Rgb = readonly [number, number, number]

/** The master palette, in ramps by material. Everything the game draws picks from here. */
export const PALETTE = {
  // night sky and ground (quest's lands)
  sky0: [10, 12, 36], sky1: [58, 44, 96], grass: [46, 96, 58], grassDark: [34, 74, 46], dirt: [52, 38, 34], snow: [224, 232, 246],
  // people
  skin: [248, 196, 156], hairGold: [250, 206, 84], hairBrown: [120, 72, 40], tunicBlue: [64, 112, 224], capeRed: [212, 52, 64],
  boot: [96, 64, 44], robePurple: [178, 122, 230], robeDark: [128, 80, 180], robeWhite: [236, 236, 246], armorRed: [196, 70, 64],
  // materials: the gear ramp, by chapter tier
  wood: [150, 98, 52], woodLight: [184, 120, 60], iron: [150, 160, 176], steel: [196, 210, 228], gold: [250, 200, 60], goldLight: [255, 240, 150], crystal: [150, 230, 255],
  // creatures
  slime: [86, 222, 126], slimeLight: [160, 250, 180], ink: [18, 24, 30], bat: [134, 84, 176], batDark: [92, 52, 124], eyeRed: [255, 90, 90],
  // things and marks
  chestWood: [120, 70, 36], chestDark: [96, 56, 28], gemBlue: [80, 160, 255], gemGold: [255, 214, 90], white: [255, 250, 230], paper: [236, 226, 200],
  // chapter 3 (the snow pass) and 4 (the desert ruins): the night grounds their foes are linted against, then the foes
  snowNight: [150, 162, 196], sandNight: [132, 108, 74],
  ice: [56, 118, 206], iceDark: [36, 72, 150], wolfGrey: [100, 112, 150],
  sandstone: [196, 160, 100], sandDark: [104, 70, 40], scorpion: [140, 48, 40],
  // chapters 5–8 (sea cave, volcano, misty moor, the castle): each chapter's night ground (lands.ts), then the foes.
  // tests/content-part1.test.ts holds these foes to their own grounds (the sprite lint knows only snow and sand)
  shoreNight: [84, 104, 116], lavaNight: [86, 50, 46], moorNight: [66, 86, 74], castleNight: [72, 70, 94],
  crab: [236, 112, 76], jelly: [214, 154, 240], kraken: [236, 100, 146], flame: [255, 146, 44], ember: [226, 86, 46],
  wisp: [130, 236, 206], frog: [150, 200, 70], mist: [186, 180, 218],
} as const satisfies Record<string, Rgb>
export type ColorName = keyof typeof PALETTE

export type Kind = 'hero' | 'party' | 'foe' | 'boss' | 'gear' | 'prop' | 'icon'
/** Where gear sits on a pose: x, y in the sprite's own pixels. */
export interface Anchors { hand?: readonly [number, number]; back?: readonly [number, number]; head?: readonly [number, number] }

export interface SpriteDef {
  kind: Kind
  /** Frames of equal size, each a list of rows; '.' is see-through. */
  frames: readonly (readonly string[])[]
  /** Which palette colour each key stands for. */
  pal: Readonly<Record<string, ColorName>>
  /** Per-frame anchors for gear (heroes and party). */
  anchors?: readonly Anchors[]
  /** A rare or recoloured form of another sprite: lint checks it differs in shape too. */
  variantOf?: string
  maxColors?: number
  /** Where it is drawn: fliers are linted against the sky, everything else against the ground and the sky. */
  lives?: 'air' | 'ground'
  /** A chapter's own ground (snowNight, sandNight): a ground-dweller is linted against it instead of the meadow. */
  land?: 'snowNight' | 'sandNight'
}

const HERO_PAL = { H: 'hairGold', S: 'skin', T: 'tunicBlue', C: 'capeRed', B: 'boot', W: 'white' } as const

export const SPRITES = {
  // the hero, as quest draws him today (scenes.ts HERO_*), with anchors for the sword hand and the back
  heroStand: { kind: 'hero', pal: HERO_PAL, maxColors: 5, frames: [['.HHH.', '.HSS.', 'CTTT.', 'CTTTS', '.TTT.', '.B.B.', '.B.B.']], anchors: [{ hand: [4, 3], back: [0, 2], head: [2, 0] }] },
  heroRun: {
    kind: 'hero', pal: HERO_PAL, maxColors: 5,
    frames: [['.HHH.', '.HSS.', 'CTTT.', 'CTTTS', '.TTT.', '.B.B.', 'B...B'], ['.HHH.', '.HSS.', 'CTTT.', '.TTTS', '.TTT.', '..BB.', '..BB.']],
    anchors: [{ hand: [4, 3], back: [0, 2], head: [2, 0] }, { hand: [4, 3], back: [0, 2], head: [2, 0] }],
  },
  heroFall: { kind: 'hero', pal: HERO_PAL, maxColors: 5, frames: [['BBTTTHH', 'BBCTTSS']] },
  // quest's other poses: resting by the fire, the sword held up (W is the blade), a stretch
  heroSit: { kind: 'hero', pal: HERO_PAL, maxColors: 5, frames: [['.HHH.', '.HSS.', 'CTTT.', 'CTTTS', '.BBBB']], anchors: [{ hand: [4, 3], back: [0, 2], head: [2, 0] }] },
  heroRaise: { kind: 'hero', pal: HERO_PAL, maxColors: 6, frames: [['....W', '.HHHW', '.HSSS', 'CTTT.', 'CTTT.', '.TTT.', '.B.B.', '.B.B.']] },
  heroStretch: { kind: 'hero', pal: HERO_PAL, maxColors: 5, frames: [['S...S', 'SHHHS', '.HSS.', 'CTTT.', 'CTTT.', '.TTT.', '.B.B.', '.B.B.']] },
  // the first companion (α2): a mage, one colour and a pointed hat so the silhouette differs from the hero's
  mage: {
    kind: 'party', pal: { P: 'robePurple', D: 'robeDark', S: 'skin', W: 'white' }, maxColors: 4,
    frames: [['..P..', '.PPP.', '.PSS.', 'DPPPW', '.PPP.', '.D.D.', 'D...D'], ['..P..', '.PPP.', '.PSS.', '.PPPW', '.PPP.', '..DD.', '..DD.']],
    anchors: [{ hand: [4, 3] }, { hand: [4, 3] }],
  },
  // each companion's attack look (W2-b) and rest by the fire: the wand held up, then sitting like heroSit
  mageAttack: { kind: 'party', pal: { P: 'robePurple', D: 'robeDark', S: 'skin', W: 'white' }, maxColors: 4, frames: [['..P.W', '.PPPS', '.PSS.', 'DPPP.', '.PPP.', '.D.D.', '.D.D.']], anchors: [{ hand: [4, 1] }] },
  mageRest: { kind: 'party', pal: { P: 'robePurple', D: 'robeDark', S: 'skin', W: 'white' }, maxColors: 4, frames: [['..P..', '.PPP.', '.PSS.', 'DPPPW', '.DDDD']], anchors: [{ hand: [4, 3] }] },
  // the priest: white, a hood that drapes to the shoulders and a long robe (only the feet show), a gold holy mark
  priest: {
    kind: 'party', pal: { W: 'robeWhite', S: 'skin', G: 'gold', B: 'boot' }, maxColors: 4,
    frames: [['.WWW.', 'WWSS.', 'WWWW.', '.WGWS', '.WWW.', '.WWW.', 'B...B'], ['.WWW.', 'WWSS.', 'WWWW.', '.WGWS', '.WWW.', '.WWW.', '..BB.']],
    anchors: [{ hand: [4, 3] }, { hand: [4, 3] }],
  },
  // the priest's attack look is a prayer: both hands up and a light above them (also the knock-down recovery)
  priestAttack: { kind: 'party', pal: { W: 'robeWhite', S: 'skin', G: 'gold', B: 'boot' }, maxColors: 4, frames: [['....G', '.WWWS', 'WWSS.', 'WWWW.', '.WGW.', '.WWW.', '.WWW.', '.B.B.']], anchors: [{ hand: [4, 1] }] },
  priestRest: { kind: 'party', pal: { W: 'robeWhite', S: 'skin', G: 'gold', B: 'boot' }, maxColors: 4, frames: [['.WWW.', 'WWSS.', 'WWWW.', '.WGWS', '.BBBB']], anchors: [{ hand: [4, 3] }] },
  // the warrior: red armour, a horned iron helm, broad shoulders
  warrior: {
    kind: 'party', pal: { E: 'iron', R: 'armorRed', S: 'skin', B: 'boot' }, maxColors: 4,
    frames: [['E...E', '.EEE.', '.ESS.', 'RRRRS', 'RRRR.', '.B.B.', 'B...B'], ['E...E', '.EEE.', '.ESS.', '.RRRS', 'RRRR.', '..BB.', '..BB.']],
    anchors: [{ hand: [4, 3] }, { hand: [4, 3] }],
  },
  // the warrior's attack look is a lunge: the sword hand thrust forward at head height
  warriorAttack: { kind: 'party', pal: { E: 'iron', R: 'armorRed', S: 'skin', B: 'boot' }, maxColors: 4, frames: [['E...E', '.EEE.', '.ESSS', 'RRRR.', 'RRRR.', '.B..B', 'B...B']], anchors: [{ hand: [4, 2] }] },
  warriorRest: { kind: 'party', pal: { E: 'iron', R: 'armorRed', S: 'skin', B: 'boot' }, maxColors: 4, frames: [['E...E', '.EEE.', '.ESS.', 'RRRRS', '.BBBB']], anchors: [{ hand: [4, 3] }] },
  // gear overlays, drawn at a pose's hand (sword: the hilt is the bottom pixel) or in front of the body (shield)
  swordShort: { kind: 'gear', pal: { M: 'wood' }, maxColors: 2, frames: [['M', 'M']] },
  sword: { kind: 'gear', pal: { M: 'iron', G: 'gold' }, maxColors: 2, frames: [['M', 'M', 'G']] },
  swordRare: { kind: 'gear', variantOf: 'sword', pal: { M: 'steel', G: 'gold', R: 'gemBlue' }, maxColors: 3, frames: [['R.', 'M.', 'M.', 'GG']] },
  shieldSmall: { kind: 'gear', pal: { M: 'wood', E: 'iron' }, maxColors: 2, frames: [['EE', 'MM']] },
  shield: { kind: 'gear', pal: { M: 'iron', E: 'steel' }, maxColors: 2, frames: [['EE', 'MM', 'M.']] },
  shieldRare: { kind: 'gear', variantOf: 'shield', pal: { M: 'iron', E: 'steel', R: 'gemBlue' }, maxColors: 3, frames: [['EE', 'MR', 'MM']] },
  // the rest of the shapes (ART-PIPELINE §4): rare = a gem pixel that changes the shape (at a sword's tip side or
  // guard, on a shield's rim), so it reads in mono and gameboy. M is the material: recolour it by the chapter's tier.
  swordShortRare: { kind: 'gear', variantOf: 'swordShort', pal: { M: 'wood', R: 'gemBlue' }, maxColors: 2, frames: [['M.', 'MR']] },
  swordGreat: { kind: 'gear', pal: { M: 'steel', G: 'gold' }, maxColors: 2, frames: [['.M', 'MM', 'MM', 'GG']] },
  swordGreatRare: { kind: 'gear', variantOf: 'swordGreat', pal: { M: 'steel', G: 'gold', R: 'gemBlue' }, maxColors: 3, frames: [['.R', '.M', 'MM', 'MM', 'GG']] },
  shieldSmallRare: { kind: 'gear', variantOf: 'shieldSmall', pal: { M: 'wood', E: 'iron', R: 'gemBlue' }, maxColors: 3, frames: [['.R', 'EE', 'MM']] },
  // foes of chapter 1 (the meadow)
  slime: { kind: 'foe', pal: { g: 'slimeLight', G: 'slime', e: 'ink' }, maxColors: 3, frames: [['.gG.', 'GeGG', 'GGGG'], ['....', 'gGGG', 'GeGG']] },
  slimeRare: { kind: 'foe', variantOf: 'slime', pal: { g: 'goldLight', G: 'gold', e: 'ink', C: 'gemGold' }, maxColors: 4, frames: [['.C..', '.gG.', 'GeGG', 'GGGG'], ['.C..', '....', 'gGGG', 'GeGG']] },
  bat: { kind: 'foe', lives: 'air', pal: { P: 'bat', p: 'batDark', E: 'eyeRed' }, maxColors: 3, frames: [['P...P', 'pPEPp', '..P..'], ['.....', 'pPEPp', 'P.P.P']] },
  // chapter 1's boss (WORLD-MAP §2): two hops and the fall (ART-PIPELINE §5.2: 10–13 px tall, drawn once each)
  kingSlime: {
    kind: 'boss', pal: { g: 'slimeLight', G: 'slime', e: 'ink', O: 'gold' }, maxColors: 4,
    frames: [
      ['....O.OO.O....', '....OOOOOO....', '...gggGGGG....', '..ggGGGGGGGG..', '.gGGGGGGGGGGG.', '.gGeeGGGGeeGG.', 'GGGeeGGGGeeGGG', 'GGGGGGGGGGGGGG', 'GGGGGeGGeGGGGG', 'GGGGGGeeGGGGGG', '.GGGGGGGGGGGG.'],
      ['..............', '....O.OO.O....', '....OOOOOO....', '..gggGGGGGGG..', '.gGGGGGGGGGGG.', 'gGGeeGGGGeeGGG', 'GGGeeGGGGeeGGG', 'GGGGGeGGeGGGGG', 'GGGGGGeeGGGGGG', 'GGGGGGGGGGGGGG', 'GGGGGGGGGGGGGG'],
      ['..............', '..............', '..............', '..............', '..............', '..........O.O.', '..........OOO.', '..ggGGGGGG....', '.gGeeGGeeGGG..', 'GGGGGGGGGGGGG.', 'GGGGGGGGGGGGGG'],
    ],
  },
  // foes of chapter 3 (the snow pass): the ice slime is the slime with frost shards on its back; the snow wolf runs at you
  iceSlime: { kind: 'foe', variantOf: 'slime', land: 'snowNight', pal: { g: 'crystal', G: 'ice', e: 'ink', c: 'white' }, maxColors: 4, frames: [['..c.', '.gGc', 'GeGG', 'GGGG'], ['....', '..c.', 'gGGc', 'GeGG']] },
  snowWolf: { kind: 'foe', land: 'snowNight', pal: { G: 'wolfGrey', W: 'white', e: 'crystal' }, maxColors: 3, frames: [['.GG..G', 'GeGGGG', '.WGGG.', '.G..G.'], ['.GG...', 'GeGGGG', '.WGGGG', 'G....G']] },
  // chapter 3's boss: a giant of ice, small head on a huge body; fists down, fists up, then broken on the snow
  iceGiant: {
    kind: 'boss', land: 'snowNight', pal: { I: 'ice', D: 'iceDark', C: 'crystal', W: 'white' }, maxColors: 4,
    frames: [
      ['....C.C.C...', '....DDDDD...', '....DWDWD...', '....DDDDD...', '.CIIIIIIIIC.', 'IIIIIIIIIIII', 'IDIIIIIIIIDI', 'ID.IIIIII.DI', 'C..IIDDII..C', '...III.III..', '...DD...DD..', '..DDD...DDD.'],
      ['C...C.C.C..C', 'I...DDDDD..I', 'I...DWDWD..I', 'II..DDDDD.II', '.IIIIIIIIII.', '..IIIIIIII..', '..IIIIIIII..', '..IIIDDIII..', '..IIIIIIII..', '...III.III..', '...DD...DD..', '..DDD...DDD.'],
      ['............', '............', '............', '............', '............', '............', '............', '.....C......', '..IIIIIII.C.', 'CIIIIIIIIDWD', 'IIIIIIIIIDDD', 'DDD.DDDIIIII'],
    ],
  },
  // foes of chapter 4 (the desert ruins): a scorpion with its sting over its back; a mummy shuffling with arms out
  scorpion: { kind: 'foe', land: 'sandNight', pal: { R: 'scorpion', Y: 'goldLight' }, maxColors: 2, frames: [['..YRR.', '.....R', 'RRRRRR', 'R.R.R.'], ['.YRR..', '....R.', 'RRRRRR', '.R.R.R']] },
  sandMummy: { kind: 'foe', land: 'sandNight', pal: { P: 'paper', D: 'sandDark', E: 'eyeRed' }, maxColors: 3, frames: [['..PP.', '..EP.', 'PPPPP', '..DP.', '..PP.', '..P.P'], ['..PP.', '..EP.', '.PPPP', 'P.PD.', '..PP.', '..PP.']] },
  // chapter 4's boss: a square golem of sandstone with one blue gem eye each side; arms down, the slam, then a pile
  sandGolem: {
    kind: 'boss', land: 'sandNight', pal: { S: 'sandstone', D: 'sandDark', E: 'gemBlue' }, maxColors: 3,
    frames: [
      ['...SSSSSS...', '...SESSES...', '...SSDDSS...', 'SSSSSSSSSSSS', 'SSDSSSSSSDSS', 'SS.SSSSSS.SS', 'SS.SSDSSS.SS', 'DD.SSSSSS.DD', 'DD.SSSSSS.DD', '...SSS.SSS..', '...SSS.SSS..', '..DDDD.DDDD.'],
      ['DD.SSSSSS.DD', 'SS.SESSES.SS', 'SS.SSDDSS.SS', 'SSSSSSSSSSSS', '..SSSSSSSS..', '..SSSSSSSS..', '..SSSDSSSS..', '..SSSSSSSS..', '..SSSSSSSS..', '...SSS.SSS..', '...SSS.SSS..', '..DDDD.DDDD.'],
      ['............', '............', '............', '............', '............', '............', '............', '............', '.....S..S...', '...SSESSS...', '.SSSSSSSDSS.', 'SDSSSSSSSSSD'],
    ],
  },
  // foes of chapter 5 (the sea cave): a crab with both claws up, sidestepping; a jellyfish that pulses as it drifts
  crab: { kind: 'foe', pal: { C: 'crab', c: 'goldLight', e: 'white' }, maxColors: 3, frames: [['cc..cc', '.C..C.', '.CeeC.', 'CCCCCC', 'C....C'], ['.c..c.', 'cC..Cc', '.CeeC.', 'CCCCCC', '.C..C.']] },
  jellyfish: { kind: 'foe', lives: 'air', pal: { J: 'jelly', j: 'white', t: 'crystal' }, maxColors: 3, frames: [['.JJJ.', 'JjJjJ', 'JJJJJ', 't.t.t', '.t.t.'], ['.....', '.JJJ.', 'JjJjJ', '.JJJ.', 't.t.t']] },
  // chapter 5's boss: a kraken on the cave floor; tentacles down, two raised beside its head, then flat on the sand
  kraken: {
    kind: 'boss', pal: { K: 'kraken', k: 'paper', W: 'white', e: 'ink' }, maxColors: 4,
    frames: [
      ['....KKKK....', '...KKKKKK...', '..KKKKKKKK..', '..KKKKKKKK..', '..KWeKKWeK..', '..KKKKKKKK..', '...KKKKKK...', '.KK.K..K.KK.', 'K..K.KK.K..K', 'K.K..KK..K.K', '.K..K..K..K.', 'kK.kK..Kk.Kk'],
      ['k..........k', 'K...KKKK...K', 'K..KKKKKK..K', '.KKKKKKKKKK.', '..KKKKKKKK..', '..KWeKKWeK..', '..KKKKKKKK..', '...KKKKKK...', '..K.K..K.K..', '.K..K..K..K.', '.K.K....K.K.', 'kK.k....k.Kk'],
      ['............', '............', '............', '............', '............', '............', '............', '....KKKK....', '..KKKKKKKK..', '.KKeeKKeeKK.', 'KKKKKKKKKKKK', 'kK.KkK.KkK.k'],
    ],
  },
  // foes of chapter 6 (the volcano): a fireball with its flame trailing back; a lava lizard, low and long, its back aglow
  fireball: { kind: 'foe', lives: 'air', pal: { R: 'ember', O: 'flame', Y: 'goldLight', e: 'ink' }, maxColors: 4, frames: [['...R.', '..ROR', '.OYYO', 'OYeYO', 'OYYYO', '.OOO.'], ['....R', '..RO.', '.OYYO', 'OYeYO', 'OYYYO', '.OOO.']] },
  lavaLizard: { kind: 'foe', pal: { L: 'ember', Y: 'goldLight', e: 'ink' }, maxColors: 3, frames: [['Le.YY.', 'LLLLLL', '.L..L.'], ['Le.Y.Y', 'LLLLLL', 'L..L..']] },
  // chapter 6's boss: the flame dragon; wings up, then head down breathing fire (Y), then fallen on its side
  flameDragon: {
    kind: 'boss', pal: { R: 'ember', Y: 'goldLight', D: 'flame', e: 'ink' }, maxColors: 4,
    frames: [
      ['.........D..D.', '..RR....DD.DD.', '.RRRR...DDDDD.', 'RReRR....DDDD.', 'RRRRR....DDD..', '...RR..RRRR...', '....RRRRRRRR..', '.....RYYYRRRR.', '.....RYYYRRRRR', '......RRRR..RR', '......RR.RR..R', '.....RRR.RRR..'],
      ['..............', '.........D..D.', '........DDDDD.', '...RR...DDDDD.', 'Y.RRRR...DDD..', 'YYReRR.RRRR...', '.YRRRRRRRRRR..', 'YY...RYYYRRRR.', 'Y....RYYYRRRRR', '......RRRR..RR', '......RR.RR..R', '.....RRR.RRR..'],
      ['..............', '..............', '..............', '..............', '..............', '..............', '..............', '..........D...', '..RR.....DDD..', '.RReRRRRRRRRR.', 'RRRRRRYYYYRRRR', '..RR.RR..RR..R'],
    ],
  },
  // foes of chapter 7 (the misty moor): the will-o'-wisp is the fireball's pale cousin, a thin flame with a curl; a bog frog
  wisp: { kind: 'foe', variantOf: 'fireball', lives: 'air', pal: { C: 'wisp', c: 'crystal', W: 'white', e: 'ink' }, maxColors: 4, frames: [['.c...', '..c..', '.cCc.', 'cCWCc', '.CeC.', '..C..'], ['...c.', '..c..', '.cCc.', 'cCWCc', '.CeC.', '..C..']] },
  swampFrog: { kind: 'foe', pal: { F: 'frog', P: 'paper', e: 'ink' }, maxColors: 3, frames: [['Pe.Pe.', 'FFFFFF', 'PPFFFF', 'F.F..F'], ['......', 'Pe.Pe.', 'FFFFFF', 'PPF.FF']] },
  // chapter 7's boss: the mist witch, a pale cloak over a hem of mist, a lantern staff; lantern down, raised, then dropped
  mistWitch: {
    kind: 'boss', pal: { M: 'mist', D: 'robeDark', S: 'skin', L: 'wisp' }, maxColors: 4,
    frames: [
      ['......D....', '.....DD....', '.....DDD...', '....DDDDD..', '.L.DDDDDDDD', '.D..SSD....', '.D.MSSMM...', '.DMMMMMMM..', '.D.MMMMMMM.', '.D.MMMMMMM.', '.DMMMMMMMMM', '.D.M.MM.M.M', '.D.M.M.M.M.'],
      ['.L....D....', '.L...DD....', '.D...DDD...', '.D..DDDDD..', '.D.DDDDDDDD', '.DS.SSD....', '..SMSSMM...', '...MMMMMM..', '...MMMMMMM.', '...MMMMMMM.', '..MMMMMMMMM', '..MM.MM.M.M', '...M.M.M.M.'],
      ['...........', '...........', '...........', '...........', '...........', '...........', '...........', '...........', '.......D...', '......DDD..', '....DDDDDD.', 'L.MMMMMSMMM', 'DDDMMMMMMMM'],
    ],
  },
  // foes of chapter 8 (the castle of the endless loop): a skeleton soldier, sword up, a shield on its back; an empty
  // suit of armour floating on a wisp of mist, one light in its visor
  skeleton: { kind: 'foe', pal: { B: 'paper', e: 'ink', I: 'iron', S: 'wood' }, maxColors: 4, frames: [['I.BB..', 'I.eB..', 'IBBBBS', '..B.SS', '..BB..', '.B..B.'], ['..BB..', '..eB..', 'IIBBBS', '..B.SS', '..BB..', '..BB..']] },
  armorGhost: { kind: 'foe', pal: { S: 'steel', D: 'iron', e: 'crystal', w: 'mist' }, maxColors: 4, frames: [['.SSS.', 'SeSS.', 'SSSSS', '.DSD.', '.SSS.', 'w.w.w'], ['.SSS.', 'SeSS.', 'SSSSS', '.DSD.', '.SSS.', '.w.w.']] },
  // chapter 8's boss: the Demon King "Endless Loop" in his borrowed shape; a horned crown, a cape, a staff topped by a
  // ring (the loop). Staff down, the ring raised, then the crown rolling off the fallen cape
  demonKing: {
    kind: 'boss', pal: { P: 'robePurple', O: 'gold', E: 'eyeRed', H: 'steel' }, maxColors: 4,
    frames: [
      ['.....H.O.O.O.H', '.OOO.H.OOOOOH.', '.O.O..HPPPPH..', '.OOO...PEPEP..', '..P....PPPPP..', '..P.PPPPPPPPP.', '..PPPPPPPPPPPP', '..P.PPPPPPPPPP', '..P.PPPPOPPPPP', '..P..PPPPPPPPP', '..P..PPPPPPPPP', '..P.PPPPPPPPPP', '..P.PPPP.PPPPP'],
      ['.OOO.H.O.O.O.H', '.O.O.H.OOOOOH.', '.OOO..HPPPPH..', '..P....PEPEP..', '..PP...PPPPP..', '...PPPPPPPPPP.', '....PPPPPPPPPP', '....PPPPPPPPPP', '....PPPPOPPPPP', '.....PPPPPPPPP', '.....PPPPPPPPP', '....PPPPPPPPPP', '....PPPP.PPPPP'],
      ['..............', '..............', '..............', '..............', '..............', '..............', '..............', '..............', '..............', '..........O.O.', '.OOO......OOO.', 'PO.OPPPPPPPPP.', 'PPPPPPPPEPPPPP'],
    ],
  },
  // land props (lands.ts), drawn on the ground behind the run: one or two per region, 3–10 px
  mushroom: { kind: 'prop', pal: { R: 'capeRed', W: 'white', S: 'paper' }, maxColors: 3, frames: [['.RR.', 'RWRW', '.SS.', '.SS.']] },
  fir: { kind: 'prop', pal: { W: 'snow', G: 'wolfGrey', B: 'boot' }, maxColors: 3, frames: [['..W..', '.WGW.', '.GWG.', 'WGGGW', 'GWGWG', '..B..']] },
  pillar: { kind: 'prop', pal: { S: 'sandstone', D: 'sandDark' }, maxColors: 2, frames: [['S.S', 'SSS', '.S.', '.S.', '.D.', 'SSS']] },
  palm: { kind: 'prop', pal: { G: 'slime', W: 'sandDark' }, maxColors: 2, frames: [['.GGG.', 'GG.GG', 'G.W.G', '..W..', '.W...', '.W...']] },
  stalagmite: { kind: 'prop', pal: { S: 'iron', W: 'steel' }, maxColors: 2, frames: [['..W.', '.WS.', '.SS.', 'SSSS']] },
  shell: { kind: 'prop', pal: { P: 'paper', K: 'kraken' }, maxColors: 2, frames: [['.P.', 'PKP']] },
  coral: { kind: 'prop', pal: { K: 'kraken', k: 'crab' }, maxColors: 2, frames: [['K..k.', 'K.K.k', '.KK.K', '..KK.']] },
  lavaVent: { kind: 'prop', pal: { R: 'ember', Y: 'goldLight', S: 'iron' }, maxColors: 3, frames: [['.Y.', 'SRS', 'SSS'], ['Y.Y', 'SYS', 'SSS']] },
  deadTree: { kind: 'prop', pal: { S: 'iron' }, maxColors: 1, frames: [['S...S', '.S.S.', 'S.S..', '.SS.S', '..SS.', '..S..', '.SSS.']] },
  reeds: { kind: 'prop', pal: { R: 'sandstone', H: 'wood' }, maxColors: 2, frames: [['H.H..', 'H.H.H', 'R.R.H', 'RRR.R', '.RRR.'], ['.H.H.', '.HH.H', 'R.R.H', 'RRR.R', '.RRR.']] },
  // the castle's tower: its window blinks on and off like a cursor (STORY §1, the part-1 omen)
  castleTower: { kind: 'prop', pal: { S: 'iron', D: 'wolfGrey', Y: 'goldLight' }, maxColors: 3, frames: [['S.S.S', 'SSSSS', '.SSS.', '.SYS.', '.SYS.', '.SSS.', '.SDS.', '.SSS.', 'SSSSS'], ['S.S.S', 'SSSSS', '.SSS.', '.SDS.', '.SDS.', '.SSS.', '.SDS.', '.SSS.', 'SSSSS']] },
  // the hall of mirrors: a standing mirror whose glint slides across
  mirror: { kind: 'prop', pal: { G: 'gold', C: 'crystal', W: 'white' }, maxColors: 3, frames: [['.GGG.', 'GCCWG', 'GCWCG', 'GWCCG', '.GGG.', '..G..', '.GGG.'], ['.GGG.', 'GWCCG', 'GCCCG', 'GCCWG', '.GGG.', '..G..', '.GGG.']] },
  // the mid-boss mark (a turn over 2 minutes, W2-c): horns over a foe drawn at 2x, centred on its top row
  midBossHorns: { kind: 'icon', pal: { W: 'white', E: 'steel' }, maxColors: 2, frames: [['W....W', 'EW..WE']] },
  // props and icons
  chest: { kind: 'prop', pal: { L: 'woodLight', O: 'gold', Y: 'goldLight' }, maxColors: 3, frames: [['....', 'OOOO', 'LYLL', 'LLLL'], ['.OOO', 'YYYY', 'LYLL', 'LLLL']] },
  // the chest opened (same 4x4 footprint): the lid lifted, the dark inside shows the treasure
  chestOpen: { kind: 'prop', pal: { L: 'woodLight', O: 'gold', Y: 'goldLight', D: 'chestDark' }, maxColors: 4, frames: [['OOOO', 'DYYD', 'LYLL', 'LLLL']] },
  // the treasure sparkle over an opened chest or a new item: two frames that twinkle
  sparkle: { kind: 'prop', lives: 'air', pal: { Y: 'goldLight', W: 'white' }, maxColors: 2, frames: [['.Y.', 'YWY', '.Y.'], ['Y.Y', '.W.', 'Y.Y']] },
  // the home town of the prologue (STORY §0.5 stage 0): a house with a lit window, a windmill turning
  house: { kind: 'prop', pal: { R: 'capeRed', W: 'paper', Y: 'goldLight', D: 'chestDark' }, maxColors: 4, frames: [['..RRR..', '.RRRRR.', 'RRRRRRR', '.WWWWW.', '.WYWDW.', '.WWWDW.']] },
  windmill: {
    kind: 'prop', pal: { M: 'woodLight', H: 'iron', W: 'paper', D: 'chestDark' }, maxColors: 4,
    frames: [
      ['...M...', '...M...', 'MMMHMMM', '...M...', '..WMW..', '..WWW..', '.WWWWW.', '.WWDWW.', '.WWDWW.'],
      ['.M...M.', '..M.M..', '...H...', '..M.M..', '.MWWWM.', '..WWW..', '.WWWWW.', '.WWDWW.', '.WWDWW.'],
    ],
  },
  coin: { kind: 'prop', pal: { O: 'gold', Y: 'goldLight' }, maxColors: 2, frames: [['.O.', 'OYO', '.O.']] },
  book: { kind: 'icon', pal: { C: 'capeRed', P: 'paper', G: 'gold' }, maxColors: 3, frames: [['CCCCC', 'CPPPC', 'CPGPC', 'CPPPC', 'CCCCC']] },
} as const satisfies Record<string, SpriteDef>
export type SpriteId = keyof typeof SPRITES

/** One frame as colours (null = see-through), compiled once and cached. */
export interface Compiled { w: number; h: number; px: readonly (Rgb | null)[] }
const compiled = new Map<string, Compiled>()

export function compileSprite(id: SpriteId, frame = 0): Compiled {
  const key = `${id}#${frame}`
  const hit = compiled.get(key)
  if (hit) return hit
  const def: SpriteDef = SPRITES[id]
  const rows = def.frames[frame % def.frames.length]
  const w = Math.max(...rows.map((r) => r.length)), h = rows.length
  const px: (Rgb | null)[] = []
  for (const row of rows) for (let x = 0; x < w; x++) {
    const name = row[x] === undefined || row[x] === '.' ? undefined : def.pal[row[x]]
    px.push(name ? PALETTE[name] : null)
  }
  const out = { w, h, px }
  compiled.set(key, out)
  return out
}

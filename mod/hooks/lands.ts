/**
 * pixelband クエスト's lands for part 1 (WORLD-MAP §2, JOURNEY §2.2): one entry per region (journey.ts REGIONS id), two
 * regions a chapter. Data only, no drawing: the quest scene reads the colours, props and omens and draws them.
 *
 * The ground's shape is the same for the whole part (WORLD-MAP §5); a region changes only its colours, its sky, the
 * props behind the run, how thick the mist is and which foreshadowing it shows. The colour keys are scenes.ts `Land`
 * (grass = the ground's top row, which the sprites are held to; pine = the near silhouettes, mount/edge = far hills)
 * plus the sky's two ends. Chapter 1–2's colours are scenes.ts LANDS today, chapter 3–4's are W2-c's.
 * `tests/content-part1.test.ts` holds every region's foes, boss and props to its ground.
 */
import { PALETTE, type Rgb, type SpriteId } from './sprites'

export interface LandColors { grass: Rgb; grass2: Rgb; dirt: Rgb; pebble: Rgb; pine: Rgb; mount: Rgb; edge: Rgb; sky0: Rgb; sky1: Rgb }

/**
 * Foreshadowing the land shows (STORY §1): the home town's lights (chapter 1), stars set in squares like lit windows
 * (chapters 4–8), a light on the castle that blinks like a cursor (chapter 8; castleTower's window does it).
 */
export type Omen = 'townLights' | 'squareStars' | 'cursorBlink'

/** A prop behind the run: about `per100` of them every 100 pixels of ground. */
export interface LandProp { id: SpriteId; per100: number }

export interface LandDef {
  chapter: number
  colors: LandColors
  props: readonly LandProp[]
  /** 0 clear .. 1 the thickest (霧の湿原). It thickens through part 1. */
  mist: number
  omens: readonly Omen[]
  /** The chapter's foes (two from chapter 3 on; 1–2 wait for their sprites) and its boss, by sprite id. */
  foes: readonly SpriteId[]
  boss?: SpriteId
}

const NIGHT = { sky0: PALETTE.sky0, sky1: PALETTE.sky1 }

export const LANDS: Readonly<Record<string, LandDef>> = {
  // chapter 1: 始まりの街と草原 / 風車の丘
  meadow: {
    chapter: 1, mist: 0, omens: ['townLights'], foes: ['slime'], boss: 'kingSlime',
    colors: { grass: PALETTE.grass, grass2: PALETTE.grassDark, dirt: PALETTE.dirt, pebble: [84, 68, 60], pine: [14, 26, 34], mount: [34, 30, 66], edge: [52, 46, 92], ...NIGHT },
    props: [{ id: 'house', per100: 1 }, { id: 'windmill', per100: 0.5 }],
  },
  windhill: {
    chapter: 1, mist: 0, omens: ['townLights'], foes: ['slime'], boss: 'kingSlime',
    colors: { grass: [60, 104, 56], grass2: [44, 82, 44], dirt: [62, 46, 36], pebble: [92, 76, 62], pine: [18, 30, 30], mount: [40, 36, 70], edge: [64, 56, 100], ...NIGHT },
    props: [{ id: 'windmill', per100: 1.5 }],
  },
  // chapter 2: ささやきの森 / 霧の沼
  whisperwood: {
    chapter: 2, mist: 0.1, omens: [], foes: ['bat'],
    colors: { grass: [30, 74, 44], grass2: [22, 56, 34], dirt: [38, 28, 26], pebble: [62, 50, 42], pine: [8, 30, 22], mount: [22, 34, 46], edge: [36, 52, 64], ...NIGHT },
    props: [{ id: 'mushroom', per100: 2 }],
  },
  mistmarsh: {
    chapter: 2, mist: 0.2, omens: [], foes: ['bat'],
    colors: { grass: [40, 72, 62], grass2: [30, 56, 50], dirt: [34, 34, 34], pebble: [56, 60, 56], pine: [12, 28, 28], mount: [26, 38, 50], edge: [44, 60, 72], ...NIGHT },
    props: [{ id: 'reeds', per100: 2 }, { id: 'mushroom', per100: 0.5 }],
  },
  // chapter 3: 雪原の峠 / 氷の湖
  snowpass: {
    chapter: 3, mist: 0.2, omens: [], foes: ['iceSlime', 'snowWolf'], boss: 'iceGiant',
    colors: { grass: PALETTE.snowNight, grass2: [124, 136, 176], dirt: [70, 80, 116], pebble: [104, 116, 154], pine: [14, 30, 44], mount: [46, 56, 96], edge: [118, 130, 176], ...NIGHT },
    props: [{ id: 'fir', per100: 1.5 }],
  },
  icelake: {
    chapter: 3, mist: 0.2, omens: [], foes: ['iceSlime', 'snowWolf'], boss: 'iceGiant',
    colors: { grass: [140, 158, 204], grass2: [116, 136, 184], dirt: [60, 76, 120], pebble: [96, 116, 160], pine: [18, 34, 54], mount: [40, 54, 100], edge: [110, 128, 180], ...NIGHT },
    props: [{ id: 'fir', per100: 0.5 }],
  },
  // chapter 4: 砂漠の遺跡 / 蜃気楼のオアシス
  ruins: {
    chapter: 4, mist: 0.2, omens: ['squareStars'], foes: ['scorpion', 'sandMummy'], boss: 'sandGolem',
    colors: { grass: PALETTE.sandNight, grass2: [112, 90, 62], dirt: [86, 66, 46], pebble: [108, 84, 58], pine: [96, 74, 60], mount: [66, 50, 66], edge: [98, 76, 82], ...NIGHT },
    props: [{ id: 'pillar', per100: 1.5 }],
  },
  oasis: {
    chapter: 4, mist: 0.2, omens: ['squareStars'], foes: ['scorpion', 'sandMummy'], boss: 'sandGolem',
    colors: { grass: [128, 110, 78], grass2: [96, 104, 64], dirt: [80, 64, 46], pebble: [104, 86, 60], pine: [40, 70, 50], mount: [60, 52, 70], edge: [92, 80, 90], ...NIGHT },
    props: [{ id: 'palm', per100: 1.5 }, { id: 'pillar', per100: 0.5 }],
  },
  // chapter 5: 海辺の洞窟 / 珊瑚の入り江 (the cave's sky is its dark roof)
  seacave: {
    chapter: 5, mist: 0.25, omens: ['squareStars'], foes: ['crab', 'jellyfish'], boss: 'kraken',
    colors: { grass: PALETTE.shoreNight, grass2: [70, 90, 104], dirt: [44, 52, 62], pebble: [96, 110, 120], pine: [24, 34, 44], mount: [32, 44, 60], edge: [56, 74, 92], sky0: [8, 10, 22], sky1: [30, 40, 60] },
    props: [{ id: 'stalagmite', per100: 2 }, { id: 'shell', per100: 1 }],
  },
  coralbay: {
    chapter: 5, mist: 0.25, omens: ['squareStars'], foes: ['crab', 'jellyfish'], boss: 'kraken',
    colors: { grass: [70, 96, 112], grass2: [58, 82, 98], dirt: [40, 50, 64], pebble: [120, 104, 110], pine: [20, 40, 52], mount: [28, 46, 78], edge: [52, 76, 110], sky0: [12, 16, 40], sky1: [40, 56, 104] },
    props: [{ id: 'coral', per100: 1.5 }, { id: 'shell', per100: 1.5 }],
  },
  // chapter 6: 火山 / 灰の荒野 (a red glow low in the sky)
  volcano: {
    chapter: 6, mist: 0.3, omens: ['squareStars'], foes: ['fireball', 'lavaLizard'], boss: 'flameDragon',
    colors: { grass: PALETTE.lavaNight, grass2: [120, 52, 36], dirt: [48, 30, 30], pebble: [150, 64, 36], pine: [30, 18, 20], mount: [52, 26, 30], edge: [140, 56, 40], sky0: [20, 8, 16], sky1: [92, 34, 30] },
    props: [{ id: 'lavaVent', per100: 1.5 }],
  },
  ashfield: {
    chapter: 6, mist: 0.3, omens: ['squareStars'], foes: ['fireball', 'lavaLizard'], boss: 'flameDragon',
    colors: { grass: [84, 80, 80], grass2: [70, 66, 66], dirt: [46, 42, 42], pebble: [110, 104, 100], pine: [36, 32, 34], mount: [48, 42, 50], edge: [80, 72, 78], sky0: [16, 12, 18], sky1: [70, 52, 56] },
    props: [{ id: 'deadTree', per100: 1 }, { id: 'lavaVent', per100: 0.5 }],
  },
  // chapter 7: 霧の湿原 / 枯れ木の谷 (the mist is at its thickest)
  mistmoor: {
    chapter: 7, mist: 0.6, omens: ['squareStars'], foes: ['wisp', 'swampFrog'], boss: 'mistWitch',
    colors: { grass: PALETTE.moorNight, grass2: [52, 70, 60], dirt: [36, 40, 36], pebble: [80, 92, 84], pine: [26, 38, 36], mount: [54, 66, 72], edge: [96, 110, 116], sky0: [16, 22, 30], sky1: [70, 84, 96] },
    props: [{ id: 'reeds', per100: 2 }, { id: 'deadTree', per100: 0.5 }],
  },
  deadwood: {
    chapter: 7, mist: 0.45, omens: ['squareStars'], foes: ['wisp', 'swampFrog'], boss: 'mistWitch',
    colors: { grass: [80, 76, 74], grass2: [64, 60, 60], dirt: [40, 34, 32], pebble: [96, 88, 82], pine: [22, 20, 26], mount: [40, 38, 56], edge: [72, 68, 94], sky0: [14, 14, 26], sky1: [56, 52, 80] },
    props: [{ id: 'deadTree', per100: 2 }],
  },
  // chapter 8: 無限ループ城 / 鏡の回廊 (the last of part 1)
  loopcastle: {
    chapter: 8, mist: 0.4, omens: ['squareStars', 'cursorBlink'], foes: ['skeleton', 'armorGhost'], boss: 'demonKing',
    colors: { grass: PALETTE.castleNight, grass2: [58, 56, 78], dirt: [36, 34, 48], pebble: [96, 94, 120], pine: [24, 20, 36], mount: [36, 30, 56], edge: [70, 60, 100], sky0: [12, 8, 28], sky1: [48, 30, 72] },
    props: [{ id: 'castleTower', per100: 1 }],
  },
  mirrorhall: {
    chapter: 8, mist: 0.4, omens: ['squareStars', 'cursorBlink'], foes: ['skeleton', 'armorGhost'], boss: 'demonKing',
    colors: { grass: [64, 70, 108], grass2: [52, 58, 92], dirt: [30, 32, 52], pebble: [120, 130, 170], pine: [20, 22, 44], mount: [34, 36, 70], edge: [80, 86, 140], sky0: [10, 10, 30], sky1: [40, 40, 84] },
    props: [{ id: 'mirror', per100: 1.5 }, { id: 'castleTower', per100: 0.5 }],
  },
}

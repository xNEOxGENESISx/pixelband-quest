/**
 * pixelband クエスト's fixed text for chapters 5–8 and the end of part 1 (WORLD-MAP §2, STORY §1, TONE-SAMPLE): data
 * only, the same rules as texts.ts. Every entry is one or two lines of at most 40 characters once its slots are filled
 * (`{name}`: a companion's name). Plain warm fantasy: no development jokes, no real people, companies or countries, no
 * 「Claude」. The foreshadowing (STORY §1, chapters 4–8) stays small enough to miss: square stars like lit windows,
 * bells at nine and six, a light that blinks like a cursor, paths that come back on themselves.
 * Keys don't overlap texts.ts, so the two tables can be merged at wiring. `tests/content-part1.test.ts` holds the rules.
 */
import type { Lines } from './texts'

/** Opening of a chapter, by region id (journey.ts REGIONS, chapters 5–8). */
export const REGION_OPENINGS: Readonly<Record<string, Lines>> = {
  // chapter 5
  seacave: ['波の音が、洞窟の奥で何度もこだまする。', '濡れた岩の上で、霧が潮の匂いをまとっていた。'],
  coralbay: ['入り江の底で、珊瑚が月の光を集めている。', '引いていく波が、足あとをそっと消していった。'],
  // chapter 6
  volcano: ['山の腹が赤く光り、足もとの岩がかすかに温かい。', '霧は熱に押し上げられ、空で灰色に渦を巻く。'],
  ashfield: ['降りつもった灰が、歩くたびに小さく舞い上がる。', '焼けた木々の間を、熱い風が抜けていく。'],
  // chapter 7
  mistmoor: ['一歩先も見えないほど、霧が深い。', '足もとの水たまりに、知らない灯りが揺れている。'],
  deadwood: ['葉を落とした木々が、細い指のように空を指す。', '霧の向こうに、城の影がうっすら見えてきた。'],
  // chapter 8
  loopcastle: ['霧の源、無限ループ城。門はなぜか開いていた。', '同じ廊下を、もう何度も歩いた気がする。'],
  mirrorhall: ['鏡の回廊に、勇者の姿がどこまでも並んでいる。', 'どの鏡の中でも、壁の小さな光が点滅していた。'],
}

/** Display names of the chapter 5–8 foes and bosses, by sprite id (sprites.ts). */
export const FOE_NAMES: Readonly<Record<string, string>> = {
  crab: 'カニ', jellyfish: 'クラゲ', kraken: 'クラーケン',
  fireball: '火の玉', lavaLizard: '溶岩トカゲ', flameDragon: '炎竜',
  wisp: '鬼火', swampFrog: '沼ガエル', mistWitch: '霧の魔女',
  skeleton: '骸骨兵', armorGhost: '鎧の亡霊', demonKing: '魔王「無限ループ」',
}

/** A boss steps out (its HP is the EXP left in the chapter: excite, don't threaten). */
export const BOSS_APPEARS: Readonly<Record<string, Lines>> = {
  kraken: ['洞窟の水たまりが、ぶくぶくと泡を立てた。', 'クラーケンが、長い腕で通り道をふさいでいる。'],
  flameDragon: ['火口の上を、大きな翼の影が横切った。', '炎竜が舞い降りて、熱い息をひとつ吐いた。'],
  mistWitch: ['霧の中に、ぽつりと青白い灯りがともる。', '霧の魔女が、杖の灯りをこちらへ向けた。'],
  demonKing: ['玉座の間に、輪のついた杖の音が響いた。', '魔王「無限ループ」が、ゆっくりと立ち上がる。'],
}

/** A boss falls. The Demon King's fall leads straight into PART1_ENDING. */
export const BOSS_FALLS: Readonly<Record<string, Lines>> = {
  kraken: ['クラーケンは腕をほどき、深い水の底へ帰っていった。', '洞窟に、静かな波の音が戻ってきた。'],
  flameDragon: ['炎竜は翼をたたみ、体の赤い光が静かに消えた。', '火山の風が、少しだけ涼しくなった。'],
  mistWitch: ['杖の灯りがふっと消え、魔女は霧に溶けていった。', '霧の向こうに、城への道がはっきり見えた。'],
  demonKing: ['魔王の冠が床に転がり、杖の輪が砕けた。', 'だが魔王は、最後に空へ手をのばした。'],
}

/** A turn that ended in an error knocks the hero down, by chapter (texts.ts KNOCKDOWN has 1–4). */
export const KNOCKDOWN: Readonly<Record<number, Lines>> = {
  5: ['濡れた岩に足がすべり、勇者は砂の上に転んだ。'],
  6: ['熱い風にあおられて、勇者は灰の上に転んだ。'],
  7: ['ぬかるみに足をとられ、勇者は草の上に転んだ。'],
  8: ['磨かれた床に足がすべり、勇者は石の上に転んだ。'],
}

/**
 * The end of part 1 (WORLD-MAP §2: the Demon King opens a rift in the sky and the mist pours out over the whole world;
 * the hero and the party set out on the world journey). Shown in order after BOSS_FALLS.demonKing:
 * beats[0], beats[1], byRegion[the chapter 8 region], beats[2], byCompanion[the first companion], closing.
 * Every path is the same length (JOURNEY §2.4): only which lines differ.
 */
export const PART1_ENDING = {
  beats: [
    ['倒れる直前、魔王は空に大きな裂け目を開いた。', '霧が、あふれるように流れ出していく。'],
    ['霧は王国を越え、海を越え、世界中へ広がった。', '裂け目の奥で、四角い光がひとつ瞬いた。'],
    ['霧の晴れた王国の空に、まるい月がのぼった。', 'けれど、旅はまだ終わらない。'],
  ],
  byRegion: {
    loopcastle: ['城の長い廊下は、もうどこへもつながっていない。', '同じ道を歩きつづける夜は、終わったのだ。'],
    mirrorhall: ['鏡がいっせいに曇り、映っていた姿が消えた。', '残ったのは、本物の勇者と仲間たちだけ。'],
  },
  /** The first companion to join (journey.ts party: mage, priest or warrior, in seeded order). */
  byCompanion: {
    mage: ['{name}が地図を広げた。', '「霧の行き先、追いかけてみよう」'],
    priest: ['{name}が空を見上げた。', '「霧の届いた先にも、待っている人がいる」'],
    warrior: ['{name}が剣をかつぎ直した。', '「よし。次は世界をひと回りだな」'],
  },
  closing: ['勇者は仲間とともに、世界をめぐる旅に出る。', '第 1 部「霧の王国」 おわり'],
} as const satisfies { beats: readonly Lines[]; byRegion: Record<string, Lines>; byCompanion: Record<string, Lines>; closing: Lines }

/**
 * Travellers met on the road in chapters 5–8 (JOURNEY §2.4 fragments, STORY §1 foreshadowing): three a chapter, the
 * seed picks which one shows. One line each, a traveller's own words.
 */
export const TRAVELLER_LINES: Readonly<Record<number, readonly Lines[]>> = {
  5: [
    ['「岬の灯りは、朝の九時に消えて夕方の六時にともるんだ」'],
    ['「星が四角く並んで見える夜があるだろう？ 窓みたいだよな」'],
    ['「金曜の夜の霧は、潮より早く引いていくんだ」'],
  ],
  6: [
    ['「火山の煙は、なぜか月曜の朝がいちばん重たいらしい」'],
    ['「あの四角い星の並び、昔の人は『夜ふかしの窓』と呼んだそうだ」'],
    ['「灰の荒野で眠ると、いつまでも同じ夢を見るんだって」'],
  ],
  7: [
    ['「霧の中で迷うと、元の場所に戻ってしまう。何度でもね」'],
    ['「湿原の鐘が九つ鳴ると、みんなどこかへ出かけていくんだ」'],
    ['「魔女の灯りは、まばたきみたいに点いたり消えたりするそうだよ」'],
  ],
  8: [
    ['「城の壁で、小さな光が点滅しているのを見たかい？」'],
    ['「あの城では、扉を出ると、また同じ扉の前に立っているらしい」'],
    ['「魔王を倒したら、霧はどこへ行くんだろうね」'],
  ],
}

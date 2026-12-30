/**
 * pixelband クエスト's fixed text for W2-b and W2-c (docs/TONE-SAMPLE.md, STORY §1 and §5): data only, no `$`.
 *
 * Every entry is one or two lines of at most 40 characters once its slots are filled. Slots are `{name}` (a
 * companion's name from the seed, journey.ts `party`), `{cls}` (their class), `{foe}`, `{item}` (a whole item name)
 * and `{noun}` (its shape, ITEM_PARTS.nouns); the caller fills them. Part 1 is plain warm fantasy: no development jokes, no real people, companies or countries, and 「Claude」 only
 * on the first-run pane (STORY §5: the start of part 1). `tests/texts.test.ts` holds the tables to these rules.
 */

export type Lines = readonly [string] | readonly [string, string]

/** Opening of a chapter, by region id (journey.ts REGIONS: two regions a chapter). */
export const REGION_OPENINGS: Readonly<Record<string, Lines>> = {
  // chapter 3
  snowpass: ['風が雪を巻き上げ、足あとはすぐに消えていく。', '峠の向こうで、霧が白く凍りついていた。'],
  icelake: ['凍った湖の上を、月の光がまっすぐ渡っていく。', '氷の下で、何かがゆっくりと眠っている。'],
  // chapter 4
  ruins: ['砂に埋もれた柱が、昔の町の形を残している。', '昼の熱が抜けた夜の砂は、驚くほど冷たい。'],
  oasis: ['砂丘の向こうに水辺が見えては、また消える。', '霧はここで、熱にゆらめく幻に姿を変えた。'],
}

/** Display names of the road foes (chapters 1–4) and the chapter 3–4 bosses, by sprite id (sprites.ts). */
export const FOE_NAMES: Readonly<Record<string, string>> = {
  slime: 'スライム', bat: 'コウモリ',
  iceSlime: '氷スライム', snowWolf: '雪狼', iceGiant: '氷の巨人',
  scorpion: 'サソリ', sandMummy: '砂のミイラ', sandGolem: '砂のゴーレム',
}

/** A boss steps out (its HP is the EXP left in the chapter: excite, don't threaten). */
export const BOSS_APPEARS: Readonly<Record<string, Lines>> = {
  iceGiant: ['吹雪の奥で、山がひとつ立ち上がった。', '氷の巨人が、峠の出口をふさいでいる。'],
  sandGolem: ['遺跡の門の石が、ひとつずつ組み上がっていく。', '砂のゴーレムが、青い目でこちらを見た。'],
}

/** A boss falls. */
export const BOSS_FALLS: Readonly<Record<string, Lines>> = {
  iceGiant: ['氷の巨人が膝をつき、細かな雪になって散った。', '峠に、春のような風がひと筋吹いた。'],
  sandGolem: ['砂のゴーレムは、さらさらと崩れて砂に還った。', '門の奥に、次の道が続いている。'],
}

/** The mid-boss (a turn over 2 minutes): one of the chapter's foes, drawn at 2x with horns. */
export const MIDBOSS_APPEARS: Lines = ['ひときわ大きな{foe}が、角を立てて道をふさいだ。', '長い戦いになりそうだ。']
export const MIDBOSS_FALLS: Lines = ['大きな{foe}が、どさりと倒れた。', '息を整えて、また歩き出す。']

/** A companion joins after a chapter boss (which one and their name come from the seed). */
export const COMPANION_JOINS: Readonly<Record<string, Lines>> = {
  mage: ['「本ばかり読んでいても、霧は晴れないからね」', '{cls}の{name}が仲間に加わった。'],
  priest: ['「祈るだけでは届かない。だから、歩いて行くの」', '{cls}の{name}が仲間に加わった。'],
  warrior: ['「背中は任せろ。前は……そうだな、二人で見よう」', '{cls}の{name}が仲間に加わった。'],
}

/**
 * Item names (JOURNEY §2.5): epithet + material + noun, 「北風の鋼剣」. Materials are the chapter's tier (the same
 * for everyone); epithets are seeded. MATERIALS and both epithet lists match journey.ts (W2-a) word for word.
 */
export const ITEM_PARTS = {
  materials: ['銅', '鉄', '鋼', '銀', '蒼鉄', '紅鋼', '霧銀', '黒鋼'],
  /** By gear sprite id: the shape's noun (a rare form takes its common form's noun). */
  nouns: { swordShort: '短剣', sword: '剣', swordGreat: '大剣', shieldSmall: '小盾', shield: '盾' },
  epithets: ['北風の', '朝露の', '草笛の', '小川の', '夕凪の', '木漏れ日の', '灯火の', '旅路の'],
  rareEpithets: ['流星の', '竜鱗の', '月光の', '暁の', '星詠みの', '精霊の'],
} as const

/** A chest opens: the first line says what it looks like, the second names it. Strength is never shown. */
export const ITEM_FOUND = {
  common: ['宝箱の中に、使いこまれた{noun}があった。', '{item}を手に入れた。'],
  rare: ['宝箱の中に、青い石のはまった{noun}があった。', '{item}を手に入れた。'],
  /** Already owned: the deck gave a copy back. */
  again: ['宝箱の中には、見覚えのある{noun}が入っていた。', '{item}は荷物の奥にしまった。'],
} as const satisfies Record<string, Lines>

/** A turn that ended in an error knocks the hero down, by chapter (the ground they land on). Never a punishment. */
export const KNOCKDOWN: Readonly<Record<number, Lines>> = {
  1: ['足もとをすくわれて、勇者は草の上に転んだ。'],
  2: ['木の根につまずいて、勇者は落ち葉の上に転んだ。'],
  3: ['凍った坂で足がすべり、勇者は雪の上に転んだ。'],
  4: ['崩れた砂に足をとられ、勇者は砂の上に転んだ。'],
}

/** Who helps the hero up: the priest heals, anyone else lends a hand, alone the hero gets up by themself. */
export const RECOVERY: Readonly<Record<string, Lines>> = {
  priest: ['{name}が両手をかざすと、あたたかな光が灯った。', '「大丈夫。転んだぶん、少し強くなれる」'],
  mage: ['{name}が手を差しのべる。', '「休んだら、また行こう」'],
  warrior: ['{name}が笑って、勇者を引っぱり起こした。', '「いい転び方だった。次はもっとうまくいく」'],
  alone: ['しばらく空を見上げてから、勇者は立ち上がった。', '大丈夫。まだ歩ける。'],
}

/** Back after days away (BUILD-STRATEGY §1-12): nothing was lost, and the first turn back is rested. `{days}`: days away. */
export const WELCOME: Lines = ['「おかえり」{days} 日ぶりに、たき火に火が入った。', '何もなくしていない。休んだぶん、体が軽い。']

/** The first-run pane (W2-c): shown once, picks `userConfig.levelUpToast`. */
export const START_PANE = {
  title: '冒険をはじめる',
  intro: ['Claude が働くたびに、勇者は一歩ずつ旅を進める。', 'あなたは見守るだけでいい。冒険の書はここにある。'],
  question: 'レベルが上がったとき、お知らせを出す？',
  on: { label: '通知する', hint: 'Lv が上がるたびに、短いお知らせが出る。' },
  off: { label: 'しない', hint: '冒険の書を開けば、いつでも確かめられる。' },
  start: '冒険をはじめる',
  later: '閉じると「しない」。あとから変えられる。',
} as const

/** The world question (W3-c, v0.7.0): a save from the α–β test world chooses the real world or keeps playing the test one. */
export const WORLD_PANE = {
  real: ['本番の世界を始めると、新しい世界とプロローグから始まる。', 'テストの記録（Lv・実績・装備）は、すべてのセッションで消える。'],
  kept: ['バナーの画像と pixelband の設定、', '冒険の書の設定（通知・入口・HUD）は残る。'],
  realLabel: '本番の世界を始める（テストの記録は消える）',
  testLabel: 'テストの世界を続ける',
  later: ['続けても、設定 › 世界 から本番を始められる。', '押すまで何も変わらない。'],
} as const

/**
 * The prologue (JOURNEY §2.1, TONE-SAMPLE line 1), by origin id (journey.ts ORIGINS): the morning the hero leaves
 * home, and a word from someone staying behind. Shown in 最近 once the world is made, on the first counted turn.
 */
export const PROLOGUES: Readonly<Record<string, Lines>> = {
  smith: ['鍛冶場の火が落ちる朝、あなたは父の打った木剣を腰に差した。', '「行っておいで。帰る場所は、いつもここにある」'],
  bard: ['酒場の灯が消える頃、あなたは古い竪琴と木剣を背負った。', '「いい歌を拾っておいで。最初の一節は、ここで待ってる」'],
  squire: ['磨きかけの鎧を置いて、あなたは木剣一本で城門をくぐった。', '「騎士の位より、確かめたいものがあるのだろう」'],
  hermit: ['森の小屋の戸を閉め、あなたは苔むした杖を木剣に持ちかえた。', '「霧の向こうを見ておいで。木々はちゃんと覚えている」'],
  sailor: ['霧笛の鳴る朝、あなたは網をたたみ、木剣を握って桟橋を離れた。', '「陸の旅も、風を読めば同じさ。帰りの船は出しておく」'],
}

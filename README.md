<p align="center"><img src="docs/media/cover.png" alt="pixelband クエスト。勇者と 3 人の仲間が、火山で炎竜と戦っている" width="100%"></p>

# pixelband クエスト

**日本語**　｜　[English](#english)

Claude Code の入力欄の上に、小さな冒険が住みつく mod です。
**いつもどおり仕事をするだけで、勇者が勝手に旅をして、強くなります。**

![お願いを送ると勇者が走り出し、作業が終わるとボスを倒してレベルが上がる](docs/media/hero.gif)

| 🎮 操作はいらない | 🪙 トークンは 0 | 🏕️ 負けても大丈夫 |
|:---:|:---:|:---:|
| 戦いも装備も全部自動 | Claude に何も送らない | 失敗しても少し進む |

**もくじ**　[はじめ方](#はじめ方)・[画面の見かた](#画面の見かた)・[仕事とゲームのつながり](#仕事とゲームのつながり)・[冒険の書](#冒険の書)・[旅する場所](#旅する場所)・[仲間と装備](#仲間と装備)・[動画](#動画)・[すぐに見てみる](#すぐに見てみる)・[困ったとき](#困ったとき)

---

## はじめ方

### 1. 入れる

ターミナルで、上から順に実行します。

```bash
git clone https://github.com/xNEOxGENESISx/pixelband-quest.git
```

```bash
claude plugin marketplace add ./pixelband-quest/mod
```

```bash
claude plugin install pixelband@pixelband
```

Claude Code が開いていたら、入力欄で `/reload-plugins` と打ちます。

### 2. 景色をクエストにする

入力欄に `/pixelband scene quest` と打ちます。

![コマンドを打つと、桜の景色がクエストの景色に変わる](docs/media/start.gif)

### 3. あとは、いつもどおり

はじめに「冒険をはじめる」という小さな画面が出ます。レベルアップを知らせるかどうかを選んだら、準備は終わりです。

---

## 画面の見かた

![番号つきの画面。1 は冒険の書のボタン、2 は冒険の景色、3 は入力欄、4 は冒険の記録](docs/media/where.png)

| | 場所 | できること |
|:---:|---|---|
| **1** | 「冒険の書 ▸」ボタン | 押すと④が開く。もう一度押すと閉じる |
| **2** | 冒険の景色 | 見るだけ。Claude の動きに合わせて変わる |
| **3** | いつもの入力欄 | 使い方は今までと同じ |
| **4** | 冒険の書 | レベル、ボス、仲間、メダルが見られる |

---

## 仕事とゲームのつながり

![お願いする、Claude が働く、終わる、たまるとレベルアップ、の 4 コマ](docs/media/loop.png)

勇者の動きを見れば、Claude がいま何をしているかがわかります。

| 💤 待っているとき | ⚔️ 働いているとき |
|:---:|:---:|
| ![たき火で休む勇者](docs/media/state-1-idle.gif) | ![森を走って戦う勇者](docs/media/state-2-work.gif) |
| たき火でひと休み | 走って、敵を倒していく |
| **🎁 終わったとき** | **💫 途中で止まったとき** |
| ![宝箱が開いて光る](docs/media/state-3-done.gif) | ![転んだ勇者を僧侶が助ける](docs/media/state-4-stop.gif) |
| コインや宝箱が出る | 転んでも、仲間が起こしてくれる |

---

## 冒険の書

![ボタンを押すと右に冒険の書が開き、冒険、実績、設定を切り替える](docs/media/open.gif)

<table>
<tr><th width="33%">冒険</th><th width="33%">実績</th><th width="33%">設定</th></tr>
<tr><td align="center">いまのレベルとボス</td><td align="center">集めたメダル（いま 56 個）</td><td align="center">見た目、通知、一時停止</td></tr>
<tr>
<td valign="top"><img src="docs/media/panel-adventure.png" alt="冒険タブ。レベル、章とボス、今日の EXP、装備、仲間" width="260"></td>
<td valign="top"><img src="docs/media/panel-ach.png" alt="実績タブ。とったメダルと、もうすぐ届くもの" width="260"></td>
<td valign="top"><img src="docs/media/panel-settings.png" alt="設定タブ。入口、HUD、テーマ、通知、ゲームの一時停止" width="260"></td>
</tr>
</table>

見た目は 2 つあります。設定の「テーマ」で切り替えられます。

| 🌙 月夜 | 📖 手帳 |
|:---:|:---:|
| <img src="docs/media/panel-adventure.png" alt="暗い月夜の見た目" width="300"> | <img src="docs/media/panel-journal.png" alt="明るい紙の手帳の見た目" width="300"> |

---

## 旅する場所

![第 1 章から第 8 章までの土地とボス。7 章と 8 章は準備中](docs/media/chapters.png)

レベルが上がると、ボスを倒して次の土地へ進みます。

| 1 章 キングスライム | 2 章 ささやきの森 |
|:---:|:---:|
| ![キングスライムとの戦い](docs/media/boss-1.gif) | ![コウモリの森を抜ける](docs/media/boss-2.gif) |
| **3 章 氷の巨人** | **4 章 砂のゴーレム** |
| ![氷の巨人との戦い](docs/media/boss-3.gif) | ![砂のゴーレムとの戦い](docs/media/boss-4.gif) |
| **5 章 クラーケン** | **6 章 炎竜** |
| ![クラーケンとの戦い](docs/media/boss-5.gif) | ![炎竜との戦い](docs/media/boss-6.gif) |

---

## 仲間と装備

![勇者、魔法使い、僧侶、戦士と、章ごとに変わる剣と盾](docs/media/collect.png)

| 🤝 仲間が加わる | 🗡️ 宝箱から装備が出る |
|:---:|:---:|
| ![新しい仲間が列に入る](docs/media/event-join.gif) | ![宝箱から剣が浮かび上がる](docs/media/event-drop.gif) |
| **🐂 長い仕事には中ボス** | **🚩 メダルをとると旗が立つ** |
| ![角のある大きなサソリと戦う](docs/media/event-midboss.gif) | ![金色の旗が立つ](docs/media/event-ach.gif) |

名前や出身、加わる仲間の順番は、人によって違います。**進む速さは全員同じです。**

<p align="center"><img src="docs/media/event-prologue.gif" alt="生まれた町を出て、旅を始める勇者" width="70%"><br>はじめての人が最初に見る、旅立ちの場面</p>

---

## 強くなるしくみ

![EXP のもらい方の一覧。お願いを 1 回終えると 10、テストが通ると 3 など](docs/media/exp.png)

使ったトークンの量は関係ありません。短いお願いでも、ちゃんと進みます。

---

## 動画

<a href="docs/media/guide.mp4"><img src="docs/media/video.png" alt="動画で見る。57 秒、音楽つき" width="100%"></a>

画像を押すと動画のページが開きます。そこで再生されないときは、ダウンロードして見てください。

---

## すぐに見てみる

レベルが上がるのを待たずに、名場面を再生できます。**自分の記録は変わりません。**

| 入力欄に打つ | 見られるもの |
|---|---|
| `/pixelband game demo boss` | ボスを倒す |
| `/pixelband game demo levelup` | レベルアップ |
| `/pixelband game demo join` | 仲間が加わる |
| `/pixelband game demo drop` | 宝箱から装備が出る |
| `/pixelband game demo midboss` | 中ボスとの戦い |
| `/pixelband game demo chapter6` | 火山の土地（`chapter3`〜`chapter6`） |
| `/pixelband game demo prologue` | 旅立ちの場面 |

---

## 困ったとき

| こんなとき | こうする |
|---|---|
| 景色が出ない | `/pixelband on` と打つ |
| 景色を別のものにしたい | `/pixelband` と打って、メニューから選ぶ |
| ボタンが見えない | `/pixelband game` と打つと冒険の書が開く |
| 少し休みたい | 冒険の書 → 設定 → ゲーム → 一時停止 |
| 知らせを止めたい | 冒険の書 → 設定 → 通知 → オフにする |
| 全部かくしたい | `/pixelband off` と打つ |
| 最初からやり直したい | `/pixelband game reset` と打つ（確認が出ます） |

<details>
<summary><b>くわしい仕様</b></summary>

| | |
|---|---|
| 版 | 0.7.1 |
| 動く場所 | Claude のデスクトップアプリ（Code タブ）と、ターミナルの `claude`。2.1.287 以上 |
| 言葉 | ゲームの文章は日本語だけ |
| 遊べる範囲 | 第 1 部の 1〜6 章。7〜8 章は準備中（レベルは先に上がり続ける） |
| レベル | 上限 500 |
| 1 日のめやす | 600 EXP。超えた分は 4 分の 1。朝 5 時に戻る |
| EXP 2 倍 | その日の最初の 3 回と、1 時間以上休んだあとの 1 回 |
| 仲間 | 3 人（1〜3 章のボスのあとに 1 人ずつ） |
| 宝箱 | 8 回終えるごとに 1 つ。1 日のめやすを超えると、ゆっくりになる |
| 中ボス | 2 分より長い仕事で出る |
| 実績 | いま 56 個（全部で 100 個の予定） |
| 記録 | 自分のパソコンの中だけ。同時に開いた Claude Code の分も合わせて数える |
| 通信 | なし。Claude にも、ほかのどこにも送らない |

すべての状態と動きは [全状態まとめ](docs/pixelband-quest-states.html)（ダウンロードしてブラウザで開くと動きます）、コマンドの全部は [mod の README](mod/README.md)（英語）にあります。

</details>

<details>
<summary><b>この画像の作り方</b></summary>

冒険の景色と冒険の書の中身は、mod の本物のプログラムから描いています。まわりの Claude Code の画面（会話、入力欄、枠）は、説明のための再現です。文字の形や大きさは、実際のアプリと少し違います。

</details>

---

もとの mod は Furqan Khan さんの [pixelband](https://github.com/furqan-khan07/pixelband) です（MIT ライセンス、[全文](mod/LICENSE)）。

---
---

<a id="english"></a>

<p align="center"><img src="docs/media/en/cover.png" alt="pixelband Quest. The hero and three companions fight the Flame Dragon at the volcano" width="100%"></p>

# English

[日本語](#pixelband-クエスト)　｜　**English**

**pixelband Quest** is a mod that puts a small adventure above the Claude Code prompt.
**Just work the way you always do. The hero travels and grows stronger on their own.**

![You send a request and the hero sets off. When the work is done, the boss falls and the level goes up](docs/media/en/hero.gif)

| 🎮 Hands-free | 🪙 Zero tokens | 🏕️ Safe to fail |
|:---:|:---:|:---:|
| Fights and gear are automatic | Nothing is sent to Claude | A failed turn still moves you on |

> The game's own text is in Japanese only. The guide below gives the English next to each Japanese label.

**Contents**　[Getting started](#getting-started) · [What is where](#what-is-where) · [Your work and the game](#your-work-and-the-game) · [The Adventure Book](#the-adventure-book) · [Places to visit](#places-to-visit) · [Companions and gear](#companions-and-gear) · [Growing stronger](#growing-stronger) · [Video](#video) · [See it right away](#see-it-right-away) · [Help](#help)

---

## Getting started

### 1. Install it

Run these in a terminal, one after another.

```bash
git clone https://github.com/xNEOxGENESISx/pixelband-quest.git
```

```bash
claude plugin marketplace add ./pixelband-quest/mod
```

```bash
claude plugin install pixelband@pixelband
```

If Claude Code was already open, type `/reload-plugins` in the prompt.

### 2. Switch the view to the quest

Type `/pixelband scene quest` in the prompt.

![You type the command, and the cherry blossom view becomes the quest](docs/media/en/start.gif)

### 3. Then work as usual

A small pane called 「冒険をはじめる」 (Start the adventure) opens first. Choose whether you want level-up alerts, and you are ready.

---

## What is where

![A numbered screen. 1 is the Adventure Book button, 2 the adventure, 3 the prompt, 4 your progress](docs/media/en/where.png)

| | Where | What it does |
|:---:|---|---|
| **1** | The 「冒険の書 ▸」 (Adventure Book) button | Opens 4. Press it again to close |
| **2** | The adventure | Just watch. It follows what Claude is doing |
| **3** | Your usual prompt | Works the same as before |
| **4** | The Adventure Book | Your level, boss, companions and medals |

---

## Your work and the game

![Four steps: you ask, Claude works, it is done, it adds up to a level](docs/media/en/loop.png)

One look at the hero tells you what Claude is doing.

| 💤 Waiting | ⚔️ Working |
|:---:|:---:|
| ![The hero rests by a campfire](docs/media/state-1-idle.gif) | ![The hero runs through the woods and fights](docs/media/state-2-work.gif) |
| A rest by the fire | Running and beating foes |
| **🎁 Done** | **💫 Stopped halfway** |
| ![A treasure chest opens and shines](docs/media/state-3-done.gif) | ![The priest helps the fallen hero](docs/media/state-4-stop.gif) |
| Coins and chests appear | A companion helps the hero up |

---

## The Adventure Book

![Pressing the button opens the book on the right, then its three tabs](docs/media/en/open.gif)

**冒険 (Adventure)**: your level, and the boss you are facing

<p align="center"><img src="docs/media/en/panel-adventure.png" alt="The Adventure tab with English notes: level, EXP, chapter, boss, today's EXP, gear, companions" width="620"></p>

**実績 (Achievements)**: the medals you have won, out of 56 for now

<p align="center"><img src="docs/media/en/panel-ach.png" alt="The Achievements tab with English notes: unlocked, medals, coming up next, lists" width="620"></p>

**設定 (Settings)**: the look, the alerts, and a pause button

<p align="center"><img src="docs/media/en/panel-settings.png" alt="The Settings tab with English notes: button, level and EXP, look, alerts, pause, world, status" width="620"></p>

The book has two looks. Switch them with 「テーマ」 (Look) in the settings.

| 🌙 月夜 (Moonlit Night) | 📖 手帳 (Journal) |
|:---:|:---:|
| <img src="docs/media/panel-adventure.png" alt="The dark, moonlit look" width="300"> | <img src="docs/media/panel-journal.png" alt="The light, paper journal look" width="300"> |

---

## Places to visit

![The places and bosses of chapters 1 to 8. Chapters 7 and 8 are coming soon](docs/media/en/chapters.png)

As your level goes up, the hero beats the boss and moves on to the next place.

| Chapter 1: King Slime | Chapter 2: Whispering Woods |
|:---:|:---:|
| ![The fight with the King Slime](docs/media/boss-1.gif) | ![Through the woods full of bats](docs/media/boss-2.gif) |
| **Chapter 3: Ice Giant** | **Chapter 4: Sand Golem** |
| ![The fight with the Ice Giant](docs/media/boss-3.gif) | ![The fight with the Sand Golem](docs/media/boss-4.gif) |
| **Chapter 5: Kraken** | **Chapter 6: Flame Dragon** |
| ![The fight with the Kraken](docs/media/boss-5.gif) | ![The fight with the Flame Dragon](docs/media/boss-6.gif) |

---

## Companions and gear

![The hero, mage, priest and warrior, and the swords and shields of each chapter](docs/media/en/collect.png)

| 🤝 A companion joins | 🗡️ Gear from a chest |
|:---:|:---:|
| ![A new companion joins the line](docs/media/event-join.gif) | ![A sword rises from a chest](docs/media/event-drop.gif) |
| **🐂 Long work brings a mid-boss** | **🚩 A flag for each medal** |
| ![A fight with a big horned scorpion](docs/media/event-midboss.gif) | ![A golden flag goes up](docs/media/event-ach.gif) |

The names, the hero's home and the order of the companions differ from person to person. **Everyone moves on at the same speed.**

<p align="center"><img src="docs/media/event-prologue.gif" alt="The hero leaves the home town and sets out" width="70%"><br>The first thing a new player sees: the hero sets out</p>

---

## Growing stronger

![How you earn EXP: 10 for finishing a request, 3 when tests pass, and more](docs/media/en/exp.png)

The number of tokens you use does not matter. Short requests count too.

---

## Video

<a href="docs/media/en/guide.mp4"><img src="docs/media/en/video.png" alt="Watch the video. 57 seconds, with music" width="100%"></a>

Press the picture to open the video's page. If it does not play there, download it.

---

## See it right away

You can play the best moments without waiting for the next level. **Your own record does not change.**

| Type in the prompt | What you see |
|---|---|
| `/pixelband game demo boss` | A boss falls |
| `/pixelband game demo levelup` | A level up |
| `/pixelband game demo join` | A companion joins |
| `/pixelband game demo drop` | Gear from a chest |
| `/pixelband game demo midboss` | A mid-boss fight |
| `/pixelband game demo chapter6` | The volcano (`chapter3` to `chapter6`) |
| `/pixelband game demo prologue` | The hero sets out |

---

## Help

| When | Do this |
|---|---|
| The view does not show | Type `/pixelband on` |
| You want another view | Type `/pixelband` and pick one from the menu |
| You cannot find the button | Type `/pixelband game` to open the Adventure Book |
| You want a break from the game | 冒険の書 → 設定 (Settings) → ゲーム (Game) → 一時停止 (Pause) |
| You want no alerts | 冒険の書 → 設定 (Settings) → 通知 (Alerts) → オフにする (Turn off) |
| You want to hide everything | Type `/pixelband off` |
| You want to start over | Type `/pixelband game reset` (it asks you to confirm) |

<details>
<summary><b>Details</b></summary>

| | |
|---|---|
| Version | 0.7.1 |
| Runs in | The Claude desktop app (Code tab) and `claude` in a terminal, 2.1.287 or later |
| Language | The game's text is in Japanese only |
| Ready to play | Part 1, chapters 1 to 6. Chapters 7 and 8 are coming (your level keeps going up meanwhile) |
| Level | Up to 500 |
| A day's pace | 600 EXP. Past that you earn a quarter. It starts again at 5 a.m. |
| Double EXP | The first 3 turns of the day, and 1 turn after a break of an hour or more |
| Companions | 3, one after each boss of chapters 1 to 3 |
| Chests | One every 8 finished requests, and fewer once you pass the day's pace |
| Mid-boss | Appears when the work takes more than 2 minutes |
| Achievements | 56 for now (100 planned) |
| Your record | Stays on your computer. Claude Code windows open at the same time all count |
| Network | None. Nothing is sent to Claude or anywhere else |

[The page of every state](docs/pixelband-quest-states.html) plays all the motions (in Japanese; download it and open it in a browser). [The mod's README](mod/README.md) lists every command, in English.

</details>

<details>
<summary><b>How these pictures are made</b></summary>

The adventure and the inside of the Adventure Book are drawn by the mod's real code. The Claude Code window around them (chat, prompt, frame) is a drawing for this guide. Letters look a little different in the real app.

</details>

---

The original mod is [pixelband](https://github.com/furqan-khan07/pixelband) by Furqan Khan (MIT license, [full text](mod/LICENSE)).

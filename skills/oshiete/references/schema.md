# 定義（survey.json）の書き方

`oshiete check` が検査する。**迷ったら `examples/sample.survey.json`（5 問）と `examples/showcase.survey.json`（全 type）を、そのまま真似る。**

## 全体

```json
{
  "id": "customer-hearing",
  "title": "業務の進め方についてのヒアリング",
  "description": "5 問・約 3 分です。**正解はありません。**",
  "layout": "question",
  "returnTo": "書き出したファイルを、○○（xxx@example.com）へメールで送ってください。",
  "thanks": "ご協力ありがとうございました。",
  "purpose": "（AI 用）このアンケートで決めたいこと",
  "sections": [
    { "title": "いまのやり方", "description": "（任意）節の説明。Markdown", "questions": [ /* … */ ] }
  ]
}
```

| キー | 内容 |
| --- | --- |
| `id`（必須） | 英小文字・数字・ハイフン、48 字以内。ブラウザの保存の名前にもなるので、**回ごとに変える**（`-r2`） |
| `title`（必須） | 題 |
| `description` | 導入の説明（**Markdown**） |
| `layout` | `question`（既定。1 問ずつ）／`section`（節ごと）／`all`（全部を 1 ページ。短いときだけ） |
| `returnTo` | 書き出したファイルの送り先の案内（完了画面に出る） |
| `thanks` | 完了画面のお礼 |
| `theme.accent` | 強調色（例 `"#2f6fed"`） |
| `estimateMinutes` | 所要時間の表示を、自分で決める（省略で、質問から自動計算） |
| `comments` | `false` で、すべての「補足を書く」を消す |
| `askRespondent` | `false` で、書き出し時の「回答者名」を消す |
| `sections[]` / `questions[]` | 節の配列。節が要らなければ、`questions` だけを書く |
| `round` `parent` | 聞き直し用（`followup` が付ける） |

**AI 専用のキー**：`intent` `purpose` `audience` `notes` と、`_` で始まるキー。顧客に渡る HTML には入らない。

## 質問に共通のキー

| キー | 内容 |
| --- | --- |
| `id`（必須） | 英字で始まる英数字・`_`・`-`、40 字以内。回答ファイルのキーになる。**あとから変えない** |
| `type`（必須） | 下の表 |
| `title` | 質問文（インライン Markdown：`**太字**`・`` `code` ``） |
| `description` | 補足の説明。**ブロックの Markdown**（見出し・箇条書き・表・コード・画像・` ```mermaid `・` ```drawio `） |
| `required` | `true` で必須（答えるまで次へ進めない）。**本当に必要なものだけ** |
| `allowPass` | 「わからない」「答えたくない」のボタン。既定は、必須でなければ出る |
| `comment` | 「＋補足を書く」。選択式では、既定で出る。`false` で消す |
| `showIf` | 条件（下） |
| `intent` | （AI 用）なぜ聞くか |

## type 一覧

| type | 使いどころ | 主なキー |
| --- | --- | --- |
| `single` | 1 つ選ぶ | `options` `allowOther` `otherLabel` `style`（`cards`／`list`／`dropdown`）`recommended` `why` `reversible` |
| `multi` | 複数選ぶ | `options` `min` `max` `allowOther`、選択肢の `exclusive`（「特になし」） |
| `yesno` | はい／いいえ | `yesLabel` `noLabel` |
| `scale` | 段階で答える | `min`(1) `max`(5) `minLabel` `maxLabel` `labels[]` `style`（`buttons`／`stars`／`slider`）。0〜10 の NPS は `min:0 max:10` |
| `rank` | 順位をつける | `options` `top`（上位 N 個だけ） |
| `matrix` | 行ごとに、同じ段階で答える | `rows` `columns` `multiple` |
| `allocate` | 合計 N を配分する | `options` `total`(100) `step`(5) `unit`(`%`) |
| `text` | 自由記述 | `multiline` `maxLength` `minLength` `placeholder` `inputType`（`text`／`email`／`tel`／`url`） |
| `number` | 数 | `unit` `min` `max` `step` |
| `date` | 日付 | |
| `compare` | **デザイン・案を並べて比べる**（画面・図・文章の案を、プレビューつきで 1 つ選ぶ） | `options[].preview` `pick`（`one`／`multi`） `columns`（1〜4）`recommended` `why` `allowMore` |
| `list` | 思いつくだけ書き出す | `min` `max`(10) `placeholder` |
| `info` | 説明だけ（答えない） | `tone`（`info`／`tip`／`warn`）、`description` |

### compare（デザイン・案の比較）

画面の案・図・文章の案を、**プレビューつきで並べて**、選んでもらう（参考：[pi-design-deck](https://github.com/nicobailon/pi-design-deck)）。2〜8 案。

```json
{
  "id": "design", "type": "compare", "title": "申請画面は、どのデザインが良いですか？",
  "columns": 3, "recommended": "list", "why": "件数が多い業務では、一覧の方が速く探せます。",
  "options": [
    { "id": "list", "label": "案 A：一覧", "description": "表で、たくさんを一度に見る",
      "pros": ["件数が多くても探しやすい"], "cons": ["スマホでは横が窮屈"],
      "aside": "**向いている人**：毎日、大量に処理する担当者。",
      "preview": [
        { "type": "image", "src": "img/list.png", "alt": "一覧の画面", "caption": "PC 表示" },
        { "type": "html", "content": "<div style='padding:12px'>…</div>", "height": 260 },
        { "type": "mermaid", "content": "flowchart LR\n  A[一覧] --> B[詳細]" },
        { "type": "code", "lang": "css", "code": ":root { --accent: #60a5fa; }" },
        { "type": "markdown", "content": "**メモ**：…" }
      ] }
  ]
}
```

| プレビューの種類 | 必須 | 内容 |
| --- | --- | --- |
| `image` | `src` | 画像。相対パス（`survey.json` が基準）は HTML に埋め込まれる。`alt` `caption` |
| `html` | `content` | **UI のモック**（インライン CSS の HTML）。**スクリプトは動かない**隔離した枠で表示。`height`（120〜900、既定 280） |
| `mermaid` | `content` | 図 |
| `code` | `code` | コード（`lang` は表示用のラベル） |
| `markdown` | `content` | Markdown（表・箇条書き） |

`preview` に文字列を書くと、`markdown` 1 つになる。1 案に 1〜8 個、混ぜてよい。

- **`html` のモック**に画像を入れるときは、**data URI かインライン SVG**を使う（`<img src="相対パス">` は、埋め込まれない。`check` が警告する）。外部の CSS・フォント・画像は、読み込まれない。
- 案の `aside`（Markdown）は、プレビューの下の説明。`pros` / `cons` は、短い文の配列。
- 相手は、**プレビューを拡大**（ズーム・ドラッグ）でき、**ピン付きコメント**（プレビューの気になる位置に、番号つきのコメント）と、**案ごとの意見**（選ばなかった案にも）を書ける。**選ばなくても**、意見とピンは回答ファイルに残る。
- **AI モードでは、「別の案を見たい」ボタンが出る**（`allowMore: false` で消せる）。相手が押すと、あなたの `poll` に `kind: "more"` が届き、`apply` の `addOptions` で案を足す（`references/live.md`）。
- 回答ファイルには、選んだ案・案ごとの意見・ピン（`opt`・`block`・位置 `x` `y`（%）・`text`・`where`（「案 A・画像 2」））が入る。

### 選択肢

`options` は、文字列の配列でもよい（`["毎日","週1"]` → id は `o1` `o2`）。**回答ファイルに残るのは id なので、あとで並べ替える・追加する定義では、`{"id":"daily","label":"毎日"}` と、id を書く。**

```json
{ "id": "excel", "label": "Excel", "description": "インライン Markdown の説明", "image": "img/excel.png",
  "pros": ["早い"], "cons": ["確認が浅い"], "other": false, "exclusive": false }
```

- `image`：相対パス（`survey.json` のあるディレクトリが基準）。HTML に埋め込まれる。
- `other: true`：選ぶと、自由記述の入力欄が出る。`allowOther: true` でも足せる。
- `recommended: "id"`（質問に付ける）＋ `why`：**おすすめ**を示す。**選択肢に差があり、理由を示した方が判断の助けになるときだけ**。正解のある質問・誘導になる質問には付けない。

## Markdown と図・画像

`description`（質問・節・survey）と、選択肢の `description`（インラインだけ）に書ける。

````markdown
### 見出し（質問の中では、小さい見出し）

| 項目 | 内容 |
|---|---|
| 費用 | 月額 1 万円 |

![画面のイメージ](img/screen.png)

```mermaid
flowchart LR
  A[申請] --> B{金額}
  B -- 10万円未満 --> C[課長]
```

> [!NOTE]
> 注意書き。`TIP` `IMPORTANT` `WARNING` `CAUTION` もある。
````

- 画像は、`build` / `open` が、**data URI として HTML に埋め込む**（相手の環境に、画像のファイルは要らない）。1 枚 1.5MB を超えると警告。http(s) の画像は、**ネットにつながらない相手には、表示されない**（警告が出る）。
- Mermaid は、使う定義にだけ、描画ライブラリ（約 5.5MB）が同梱される。図が要らないときは、書かない。
- draw.io の図（スイムレーン・シーケンス図など）は、` ```drawio ` に XML を書く。**同梱するライブラリはなく、`check` も XML を検査しない**（画面が、ブラウザの中で描く）。書式・使える図形・上限は `references/drawio.md`。質問文・選択肢の説明（インライン）には書けない。
- HTML の `<script>` などは、書いても出ない。

## 条件（showIf）

前の質問の回答で、質問（または節）を出し分ける。**参照できるのは、前にある質問だけ。**

```json
{ "showIf": { "q": "tool", "is": "excel" } }
{ "showIf": { "all": [ { "q": "load", "gte": 4 }, { "q": "pain", "includes": "double" } ] } }
```

演算子（1 つの条件に、ちょうど 1 つ）：`is` `isNot` `in`（配列のどれか）`includes`（`multi` に含まれる）`gt` `gte` `lt` `lte` `answered`（`true`／`false`）。組み合わせ：`all` `any` `not`。`matrix` の行は `{ "q": "grid", "row": "r1", "is": "c2" }`。

条件で隠れた質問の回答は、書き出されず（`skipped`）、後ろの条件にも効かない。

## 回答ファイルの状態

質問ごとに、`answered`（回答）・`partial`（途中）・`unknown`（わからない）・`declined`（答えたくない）・`unanswered`（未回答）・`skipped`（条件で非表示）。

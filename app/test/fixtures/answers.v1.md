# 互換性の確認（全種類） — 回答

- アンケート: `fixture-all`
- 回答者: 山田
- 状態: 完了
- 進み具合: 回答 11・わからない 0・答えたくない 1・途中 0・未回答 1（全 13 問）
- 書き出し: 2026-01-02T03:04:05.000Z

## 基本

### 1. 頻度  `freq`

- [ ] 毎日
- [ ] 週 1
- [x] **その他：たまに**

> 補足: 月に数回です

### 2. 使う機能  `feat`

- [x] **A**
- [ ] B
- [ ] 特になし
- [x] **その他：独自の機能**

### 3. 満足ですか  `ok`

- [x] **はい！**
- [ ] いいえ

### 4. 満足度  `sat`

1 ・ 2 ・ 3 ・ 4 ・ **【5】**
（1 = 不満、5 = 満足）

### 5. 自由に  `memo`

> 1 行目
> ```js
> x
> ```

### 6. 年齢  `age`

（答えたくない）

### 7. いつから  `when`

**2025-04-01**

## 深掘り

### 8. 重視する順  `rk`

1. 見た目
2. 速さ

（順位をつけなかった項目：安さ）

### 9. 評価  `mx`

| | 悪い | 良い |
|---|:-:|:-:|
| 速さ |  | **●** |
| 見た目 | **●** |  |

### 10. 予算の配分  `al`

- 開発：70%
- 運用：30%

### 11. 困りごと  `ls`

1. 遅い
2. 高い

### 12. どのデザインが良いですか？  `ui`

- [x] **案 A**
- [ ] 案 B
  - 意見：シンプルすぎる
- [ ] 案 C

**ピン付きコメント**（プレビューの位置は、左上を 0%・右下を 100% とした割合）

1. 【案 A・画像 2（左から 62.5%・上から 18%）】ロゴが小さい
2. 【案 A・図（左から 5%・上から 5%）】図が細かい

> 補足: Aが良い

### 13. 複数選ぶ  `ui2`

（未回答）

- [ ] P
- [ ] Q
  - 意見：意見だけ

**ピン付きコメント**（プレビューの位置は、左上を 0%・右下を 100% とした割合）

1. 【P・説明（左から 100%・上から 0%）】端

---

## 構造化データ

上の回答と同じ内容の JSON です（oshiete が読み戻すためのもの。編集しないでください。上の読める部分だけを直しても、読み戻されません）。

````json oshiete-answers
{
  "format": "oshiete.answers/1",
  "survey": {
    "id": "fixture-all",
    "title": "互換性の確認（全種類）",
    "round": 1,
    "hash": "16ef3144af426e",
    "version": "2"
  },
  "respondent": {
    "name": "山田"
  },
  "status": "complete",
  "progress": {
    "total": 13,
    "requiredMissing": 0,
    "answered": 11,
    "unknown": 0,
    "declined": 1,
    "partial": 0,
    "unanswered": 1,
    "skipped": 0
  },
  "startedAt": "2026-01-01T00:00:00.000Z",
  "updatedAt": "2026-01-02T00:00:00.000Z",
  "exportedAt": "2026-01-02T03:04:05.000Z",
  "answers": [
    {
      "id": "freq",
      "section": "基本",
      "type": "single",
      "question": "頻度",
      "status": "answered",
      "value": "x",
      "text": "その他：たまに",
      "other": "たまに",
      "comment": "月に数回です"
    },
    {
      "id": "feat",
      "section": "基本",
      "type": "multi",
      "question": "使う機能",
      "status": "answered",
      "value": [
        "o1",
        "other"
      ],
      "text": "A、その他：独自の機能",
      "other": "独自の機能"
    },
    {
      "id": "ok",
      "section": "基本",
      "type": "yesno",
      "question": "満足ですか",
      "status": "answered",
      "value": "yes",
      "text": "はい！"
    },
    {
      "id": "sat",
      "section": "基本",
      "type": "scale",
      "question": "満足度",
      "status": "answered",
      "value": 5,
      "text": "5 / 5（満足）"
    },
    {
      "id": "memo",
      "section": "基本",
      "type": "text",
      "question": "自由に",
      "status": "answered",
      "value": "1 行目\n```js\nx\n```",
      "text": "1 行目\n```js\nx\n```"
    },
    {
      "id": "age",
      "section": "基本",
      "type": "number",
      "question": "年齢",
      "status": "declined"
    },
    {
      "id": "when",
      "section": "基本",
      "type": "date",
      "question": "いつから",
      "status": "answered",
      "value": "2025-04-01",
      "text": "2025-04-01"
    },
    {
      "id": "rk",
      "section": "深掘り",
      "type": "rank",
      "question": "重視する順",
      "status": "answered",
      "value": [
        "o3",
        "o1"
      ],
      "text": "1. 見た目\n2. 速さ"
    },
    {
      "id": "mx",
      "section": "深掘り",
      "type": "matrix",
      "question": "評価",
      "status": "answered",
      "value": {
        "o1": "o2",
        "o2": "o1"
      },
      "text": "速さ：良い\n見た目：悪い"
    },
    {
      "id": "al",
      "section": "深掘り",
      "type": "allocate",
      "question": "予算の配分",
      "status": "answered",
      "value": {
        "o1": 70,
        "o2": 30
      },
      "text": "開発：70%\n運用：30%"
    },
    {
      "id": "ls",
      "section": "深掘り",
      "type": "list",
      "question": "困りごと",
      "status": "answered",
      "value": [
        "遅い",
        "高い"
      ],
      "text": "1. 遅い\n2. 高い"
    },
    {
      "id": "ui",
      "section": "深掘り",
      "type": "compare",
      "question": "どのデザインが良いですか？",
      "status": "answered",
      "value": "a",
      "text": "案 A",
      "comment": "Aが良い",
      "notes": {
        "b": "シンプルすぎる"
      },
      "pins": [
        {
          "opt": "a",
          "block": 1,
          "x": 62.5,
          "y": 18,
          "text": "ロゴが小さい",
          "where": "案 A・画像 2"
        },
        {
          "opt": "a",
          "block": 2,
          "x": 5,
          "y": 5,
          "text": "図が細かい",
          "where": "案 A・図"
        }
      ]
    },
    {
      "id": "ui2",
      "section": "深掘り",
      "type": "compare",
      "question": "複数選ぶ",
      "status": "unanswered",
      "notes": {
        "q": "意見だけ"
      },
      "pins": [
        {
          "opt": "p",
          "block": 0,
          "x": 100,
          "y": 0,
          "text": "端",
          "where": "P・説明"
        }
      ]
    }
  ]
}
````

# 設計原則の参考（okite-ai より）

ソースコードと設計を考えるときの、**このプロジェクトに合う原則**を、[j5ik2o/okite-ai の skills](https://github.com/j5ik2o/okite-ai/tree/main/skills) から選んでまとめた。
各原則は、「要点」→「oshiete での適用（具体）」→「当てはめない所」の順に書く。**原則は、判断の道具であり、目的ではない**（okite-ai の各スキルも「過剰適用を避ける」を、明記している）。

読んだスキル（16。長いものは、冒頭〜300 行まで）：`parse-dont-validate`・`domain-primitives-and-always-valid`・`when-to-wrap-primitives`・`tell-dont-ask`・`law-of-demeter`・`first-class-collection`・`error-handling`・`error-classification`・`intent-based-dedup`・`backward-compat-governance`・`package-design`・`ddd-module-pattern`・`domain-model-first`・`clean-architecture`・`repository-design`・`aggregate-design`。

## 選んだ原則の一覧

| # | 原則 | 効く所 | 優先 |
| --- | --- | --- | --- |
| 1 | Parse, Don't Validate | 境界（CLI の stdin・HTTP・回答ファイル・localStorage・AI が書く定義） | **高** |
| 2 | Always-Valid / Domain Primitives（ほどほどに） | `Survey`・ID 類・`Percent` | **高** |
| 3 | Tell, Don't Ask ＋ デメテルの法則 | `Survey`・`AnswerSheet`・画面のコンポーネント | **高** |
| 4 | First Class Collection | 質問の一覧・回答の一覧・round の一覧 | 中 |
| 5 | エラーの分類（Error / Defect / Fault / Failure） | CLI・サーバー・画面の失敗の扱い | **高** |
| 6 | 意図ベースの共通化（DRY の誤用を避ける） | 質問の種類ごとのコード・`read` と `poll` の要約 | 中 |
| 7 | 後方互換性ガバナンス | 回答ファイル・定義・CLI の JSON・配布した HTML | **高** |
| 8 | ドメイン語彙のモジュール／パッケージ設計 | `app/src/` の構成 | 中 |
| 9 | ドメインモデル中心の開発手順 ＋ インメモリ実装 | テストの順序・`SessionRepository` | 中 |
| 10 | 軽いポート＆アダプタ（クリーンアーキテクチャの要点だけ） | CLI・サーバー・画面の依存の向き | 中 |
| 11 | 集約とリポジトリ（`Session` だけ） | AI モードの保存 | 低〜中 |

当てはめないもの：[末尾](#当てはめないもの)。

## 用語（ユビキタス言語）

コード・ドキュメント・UI の用語を、そろえる。**英語の識別子は右の列、日本語の UI・文書は左の列。**

| 日本語 | 識別子 | 意味 |
| --- | --- | --- |
| アンケート（定義） | `Survey` | 質問の集まり。`oshiete.survey/1`。**AI が書き、顧客は編集しない** |
| 節 | `Section` | 質問のまとまり。AI モードでは、round ごとに足される |
| 質問 | `Question` | 13 種類（`type`）。`info` は答えない |
| 選択肢・案 | `Option` | `single`/`multi`/`rank`/`allocate`/`compare` の候補 |
| 回答 | `Answer` | 1 つの質問への答え（値・補足・わからない・案ごとの意見・ピン） |
| 回答シート | `AnswerSheet` | 1 回の回答者の、全質問の `Answer` ＋ 回答者名・時刻 |
| 回答ファイル | `AnswersDoc` | `AnswerSheet` の書き出し（`.md`＋末尾の JSON）。`oshiete.answers/1` |
| セッション | `Session` | AI モードの 1 つのアンケート（定義・回答シート・round・終了） |
| 往復 | `Round` | 「AI に送る」（または「別の案を見たい」）1 回分 |
| ピン | `Pin` | `compare` のプレビューに立てる、位置つきコメント |

「回答」と「回答ファイル」、「定義」と「HTML」を混ぜない（HTML は、定義＋画面の**配布形**であって、定義そのものではない）。

---

## 1. Parse, Don't Validate

**要点**：チェックして結果を捨てる（`validate(x): void`）のではなく、**チェック結果を型で持つ**（`parse(x): Valid`）。入力の検証は**境界で 1 回、完全に**行い（shotgun parsing を避ける）、内側は型を信頼する。

**oshiete での適用**

- **境界**は 5 つ：①CLI の標準入力（`apply` の JSON）、②サーバーの HTTP body（`PUT state`・`POST submit`・`POST more`）、③回答ファイル（`.md`/`.json`）、④`localStorage` の復元、⑤AI が書く定義（`survey.json`）。
- 5 つとも、`unknown` を受け、**zod のスキーマで parse して、型つきの値（または `Result` の失敗）にする**。内側の関数は、`unknown` や `as` を、受け取らない・使わない。
- 定義は、`parseSurvey(raw: unknown): Result<Survey, SurveyIssue[]>`（今の `normalizeSurvey`）。**`Survey` を持っている＝検査済み**（`options` が 2 個以上・`id` が一意・`showIf` の参照先がある、など）。画面の描画・回答の判定・書き出しは、`Survey` だけを受ける。
- 回答ファイルは、`parseAnswersFile(text): Result<AnswersDoc, …>` → `importAnswers(survey, doc): { sheet: AnswerSheet, ignored[], … }`。**定義に合わない回答は、parse の結果として「無視した」と返す**（途中で例外にしない）。
- ✗ 避ける：`isValidX(x): boolean` を呼んだあとで、同じ `x` を、そのまま使う／「ここには来ないはず」のコメント／`if (!q.options) return`（`Survey` なら、`options` は必ずある）。

**当てはめない所**：画面の入力途中の値（`partial` を許す。回答は、途中の状態も正しい状態）。ホットパスの再検証の回避だけを目的に、型を増やさない。

## 2. Always-Valid ／ Domain Primitives（ほどほどに）

**要点**：存在するオブジェクトは、有効である。ただし、**すべてをラップしない**（`when-to-wrap-primitives`：不変条件・取り違えリスク・ドメイン操作・不可分な値・使う箇所の数、で判断する）。

**oshiete での判断**

| 値 | ラップ | 理由・形 |
| --- | --- | --- |
| `QuestionId` / `OptionId` / `SectionId` / `SessionId` / `SurveyId` | **する**（軽量：branded type） | すべて `string` だが、**取り違えると静かに壊れる**（ピンの `opt`〔`OptionId`〕と質問 id、`rows` と `columns` の id）。`parseQuestionId(s): Result<QuestionId, …>`（正規表現の不変条件あり） |
| `SurveyHash` | する（branded） | 「顧客に見える内容のハッシュ」だけを、入れる。生の文字列と比較しない |
| `Percent`（ピンの `x`・`y`） | **する**（構築時検証：0〜100・小数 1 桁に丸め） | 不変条件がある |
| `Token`（AI モードの合言葉） | する（branded） | ログ・URL に漏れる事故を、型で見つけやすくする |
| `title`・`label`・`description`・`placeholder` | **しない** | 不変条件もドメイン操作もない（ラップのしすぎ＝Value Object Obsession） |
| ISO 時刻の文字列 | しない（`Date` の変換は、境界で） | 検証は parse で十分 |

- 作り方は、**スマートコンストラクタ（`parseXxx`）だけ**。`as QuestionId` は、その中以外では書かない（biome の lint か、レビューで見る）。
- 同じ `string` が 2 つ以上並ぶ関数引数を見つけたら、ラップの候補（`pinWhere(q, pin)` のように、オブジェクトで渡す形でも、取り違えは防げる）。

## 3. Tell, Don't Ask ＋ デメテルの法則

**要点**：状態を取り出して外で判断せず、**データを持つものに命じる**。`a.b.c.d` と、内部構造をたどらない（友人の友人に話しかけない）。

**oshiete での適用**

- **質問の種類ごとの `switch (q.type)` を、種類ごとのモジュールに寄せる**。今の `core.js` は、`normalizeQuestion`・`valueState`・`valueText`・`cleanValue`・`partialReason`・`answerLines`… で、同じ `switch` を、6 回、繰り返している（＝種類を足すたびに、6 か所を直す）。
  ```ts
  // 種類ごとに 1 ファイル（src/shared/question/single.ts …）。全種類で同じ形
  interface QuestionKind<Q extends Question> {
    parse(raw: unknown, at: Path): Result<Q, Issue[]>;      // 定義の検査
    stateOf(q: Q, a: Answer | undefined): ValueState;       // empty | partial | complete
    textOf(q: Q, a: Answer): string;                         // 回答の文字表現
    clean(q: Q, a: Answer): AnswerValue;                     // 書き出す値
    markdown(q: Q, e: AnswerEntry): string[];                // 回答ファイル（.md）の行
  }
  const kinds: { [K in QuestionType]: QuestionKind<Extract<Question, { type: K }>> } = { … };
  ```
  `kinds` を `{ [K in QuestionType]: … }` にすると、**種類を足して、実装を忘れると、型エラーになる**（網羅性）。画面の側も、同じ形（`questionViews: { [K in QuestionType]: ComponentType<…> }`）。
- **画面のコンポーネントは、`survey.sections[i].questions[j].options.find(…)` と、内部をたどらない**。`Survey` に、「質問の一覧（`questions`）・id で引く（`question(id)`）・表示中の質問（`visible(sheet)`）・ページ（`pages(layout, sheet)`）」を、**用意する**（3・4 を参照）。
- **回答の状態判定は、1 か所**（`AnswerSheet.statusOf(survey, id)`）。画面の「必須です」・確認画面のタグ・書き出し・`followup` が、同じ関数を呼ぶ（今も `core.statusOf` を共有している。**これを崩さない**）。
- 状態を持つ画面の側（zustand のストア）は、`set(answers)` のような**素の setter ではなく、意図を表す操作**（`answer(qid, patch)`・`pass(qid, kind)`・`addPin(qid, pin)`・`importSheet(sheet)`）を公開する。操作の中で、「`pass` は、値を選び直すと外れる」などの規則を守る。

**当てはめない所**：表示のための値の取り出し（DTO・`AnswersDoc` から文字を読む・`zod` の parse 結果の参照）。データ構造（`Survey`・`AnswersDoc` の JSON）の中を、読むのは、よい。**getter だけを大量に増やして「命じる」を装わない**（デメテルの「ラッパーメソッドの爆発」。委譲は 3 個まで）。

## 4. First Class Collection

**要点**：コレクションに名前があり、集計・絞り込み・検証をするなら、**その操作を持つ型**にする。コレクション以外のフィールドを、持たない。不変。

**oshiete での適用**

| コレクション | 型 | 持たせる操作 |
| --- | --- | --- |
| `Survey` の質問の一覧 | `Questions`（`Survey` の内側） | `byId`・`visible(sheet)`・`pages(layout)`・`numbering(sheet)`（Q1…の通し番号）・`ids()` |
| 回答の一覧 | `AnswerSheet` | `answer(qid)`・`with(qid, patch)`（新しい `AnswerSheet` を返す）・`progress(survey)`・`missingRequired(survey)`・`toDoc(survey)` |
| セッションの往復 | `Rounds`（`Session` の内側） | `pending()`・`oldestPending()`・`apply(n)`・`next()` |

- **不変**にする：`AnswerSheet.with(…)` は、新しい値を返す（React・zustand の更新とも相性がよい。`Object.freeze` ではなく、`readonly` の型と、コピーで十分）。
- 「`Map` ＋ ばらばらの関数」で、始めてもよい。**同じ操作が 2 か所以上に出たら、型にする**。

## 5. エラーの分類（Error / Defect / Fault / Failure）

**要点**：失敗を、**呼び出し元が対処できるか**で分ける。ごちゃまぜに `catch` しない。

| 分類 | oshiete の例 | 扱い |
| --- | --- | --- |
| **Error**（想定内・呼び出し元が対処） | 定義の誤り（AI が書いた `survey.json`）・`apply` の検査の失敗・回答ファイルの形式違い・必須の未回答・`showIf` の参照ミス | **`Result` で返す**（`{ ok:false, errors:[…] }`）。CLI は終了コード 1 と JSON。画面は、日本語で、その場に出す。**例外にしない** |
| **Defect**（契約違反・バグ） | `switch` に来ないはずの `type`・parse 済みなのに `options` が無い・存在しない `round` を内部が参照 | **`assertNever` / `invariant` で、即、止める**（握りつぶさない）。テストで見つける |
| **Fault**（異常な状態・回復不能に近い） | 保存先のディスクに書けない・ポートが使えない・`localStorage` が使えない・SSE の切断・サーバーの pid が消えた | **隔離して、縮退する**：`localStorage` が使えない→メモリだけで動き、常時の警告（今の実装）／SSE→再接続を、画面に出す／サーバー→起動し直し |
| **Failure**（機能の喪失） | サーバーが落ちて、画面が AI に届かない | **ユーザーに見せる**（「AI につながっていません」）。回答は、ブラウザに残す（失わない） |

- **`Result` は、自前の小さな判別共用体**（`type Result<T, E> = { ok: true; value: T } | { ok: false; errors: E[] }`）。CLI の出力の `ok` と、同じ形にそろえる。新しい依存（`neverthrow` など）は、単体 HTML のサイズが増えるので、入れない。
- ✗ 避ける：`try { … } catch {}`（空の catch）・`catch (e) { return null }`・Error と Defect を、同じ `catch` で、まとめて飲む。**`catch` は、Fault を縮退させる所だけ**に、書く（`localStorage`・`fetch`・ファイル I/O）。
- 失敗の型は、**文字列ではなく、判別共用体**（`{ kind: 'unknown-question', id }`）。画面・CLI が、`kind` で、文面を作る（文言を、ドメインの中に、埋め込まない）。

## 6. 意図ベースの共通化

**要点**：字面が同じでも、**変更理由（意図）が違えば、共通化しない**。共通関数に `if (type == …)` やフラグが増えたら、誤った共通化の兆候。

**oshiete での判断**

- **共通化する（意図が同じ）**：`read`（オフラインの回答を読む）と `poll`（AI モードの送信を読む）が出す **`digest`**（AI が回答を読むための要約）／回答の状態判定（`statusOf`）／定義の検査（CLI・サーバー・画面が、同じ `parseSurvey`）。
- **共通化しない（意図が違う）**：
  - **回答ファイル（`.md`）の行**と、**画面の確認画面の行**と、**`digest`**。どれも「回答を文字にする」が、読み手が違う（顧客が読み返す／顧客が直す／AI が読む）。変更理由が別。`textOf`（値の文字表現）だけを共有し、見出し・並びは、別にする。
  - **`single` / `multi` / `compare` の選択肢のカード**。字面は似るが、`compare` は、プレビュー・ピン・意見・別案の要求を持つ。`compare` を、`single` の分岐として入れない（別のコンポーネント。小さな部品だけを共有：ラジオ印・「おすすめ」バッジ）。
  - **サーバーの `survey.json`（intent つき）**と、**顧客向けの定義**（`stripForCustomer` 済み）。型を分ける（`Survey` と `CustomerSurvey`）。
- 判断の質問：①一方の仕様が変わると、もう一方も同じ理由で変わるか。②両方の文脈で通じる名前が付けられるか（`process`・`format`・`render` と、汎用の名前しか付かないなら、意図が違う）。

## 7. 後方互換性ガバナンス

**要点**：互換性を、**契約（仕様）＋テスト＋撤去計画**として管理する。互換のための `if` を、コード全体に散らさず、**1 か所のアダプタに局所化**する。

**oshiete の「公開する契約」**（顧客の手元・AI のスキル・過去の回答に、残る）：

| 契約 | 壊すと何が起きるか |
| --- | --- |
| 回答ファイル `oshiete.answers/1`（`.md` 末尾の JSON） | **顧客の手元にある古い HTML が書き出した回答**を、新しい CLI が読めなくなる。「続きから」の読み込みも壊れる |
| 定義 `oshiete.survey/1` | AI が過去に書いた `survey.json`・`SKILL.md` / `references/schema.md` の例が、壊れる |
| CLI の出力 JSON（`poll`・`read`・`apply` の入出力のキー） | `SKILL.md` が、AI に教える手順が、壊れる |
| 配布した単体 HTML | 顧客が持つ。更新できない。**古い HTML が、新しい CLI へ、回答を返せる** |

**やること**

- **形式にバージョンを持たせる**（既にある：`/1`）。変えるときは `/2` を作り、**`upgradeAnswersDoc(doc): AnswersDoc`（v1→v2）を、1 か所に置く**。`importAnswers` は、常に、最新形式だけを扱う（`if (version < 2)` を、散らさない）。
- **ゴールデンファイルの契約テスト**：`app/test/fixtures/` に、**各版の回答ファイル・定義の実物**を置き、**新しい実装で、読めること**をテストする（`answers.v1.md`・`answers.v1.json`・`survey.v1.json`）。形式を変える PR は、ここが、赤くなる。
- **CLI の出力は、スナップショットのテスト**（キーの追加は許す・削除と意味の変更は、赤）。
- 非推奨化は、**宣言（ヘルプ・`SKILL.md` に代替案）→ 猶予（1 マイナー版以上）→ 削除**。互換のための分岐には、撤去の目印のコメント（`// REMOVE-AFTER: v0.4`）を付ける。
- **AI が書く定義は、「未信頼の入力」**（`parse-dont-validate`）：存在しない `type`・重複 id・壊れた `showIf` を、parse で止める。
- **配布物（`skills/oshiete/`）は、ソースからビルドして、コミットする**（rikai と同じ）。**古くなっていないこと**を、テストで確かめる（ビルドし直した結果と、コミット済みが、一致する）。

## 8. ドメイン語彙のモジュール／パッケージ設計

**要点**：パッケージ名は、**技術の分類ではなく、ドメインの語彙**。`utils/`・`helpers/`・`common/`・`types/`・`models/`・`services/` を作らない。依存は、安定・抽象の側へ向ける。循環させない。

**変更理由で分ける**（`package-design`）：

| 変更理由 | 置き場 |
| --- | --- |
| アンケートの言語（質問の種類・条件・検査） | `src/shared/survey/` |
| 回答の意味（状態・書き出し・読み込み） | `src/shared/answers/` |
| AI モードの往復の規則（round・apply・digest） | `src/shared/session/`（純粋なロジック）・`src/server/`（HTTP・保存） |
| 見た目・操作 | `src/web/` |
| 配布（ビルド・テンプレート・画像の埋め込み） | `src/cli/`・`scripts/` |

```
app/src/
  shared/                 ← 純粋な TypeScript。DOM も node も使わない（画面・サーバー・CLI が共有）
    survey/               Survey・Question（種類ごとのファイル）・条件・parseSurvey
    answers/              AnswerSheet・AnswersDoc・書き出し（md/csv）・読み込み・状態
    session/              Session・Round・digest（AI 向けの要約）
    result.ts             Result・assertNever・invariant
  server/                 Hono のルート・SessionRepository の実装（ファイル）・SSE・合言葉
  cli/                    コマンド・引数・ヘルプ・標準入出力
  web/
    features/question/    種類ごとのコンポーネント（single.tsx …）
    features/compare/     プレビュー・ピン・拡大ビューア・別案の要求
    features/session/     ライブ接続（SSE）・送信・待機
    store/                zustand（意図を表す操作）
    markdown/             marked ＋ DOMPurify ＋ mermaid
```

- **依存の向き**：`web`・`server`・`cli` → `shared`（逆は、不可）。`shared` の中は、`survey` ← `answers` ← `session`。
- **機械で守る**：`app/test/architecture.test.ts` で、①`shared/` が `web/`・`server/`・`cli/`・`node:*`・`react` を import していない ②`src/` に循環がない ③`utils`・`helpers`・`common` という名のディレクトリがない、を確かめる（`import` を、正規表現で集めるだけでよい。ツールを増やさない）。
- 公開する入口（`index.ts`）だけを、外から使う（内部のファイルを、直接 import しない）。

## 9. ドメインモデル中心の開発手順 ＋ インメモリ実装

**要点**：ドメイン（純粋）→ インメモリのリポジトリ → ユースケース → アダプタ（HTTP・画面）→ e2e の順。インフラの都合で、モデルを歪めない。

**oshiete での順序**

1. `shared/survey`・`shared/answers`：**テストファースト**（vitest）。`app/test/shared/` のテストと、`app/test/fixtures/`（試作が書き出した実物）が、種になる。
2. `shared/session`：`Session` の操作（`submit`・`requestMore`・`apply`・`close`）を、**メモリ上で**テストする。
3. `SessionRepository`（ポート）と、**`InMemorySessionRepository`**。ユースケース（`openSession`・`submitAnswers`・`applyAppend`…）は、これで、全部テストできる。
4. `FileSessionRepository`（`.oshiete/<session>/`）。同じ**契約テスト**を、インメモリ版・ファイル版の両方に流す。
5. Hono のルート（薄く：parse → ユースケース → 応答）、CLI のコマンド（薄く）。
6. 画面（コンポーネント）。ロジックは、`shared` と `store` に、寄せ済み。コンポーネントのテストは、見た目でなく**操作と結果**（testing-library）。
7. e2e（Playwright・実際の Chrome）：`file://` のオフライン、AI モードの往復。

## 10. 軽いポート＆アダプタ（クリーンアーキテクチャの要点だけ）

`clean-architecture` は「採用しているプロジェクトだけ」に使うスキルなので、**層の名前までは、採らない**。要点だけを使う。

- **ドメイン（`shared`）は、外を知らない**（DB・HTTP・DOM・ファイル）。
- **ユースケースが、ポート（インターフェース）を、定義する**：`SessionRepository`・`Clock`（時刻）・`Opener`（ブラウザを開く）・`Notifier`（SSE へ知らせる）。**実装（アダプタ）は、外側**（`server/`・`cli/`）。テストは、インメモリ／偽物に差し替える。
- **依存は、内向きだけ**。永続化・HTTP・ブラウザ API は、アダプタに置く（ドメイン・ユースケースに、`fs`・`fetch`・`localStorage` を、書かない）。
- 横断的関心事（設定・ログ）は、外側に、集約する。

## 11. 集約とリポジトリ（AI モードの `Session` だけ）

**要点**：集約＝整合性の境界。ルート経由だけで操作し、**1 トランザクション＝1 集約**。リポジトリは、**集約の入出力だけ**（`findById`・`store`。`update`・`insert`・ドメイン操作の名前は禁止）。

**oshiete での適用**

- **`Session` が集約ルート**：`survey`・`sheet`（回答シート）・`rounds`・`closed` を持つ。不変条件：質問 id は一意・round の番号は連続・未処理の round は、順に処理・`closed` の後は、送信を受けない・`compare` の案は 8 個まで。
- **操作は、`Session` のメソッド（不変・新しい `Session` を返す）**：`submit(state, now)`・`requestMore(question, count, prompt, state, now)`・`apply({ round, append, addOptions, close })`。**失敗は `Result`**。HTTP のルートや CLI が、規則を持たない（`rounds` を、外で、いじらない）。
- **`SessionRepository`**：`findById(id): Session | undefined`・`store(session): void`（集約を丸ごと、**一時ファイル→ rename で原子的に**保存。今の「ファイルごとの書き込み＋`.lock`」を、これに置き換える）。1 サーバー・1 プロセスなので、**楽観ロック（バージョン番号）は、入れない**（要件がない）。同じセッションへの書き込みは、メモリ上で直列化する。
- **`Survey` と `AnswerSheet` は、別の集約ではなく、`Session` の中の値**。オフラインでは、`AnswersDoc` が、`survey.id` と `hash` で、定義を**ID で参照**する（直接の参照を持たない）。
- ドメインイベント・結果整合性（`aggregate-design` の連携原則）は、**使わない**：集約は 1 つだけで、連携先がない（SSE の通知は、ユースケースの後処理）。

---

## 当てはめないもの

**ここに挙げたスキルは、題名と説明の位置づけだけで判断した（中身は読んでいない）**。必要になったら、読んでから、決め直す。

| スキル | 理由 |
| --- | --- |
| `cqrs-*`・`cqrs-to-event-sourcing`・`pekko-cqrs-es-implementation` | 読み書きの分離・イベントソーシングは、このプロジェクトの規模・要件に、重い。`rounds/NNN.json` は、追記型の記録だが、イベントストアではない |
| `aggregate-transaction-boundary`・`cross-aggregate-constraints` | 集約が `Session` 1 つ。集約をまたぐ制約が、ない |
| `repository-placement` | 11 に、必要な分を、含めた（ポートはユースケース側） |
| `openspec-*`・`pr-green`・`migrate-skill-to-agent` | 開発の進め方（別のツール）の話。このプロジェクトの設計とは、別 |
| `creating-rules`・`custom-linter-creator`・`auditcodex` | 8 の「アーキテクチャのテスト」を、正規表現でやる範囲で足りる。専用のリンターは、作らない |
| `reviewing-skills` | **未読**。`SKILL.md` / `references/` を見直すときの候補（このスキルの文書の品質確認） |
| `breach-encapsulation-naming` | Java・Rust 流の、`getter` の命名規約。TypeScript の、不変データ＋関数の書き方では、`parse` / `toDoc` / `toSnapshot` のような、**境界での変換**に、置き換えている。クラスのカプセル化を、深く使う箇所（`Session`）が増えたら、再検討する |
| `first-class-collection` を全部のリストに | 3 つ（4 の表）に限る。DTO・一時的な配列は、生の配列でよい |

## このドキュメントの使い方

- 設計・実装の PR で、**該当する節を、見る**（1〜2 個でよい）。判断が、原則と違うときは、**その理由**を、PR か `docs/decisions.md` に、書く。
- 原則どうしが、ぶつかったとき（例：「共通化」と「分離」）は、**変更理由**で決める（6）。
- 実装で、原則を適用して、うまくいかなかったことは、ここに、書き戻す。

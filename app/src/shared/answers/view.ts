// 回答の「見せ方のモデル」（種類ごとの `QuestionKind.view` が作る）。画面（確認画面・管理画面の回答の詳細）は、これを描くだけ：
// 値の検査・選択肢の id → ラベルの解決は、モデルを作る側で済ませてある（画面が、文字列を、もう一度、読み解かない）。
// 回答ファイルの形式（`AnswerEntry`）・`textOf`・`markdown` は、変えない。

/** 選んだ選択肢 */
export interface ChoiceChip {
  readonly label: string;
  /** 「その他」（書いた内容は、`other` に） */
  readonly other: boolean;
}

/** 配分の色の番号は、0〜`SWATCH_COUNT - 1`（画面ごとの CSS が、番号に色を割り当てる。並びは、見分けやすい順） */
export const SWATCH_COUNT = 6;

export interface ShareItem {
  readonly label: string;
  /** 色の番号（選択肢の順。凡例・棒・行で、同じ色） */
  readonly swatch: number;
  readonly value: number;
  /** 棒の長さ（0〜1）：`value` ÷ max(合計の目標, 配分の合計)。0 の項目は 0 */
  readonly ratio: number;
}

export interface MatrixRowView {
  readonly label: string;
  /** 選んだ列のラベル（まだ答えていない行は空） */
  readonly cells: readonly string[];
}

export interface PinView {
  /** 「案 A・画像 2」 */
  readonly where: string;
  readonly text: string;
  /** プレビュー上の位置（%。左上が 0） */
  readonly x: number;
  readonly y: number;
}

export interface OpinionView {
  /** 案の名前 */
  readonly option: string;
  readonly text: string;
}

export type AnswerView =
  /** single・multi：選んだ選択肢。`multiple` なら、件数を言う */
  | {
      readonly kind: 'chips';
      readonly items: readonly ChoiceChip[];
      readonly multiple: boolean;
      /** 「その他」に書いた内容 */
      readonly other: string | undefined;
    }
  /** yesno */
  | {
      readonly kind: 'bool';
      readonly value: boolean;
      readonly label: string;
      /** 見た目の調子：はい＝positive（緑）・いいえ＝neutral（落ち着いた色）。色だけに頼らず、画面は、印（✓・✕）と文字も出す */
      readonly tone: 'positive' | 'neutral';
    }
  /** scale：`value` は、`min`〜`max` のうちの 1 つ */
  | {
      readonly kind: 'meter';
      readonly min: number;
      readonly max: number;
      readonly value: number;
      /** 選んだ位置（0〜1。`min` が 0・`max` が 1） */
      readonly position: number;
      /** 選んだ段階の呼び名（段階ごとのラベル・両端のラベル）。なければ undefined */
      readonly valueLabel: string | undefined;
      readonly minLabel: string | undefined;
      readonly maxLabel: string | undefined;
    }
  /** rank：順位の順。`rest` は、順位をつけなかった項目 */
  | { readonly kind: 'ranking'; readonly ranked: readonly string[]; readonly rest: readonly string[] }
  /** allocate */
  | {
      readonly kind: 'shares';
      readonly unit: string;
      /** 合計の目標 */
      readonly total: number;
      /** 配分の合計（途中なら、`total` と違う） */
      readonly sum: number;
      readonly items: readonly ShareItem[];
    }
  /** matrix */
  | {
      readonly kind: 'table';
      readonly columns: readonly string[];
      readonly rows: readonly MatrixRowView[];
      readonly multiple: boolean;
    }
  /** list */
  | { readonly kind: 'list'; readonly items: readonly string[] }
  /** text：書かれた文字を、そのまま（Markdown としては、読まない） */
  | { readonly kind: 'quote'; readonly text: string }
  /** number・date：1 つの値 */
  | { readonly kind: 'scalar'; readonly text: string; readonly unit: string | undefined }
  /** compare：選んだ案・案ごとの意見・ピン */
  | {
      readonly kind: 'compare';
      readonly chosen: readonly string[];
      readonly opinions: readonly OpinionView[];
      readonly pins: readonly PinView[];
    };

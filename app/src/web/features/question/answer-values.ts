// 回答の値（AnswerValue）を、質問のコンポーネントが読む形にする。形が合わなければ、空として扱う（回答は、途中の状態も正しい状態）。
import type { AnswerValue } from '../../../shared';

export type Cells = Readonly<Record<string, string | number | readonly string[]>>;

const isCells = (v: AnswerValue | undefined): v is Cells => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 文字列の並び（複数選択・順位・箇条書き） */
export const stringsOf = (v: AnswerValue | undefined): readonly string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

/** 行・項目ごとの値（表・配分） */
export const cellsOf = (v: AnswerValue | undefined): Cells => (isCells(v) ? v : {});

export const stringOf = (v: AnswerValue | undefined): string | undefined => (typeof v === 'string' ? v : undefined);

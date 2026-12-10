// 質問の種類ごとの振る舞い（docs/design-principles.md の 3）。種類ごとに 1 ファイルで実装し、`kinds/index.ts` の登録簿に並べる。
// 種類を足して実装を忘れると、登録簿の型で、コンパイルが通らない。
import type { Answer, AnswerEntry, AnswerValue, ValueState } from '../../answers/types';
import type { AnswerView } from '../../answers/view';
import type { JsonObject } from '../../json';
import type { Result } from '../../result';
import type { WarningSink } from '../issues';
import type { Question, QuestionBase, SurveyIssue } from '../types';

/** 回答ファイルへ書く、compare の案ごとの意見とピン（compare 以外は空） */
export type EntryExtras = Pick<AnswerEntry, 'notes' | 'pins'>;

export interface QuestionKind<Q extends Question> {
  /** 答える質問か（info は false。番号・進み具合・必須の対象外） */
  readonly answerable: boolean;
  /** `recommended` / `why` / `reversible` を持てるか */
  readonly recommendable: boolean;
  /** `comment` の既定（＝補足欄を出すか） */
  readonly commentByDefault: boolean;

  /** 定義の検査。共通の項目は、`common` に検査済み。失敗は、見つけた問題のすべて */
  parse(raw: JsonObject, common: QuestionBase, at: string, warnings: WarningSink): Result<Q, SurveyIssue>;
  /** 回答の値の状態（pass は見ない） */
  stateOf(q: Q, a: Answer | undefined): ValueState;
  /** 途中（partial）の理由 */
  reasonOf(q: Q, a: Answer | undefined): string;
  /**
   * 入力の形の誤り（メールの形になっていない・範囲外など）の理由。誤りがなければ null（空欄は誤りではない）。
   * 誤りのある回答は、`stateOf` が partial を返す（回答済みに数えない）。「まだ残りがある」途中（`reasonOf`）とは別。実装しない種類は、誤りが起きない
   */
  invalidReason?(q: Q, a: Answer | undefined): string | null;
  /** 回答の文字表現 */
  textOf(q: Q, a: Answer | undefined): string;
  /** 回答ファイルへ書く値（選択肢にない id などは落とす）。`stateOf` が empty でない回答だけを渡す */
  clean(q: Q, a: Answer): AnswerValue;
  /** この値の形が、この質問に合うか（定義が更新されたあとの、回答の引き継ぎ用） */
  fits(q: Q, value: AnswerValue): boolean;
  /** 案ごとの意見・ピン */
  extras(q: Q, a: Answer | undefined): EntryExtras;
  /** 回答ファイル（.md）の、回答の行。書く内容がない（値も意見もない）ときは null */
  markdown(q: Q, e: AnswerEntry): string[] | null;
  /** 画面に見せる形（確認画面・管理画面の回答の詳細）。見せる中身がなければ null。選択肢の id → ラベルの解決は、ここで済ませる */
  view(q: Q, e: AnswerEntry): AnswerView | null;
  /** 答えるのにかかる秒数の見込み（質問文の読む時間を含む） */
  seconds(q: Q): number;
}

export const NO_EXTRAS: EntryExtras = {};

/** 値のある回答（答えた・途中）か。`view` が、見せる中身を持つ条件の 1 つ */
export const hasValue = (e: AnswerEntry): boolean => e.status === 'answered' || e.status === 'partial';

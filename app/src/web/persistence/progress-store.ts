// 回答の途中保存（ブラウザの localStorage）。キー `oshiete:v1:<アンケート id>`、値 `{hash, state, last, started, fromReview}`。
// ここが、localStorage の Fault（使えない・書けない・壊れている）を受け止める所。使えなければ、メモリだけで動く（画面が、警告を出す）。
import * as z from 'zod/mini';
import type { Answer, AnswerSheet, SurveyId } from '../../shared';
import { answersSchema, sheetSchema } from './sheet-schema';

/** 画面が、あとで続きから始めるための記録 */
export interface SavedProgress {
  /** 保存したときの、アンケート（顧客に見える内容）のハッシュ */
  readonly hash: string | null;
  readonly sheet: AnswerSheet;
  /** 最後にいた質問の id */
  readonly last: string | null;
  readonly started: boolean;
  /** AI モード：最後に「AI に送った」ときの回答（「未送信 n 問」の数え方の基準）。記録がなければ undefined */
  readonly sent?: Readonly<Record<string, Answer>>;
}

/** 書き出す記録。`last` は、画面を閉じたときに見ていた質問 */
export interface ProgressRecord {
  readonly hash: string;
  readonly sheet: AnswerSheet;
  readonly last: string | null;
  readonly started: boolean;
  readonly fromReview: boolean;
  readonly sent?: Readonly<Record<string, Answer>>;
}

/** 途中保存の置き場（ポート）。テストでは、メモリ上の偽物に差し替える */
export interface ProgressStore {
  /** 保存先が使えるか（使えないと、メモリだけで動く） */
  readonly writable: boolean;
  load(surveyId: SurveyId): SavedProgress | null;
  /** 書けたか。書けなければ false（以後、`writable` は false） */
  save(surveyId: SurveyId, record: ProgressRecord): boolean;
}

const stored = z.object({
  hash: z.optional(z.string()),
  state: sheetSchema,
  last: z.optional(z.nullable(z.string())),
  started: z.optional(z.boolean()),
  sent: z.optional(answersSchema),
});

const keyOf = (surveyId: SurveyId): string => `oshiete:v1:${surveyId}`;
const PROBE_KEY = 'oshiete:v1:__probe';

export function createBrowserProgressStore(storage: Storage | null): ProgressStore {
  let writable = probe(storage);
  return {
    get writable() {
      return writable;
    },
    load(surveyId) {
      if (!storage || !writable) return null;
      let raw: string | null;
      try {
        raw = storage.getItem(keyOf(surveyId));
      } catch (fault) {
        console.warn('oshiete: 保存した回答を読めません', fault);
        return null;
      }
      return raw ? parseSaved(raw) : null;
    },
    save(surveyId, record) {
      if (!storage || !writable) return false;
      try {
        storage.setItem(
          keyOf(surveyId),
          JSON.stringify({
            hash: record.hash,
            state: record.sheet,
            last: record.last,
            started: record.started,
            fromReview: record.fromReview,
            sent: record.sent,
          }),
        );
        return true;
      } catch (fault) {
        console.warn('oshiete: 回答をブラウザに保存できません', fault);
        writable = false;
        return false;
      }
    },
  };
}

function probe(storage: Storage | null): boolean {
  if (!storage) return false;
  try {
    storage.setItem(PROBE_KEY, '1');
    storage.removeItem(PROBE_KEY);
    return true;
  } catch (fault) {
    console.warn('oshiete: このブラウザでは、自動保存を使えません', fault);
    return false;
  }
}

function parseSaved(raw: string): SavedProgress | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (fault) {
    console.warn('oshiete: 保存した回答が壊れているため、使いません', fault);
    return null;
  }
  const parsed = stored.safeParse(json);
  if (!parsed.success) return null;
  const { hash, state, last, started, sent } = parsed.data;
  return { hash: hash ?? null, sheet: state, last: last ?? null, started: started === true, ...(sent ? { sent } : {}) };
}

/** テスト・保存先なしの実行用：メモリだけ */
export function createMemoryProgressStore(): ProgressStore {
  const records = new Map<string, ProgressRecord>();
  return {
    writable: true,
    load(surveyId) {
      const r = records.get(surveyId);
      return r
        ? { hash: r.hash, sheet: r.sheet, last: r.last, started: r.started, ...(r.sent ? { sent: r.sent } : {}) }
        : null;
    },
    save(surveyId, record) {
      records.set(surveyId, record);
      return true;
    },
  };
}

/** `localStorage`（アクセスするだけで例外になる環境がある）。使えなければ null */
export function browserStorage(): Storage | null {
  try {
    return globalThis.localStorage;
  } catch (fault) {
    console.warn('oshiete: localStorage を使えません', fault);
    return null;
  }
}

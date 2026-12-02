// 画面の好み（左の「質問の一覧」を開いておくか・幅・畳んだ節）。キー `oshiete:ui:v1`。書けなくても、困らない（その場で、開閉は効く）。
// 古い記録（幅・畳んだ節のないもの）も読める：足したキーは、無ければ「なし」（既定）。
import * as z from 'zod/mini';

export interface UiPreferences {
  /** 広い画面で、左の質問の一覧を、開いておく（既定：開く） */
  readonly outlineOpen: boolean;
  /** 左の質問の一覧の幅（px。`OUTLINE_WIDTH` の範囲）。まだ変えていなければ、なし（既定の幅） */
  readonly outlineWidth?: number | undefined;
  /** 畳んだ節（アンケート id → 節 id）。畳んでいなければ、なし */
  readonly collapsedSections?: Readonly<Record<string, readonly string[]>> | undefined;
  /** 閉じた「AI からのメッセージ」（アンケート id → メッセージ id）。同じメッセージを、開くたびに出さない */
  readonly dismissedMessages: Readonly<Record<string, string>>;
}

export interface PreferenceStore {
  load(): UiPreferences;
  save(prefs: UiPreferences): void;
}

/** 左の質問の一覧の幅（px）の既定と範囲 */
export const OUTLINE_WIDTH = { default: 260, min: 200, max: 480 } as const;

const KEY = 'oshiete:ui:v1';
const stored = z.object({
  outlineOpen: z.catch(z.boolean(), true),
  outlineWidth: z.catch(z.optional(z.number().check(z.gte(OUTLINE_WIDTH.min), z.lte(OUTLINE_WIDTH.max))), undefined),
  collapsedSections: z.catch(z.optional(z.record(z.string(), z.array(z.string()))), undefined),
  dismissedMessages: z.catch(z.record(z.string(), z.string()), {}),
});

export const DEFAULT_PREFERENCES: UiPreferences = { outlineOpen: true, dismissedMessages: {} };

export function createBrowserPreferenceStore(storage: Storage | null): PreferenceStore {
  return {
    load() {
      if (!storage) return DEFAULT_PREFERENCES;
      try {
        const raw = storage.getItem(KEY);
        const parsed = stored.safeParse(raw ? JSON.parse(raw) : {});
        return parsed.success ? parsed.data : DEFAULT_PREFERENCES;
      } catch (fault) {
        console.warn('oshiete: 画面の設定を読めません', fault);
        return DEFAULT_PREFERENCES;
      }
    },
    save(prefs) {
      if (!storage) return;
      try {
        storage.setItem(KEY, JSON.stringify(prefs));
      } catch (fault) {
        console.warn('oshiete: 画面の設定を保存できません', fault);
      }
    },
  };
}

export function createMemoryPreferenceStore(initial: UiPreferences = DEFAULT_PREFERENCES): PreferenceStore {
  let current = initial;
  return {
    load: () => current,
    save: (prefs) => {
      current = prefs;
    },
  };
}

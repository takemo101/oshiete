// 回答ファイル（.md・.json）の読み込み：隠しのファイル入力を持ち、`pickFile()` で、選択のダイアログを開く。
// 読み込みは、形式の検査（parse）→ 定義との違いの確認 → 取り込み、の順。形式が違えば、理由を日本語で見せる。
import { createContext, type ReactNode, useContext, useMemo, useRef } from 'react';
import { importAnswers, invariant, parseAnswersFile } from '../../../shared';
import { useAppStore } from '../../store/context';
import type { AppStore } from '../../store/state';

const SHOWN_IGNORED = 6;

export async function importAnswersFile(store: AppStore, file: File): Promise<void> {
  const { alert, confirm, importSheet, importIntoRoom } = store.getState();
  let text: string;
  try {
    text = await file.text();
  } catch (fault) {
    console.warn('oshiete: ファイルを読めません', fault);
    return alert('読み込めませんでした', ['ファイルを読めませんでした。']);
  }
  const parsed = parseAnswersFile(text);
  if (!parsed.ok) return alert('読み込めませんでした', parsed.errors);
  const { survey, hash, sheet: current } = store.getState();
  const result = importAnswers(survey, parsed.value, hash);

  const warnings: string[] = [];
  if (result.surveyMismatch) {
    warnings.push(
      `この回答ファイルは、別のアンケート（${parsed.value.survey.id || '不明'}）のものです。質問の id と型が同じものだけが、取り込まれます。`,
    );
  } else if (result.hashMismatch) {
    warnings.push(
      'アンケートの内容が、回答したときから変わっています。質問の id と型が同じものだけが、取り込まれます。',
    );
  }
  if (result.ignored.length > 0) {
    const shown = result.ignored.slice(0, SHOWN_IGNORED).join('、');
    warnings.push(
      `取り込めない回答が ${result.ignored.length} 件あります（${shown}${result.ignored.length > SHOWN_IGNORED ? ' ほか' : ''}）。`,
    );
  }
  const room = store.getState().room !== null;
  if (room) {
    // 共同回答：共有の回答の、ファイルにある質問だけを上書きする（ない質問は、ほかの人が書いたまま）
    const count = Object.keys(result.sheet.answers).length;
    if (count === 0)
      return alert('読み込めませんでした', ['この回答ファイルに、取り込める回答がありません。', ...warnings]);
    warnings.push(
      `共有の回答を、ファイルの内容で上書きします。いま、ほかの人も編集しています。上書きされる質問は ${count} 問です。`,
    );
  } else if (Object.keys(current.answers).length > 0) warnings.push('いまの回答は、読み込む回答に置き換わります。');
  if (
    warnings.length > 0 &&
    !(await confirm({ title: '回答ファイルを読み込みますか？', lines: warnings, okLabel: '読み込む' }))
  )
    return;

  if (room) return importIntoRoom(new Map(Object.entries(result.sheet.answers)));
  importSheet({
    ...result.sheet,
    respondent: result.sheet.respondent || current.respondent,
    startedAt: result.sheet.startedAt ?? current.startedAt,
  });
}

const ImportContext = createContext<(() => void) | null>(null);

export function ImportFileProvider({ children }: { readonly children: ReactNode }) {
  const store = useAppStore();
  const input = useRef<HTMLInputElement>(null);
  const pick = useMemo(() => () => input.current?.click(), []);
  return (
    <ImportContext.Provider value={pick}>
      {children}
      <input
        ref={input}
        type="file"
        accept=".md,.json,.markdown,.txt"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="answers-file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void importAnswersFile(store, file);
        }}
      />
    </ImportContext.Provider>
  );
}

/** 回答ファイルを選ぶダイアログを開く */
export function usePickAnswersFile(): () => void {
  const pick = useContext(ImportContext);
  invariant(pick, 'ImportFileProvider の外で、使っています');
  return pick;
}

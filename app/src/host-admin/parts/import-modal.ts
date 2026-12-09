// 回答ファイルの取り込み（モーダルのフォーム。土台は parts/form-modal.ts）。
// ファイルを選ぶ（複数。ドロップも）→ `dryRun` でプレビュー → 確認の 1 文 → 取り込む（`dryRun:false`）。
// 読めない・大きすぎる・多すぎるファイルは、画面で除いて（API に送らず）、プレビューに理由を出す。
// 失敗は、モーダルの中に出す（閉じない）。取り込めたら、閉じて、`done` に知らせの文を渡す。

import { invariant, ok } from '../../shared/result';
import type { ImportReport } from '../api/import';
import type { AdminContext } from '../context';
import { el, on } from '../element';
import { icon } from '../icons';
import { failureBanner, firstFailure } from './failure-banner';
import { openFormModal } from './form-modal';
import { type ExcludedFile, type ImportInput, MAX_IMPORT_FILES, prepareFiles } from './import-files';
import { importCounts, importPreview } from './import-preview';
import type { Modal } from './modal';

export interface ImportModalDeps {
  readonly ctx: AdminContext;
  readonly host: HTMLElement;
  readonly surveyId: string;
  readonly opener: () => HTMLElement | null | undefined;
  /** 取り込めた：知らせの文（トースト）。一覧と統計の更新は、呼び出し側 */
  readonly done: (message: string) => void;
}

/** 調べ終わったファイル：送るもの・画面で除いたもの・プレビューの報告 */
interface Previewed {
  readonly send: readonly ImportInput[];
  readonly excluded: readonly ExcludedFile[];
  readonly report: ImportReport;
}

const CONFIRM_TEXT = '回答は、匿名で、足されます。元に戻すには、回答の一覧から 1 件ずつ削除します。';

/** 取り込み後の知らせ：「3 件を取り込みました（重複 1 件・取り込めなかった 2 件）」 */
export function importedMessage(report: ImportReport, excluded: readonly ExcludedFile[]): string {
  const counts = importCounts(report, excluded);
  const rest = [
    counts.duplicates > 0 ? `重複 ${counts.duplicates} 件` : '',
    counts.skipped > 0 ? `取り込めなかった ${counts.skipped} 件` : '',
  ].filter((t) => t !== '');
  const head = counts.imported > 0 ? `${counts.imported} 件を取り込みました` : '取り込んだ回答は、ありませんでした';
  return rest.length > 0 ? `${head}（${rest.join('・')}）` : `${head}。`;
}

export function openImportModal(deps: ImportModalDeps): Modal {
  const { ctx, surveyId } = deps;
  const input = el('input', {
    type: 'file',
    multiple: true,
    accept: '.md,.json,text/markdown,application/json',
    class: 'sr-only',
  });
  const zone = el(
    'label',
    { class: 'dropzone' },
    input,
    icon('file', 28),
    el(
      'span',
      { class: 'drop-text' },
      el('span', { class: 'drop-title' }, '回答ファイルを選ぶ（複数）'),
      el(
        'span',
        { class: 'drop-hint' },
        `.md・.json（1 回に ${MAX_IMPORT_FILES} ファイル・1 ファイル 1 MB まで）。ここへ、ドロップもできます`,
      ),
    ),
  );
  const preview = el('div', { class: 'import-preview', 'aria-live': 'polite' });
  const confirm = el('p', { class: 'hint', hidden: true }, CONFIRM_TEXT);
  const submit = el('button', { type: 'submit', class: 'btn primary', disabled: true }, '取り込む');

  let picked = false;
  let current: Previewed | undefined;
  let sequence = 0;

  const reset = (): void => {
    current = undefined;
    submit.disabled = true;
    submit.textContent = '取り込む';
    confirm.hidden = true;
  };

  async function inspect(files: readonly File[]): Promise<void> {
    sequence += 1;
    const mine = sequence;
    picked = files.length > 0;
    reset();
    if (!picked) {
      preview.replaceChildren();
      return;
    }
    preview.replaceChildren(el('p', { class: 'muted', role: 'status' }, 'ファイルを調べています…'));
    preview.setAttribute('aria-busy', 'true');
    const prepared = await prepareFiles(files);
    const result =
      prepared.send.length === 0
        ? undefined
        : await ctx.client.importAnswers(surveyId, { files: prepared.send, dryRun: true });
    if (mine !== sequence) return; // もっと新しい選択が、先にある
    preview.removeAttribute('aria-busy');
    if (result !== undefined && !result.ok) {
      preview.replaceChildren(failureBanner(firstFailure(result.errors)));
      return;
    }
    const report: ImportReport = result?.value ?? {
      dryRun: true,
      imported: 0,
      duplicates: 0,
      skipped: [],
      warnings: [],
      files: [],
    };
    current = { send: prepared.send, excluded: prepared.excluded, report };
    preview.replaceChildren(importPreview(report, prepared.excluded));
    if (report.imported > 0) {
      submit.disabled = false;
      submit.textContent = `取り込む（${report.imported} 件）`;
      confirm.hidden = false;
    }
  }

  on(input, 'change', () => void inspect([...(input.files ?? [])]));
  on(zone, 'dragover', (event) => {
    event.preventDefault();
    zone.classList.add('is-over');
  });
  on(zone, 'dragleave', () => zone.classList.remove('is-over'));
  on(zone, 'drop', (event) => {
    event.preventDefault();
    zone.classList.remove('is-over');
    void inspect([...(event.dataTransfer?.files ?? [])]);
  });

  return openFormModal<{ readonly report: ImportReport; readonly excluded: readonly ExcludedFile[] }>({
    heading: '回答ファイルを取り込む',
    size: 'md',
    host: deps.host,
    opener: deps.opener,
    fields: [zone, preview, confirm],
    submit,
    dirty: () => picked,
    validate: () => (current === undefined ? 'ファイルを選んでください。' : undefined),
    run: async () => {
      const target = current;
      invariant(target !== undefined, '検査（validate）のあとは、プレビューがある');
      input.disabled = true; // 送っている間は、選び直せない
      const result = await ctx.client.importAnswers(surveyId, { files: target.send, dryRun: false });
      input.disabled = false;
      return result.ok ? ok({ report: result.value, excluded: target.excluded }) : result;
    },
    onSuccess: ({ report, excluded }, modal) => {
      modal.close();
      deps.done(importedMessage(report, excluded));
    },
    firstField: () => input,
  });
}

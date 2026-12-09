// 取り込みのプレビュー（`dryRun` の報告）：件数の要約・ファイルごとの状態（取り込む／重複／取り込めない〔理由〕）・警告。
// ファイル名・回答者名は、回答者のデータ：すべて文字として出す。
import type { ImportFile, ImportFileStatus, ImportReport } from '../api/import';
import { el } from '../element';
import { icon } from '../icons';
import type { ExcludedFile } from './import-files';

const STATUS: Readonly<
  Record<ImportFileStatus, { readonly text: string; readonly tone: 'ok' | 'neutral' | 'danger' }>
> = {
  imported: { text: '取り込む', tone: 'ok' },
  duplicate: { text: '重複', tone: 'neutral' },
  skipped: { text: '取り込めない', tone: 'danger' },
};

/** 件数の要約：取り込めなかったものには、画面で除いたぶんも入る */
export function importCounts(report: ImportReport, excluded: readonly ExcludedFile[]) {
  return { imported: report.imported, duplicates: report.duplicates, skipped: report.skipped.length + excluded.length };
}

/** 名前ごとの文を、順に取り出す（同じ名前のファイルが、複数あっても、ずれない） */
function queueByName<T extends { readonly name: string }>(items: readonly T[]): (name: string) => T | undefined {
  const queues = new Map<string, T[]>();
  for (const item of items) queues.set(item.name, [...(queues.get(item.name) ?? []), item]);
  return (name) => queues.get(name)?.shift();
}

function fileRow(
  file: ImportFile | { readonly name: string; readonly status: 'skipped' },
  detail: string,
  warning: string | undefined,
): HTMLElement {
  const status = STATUS[file.status];
  return el(
    'li',
    { class: 'import-file' },
    el('span', { class: `chip chip-${status.tone}` }, status.text),
    el('span', { class: 'import-name' }, file.name),
    detail !== '' && el('span', { class: file.status === 'skipped' ? 'check-problem' : 'muted' }, detail),
    warning !== undefined && el('span', { class: 'import-warn' }, icon('alert', 14), warning),
  );
}

export function importPreview(report: ImportReport, excluded: readonly ExcludedFile[]): HTMLElement {
  const counts = importCounts(report, excluded);
  const reasonOf = queueByName(report.skipped);
  const warningsOf = new Map<string, string[]>();
  for (const w of report.warnings) warningsOf.set(w.name, [...(warningsOf.get(w.name) ?? []), w.message]);
  const rows = report.files.map((file) => {
    const detail =
      file.status === 'skipped'
        ? (reasonOf(file.name)?.reason ?? '')
        : [
            file.respondent !== undefined ? `回答者：${file.respondent}` : '',
            file.answered !== undefined ? `${file.answered} 問に回答` : '',
          ]
            .filter((t) => t !== '')
            .join('・');
    return fileRow(file, detail, warningsOf.get(file.name)?.join(' '));
  });
  // どのファイルにも結びつかない警告も、落とさない
  const known = new Set(report.files.map((f) => f.name));
  const looseWarnings = report.warnings.filter((w) => !known.has(w.name));
  const excludedRows = excluded.map((e) => fileRow({ name: e.name, status: 'skipped' }, e.reason, undefined));
  return el(
    'div',
    { class: 'import-report' },
    el(
      'p',
      { class: 'import-summary num' },
      `取り込む ${counts.imported} 件・重複 ${counts.duplicates} 件・取り込めない ${counts.skipped} 件`,
    ),
    el('ul', { class: 'import-files' }, ...rows, ...excludedRows),
    looseWarnings.length > 0 &&
      el(
        'ul',
        { class: 'import-files' },
        ...looseWarnings.map((w) =>
          el(
            'li',
            { class: 'import-file' },
            el('span', { class: 'import-name' }, w.name),
            el('span', { class: 'import-warn' }, icon('alert', 14), w.message),
          ),
        ),
      ),
  );
}

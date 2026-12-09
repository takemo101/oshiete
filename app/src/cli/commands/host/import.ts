// `host import <id> <file…> [--dry-run]`：オフラインで集まった回答ファイル（.md・.json）を、ホストのアンケートの回答として取り込む。
// 検査・重複の判定は、サーバー（既存の `parseAnswersFile`・`importAnswers`）。CLI は、読めるファイルを、上限の範囲で分けて送り、報告に、ファイルのパスを添える。
// 回答の本文は、出力に出さない。
import fs from 'node:fs';
import path from 'node:path';
import type { Args } from '../../args';
import { type CliContext, failure, type Output, sessionArg } from '../../context';
import { describeFailures } from './api-failure';
import type { ImportFile } from './client';
import { connect } from './connect';
import type { ImportReport } from './schemas';

/** サーバーの上限：1 回に 200 ファイル・1 ファイル 1MB */
const BATCH_FILES = 200;
const FILE_BYTES = 1024 * 1024;
/** 1 回の要求の大きさ（本文の合計）。上限は、契約にない：要求を、大きくしすぎない */
const BATCH_BYTES = 8 * 1024 * 1024;
const EXTENSION = /\.(md|json)$/i;

interface Skip {
  readonly path: string;
  readonly reason: string;
}

/** 引数のファイルを読む：送れるもの（名前＝引数のパス）と、送らないもの（理由つき） */
function readFiles(paths: readonly string[], cwd: string): { send: ImportFile[]; skipped: Skip[] } {
  const send: ImportFile[] = [];
  const skipped: Skip[] = [];
  for (const given of new Set(paths)) {
    if (!EXTENSION.test(given)) {
      skipped.push({ path: given, reason: '.md と .json の回答ファイルだけを取り込めます' });
      continue;
    }
    let text: string;
    try {
      const buffer = fs.readFileSync(path.resolve(cwd, given));
      if (buffer.byteLength > FILE_BYTES) {
        skipped.push({ path: given, reason: 'ファイルが大きすぎます（1 ファイル 1MB まで）' });
        continue;
      }
      text = buffer.toString('utf8');
    } catch (e) {
      skipped.push({ path: given, reason: `ファイルを読めません: ${e instanceof Error ? e.message : String(e)}` });
      continue;
    }
    send.push({ name: given, text });
  }
  return { send, skipped };
}

/** 上限（ファイル数・合計の大きさ）に収まるように、順に分ける */
function batches(files: readonly ImportFile[]): ImportFile[][] {
  const out: ImportFile[][] = [];
  let current: ImportFile[] = [];
  let bytes = 0;
  for (const f of files) {
    const size = Buffer.byteLength(f.text);
    if (current.length > 0 && (current.length >= BATCH_FILES || bytes + size > BATCH_BYTES)) {
      out.push(current);
      current = [];
      bytes = 0;
    }
    current.push(f);
    bytes += size;
  }
  if (current.length > 0) out.push(current);
  return out;
}

export async function hostImport(args: Args, ctx: CliContext): Promise<Output> {
  const usage = 'host import <id> <file…> [--dry-run]';
  const id = sessionArg(args.pos[0], usage);
  if (!id.ok) return failure(id.errors);
  const given = args.pos.slice(1);
  if (given.length === 0)
    return failure([`取り込む回答ファイルを指定してください（使い方: oshiete ${usage}。例: answers/*.md）`]);
  const dryRun = args.flags.dryRun;
  const { send, skipped: localSkips } = readFiles(given, ctx.cwd);

  const total = { imported: 0, duplicates: 0 };
  const skipped: Skip[] = [...localSkips];
  const warnings: { path: string; message: string }[] = [];
  const files: Record<string, unknown>[] = localSkips.map((s) => ({
    path: s.path,
    status: 'skipped',
    reason: s.reason,
  }));
  const reasons = new Map<string, string>();

  if (send.length > 0) {
    const conn = connect(args, ctx);
    if (!conn.ok) return failure(conn.errors);
    const sent: ImportFile[][] = batches(send);
    for (const [n, batch] of sent.entries()) {
      const r = await conn.value.client.importFiles(id.value, batch, dryRun);
      if (!r.ok)
        return failure(describeFailures(r.errors), {
          id: id.value,
          dryRun,
          imported: total.imported,
          duplicates: total.duplicates,
          note:
            n === 0
              ? '何も取り込んでいません'
              : `${n + 1} 回目の送信で失敗しました。それまでに送った ${n} 回ぶんは、取り込み済みです（同じコマンドを、もう一度実行しても、重複は増えません）`,
        });
      fold(r.value, total, skipped, warnings, files, reasons);
    }
  }
  return {
    ok: true,
    id: id.value,
    dryRun,
    imported: total.imported,
    duplicates: total.duplicates,
    skipped,
    warnings,
    files,
  };
}

/** 1 回ぶんの報告を、合計に足す（`name` は、引数のパスのまま：そのまま `path` として出す） */
function fold(
  report: ImportReport,
  total: { imported: number; duplicates: number },
  skipped: Skip[],
  warnings: { path: string; message: string }[],
  files: Record<string, unknown>[],
  reasons: Map<string, string>,
): void {
  total.imported += report.imported;
  total.duplicates += report.duplicates;
  for (const s of report.skipped) {
    skipped.push({ path: s.name, reason: s.reason });
    reasons.set(s.name, s.reason);
  }
  for (const w of report.warnings) warnings.push({ path: w.name, message: w.message });
  for (const f of report.files) {
    const reason = f.status === 'skipped' ? reasons.get(f.name) : undefined;
    files.push({
      path: f.name,
      status: f.status,
      ...(f.respondent === undefined ? {} : { respondent: f.respondent }),
      ...(f.answered === undefined ? {} : { answered: f.answered }),
      ...(reason === undefined ? {} : { reason }),
    });
  }
}

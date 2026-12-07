// ヘルプの描画：説明のデータ（ドメインごとのモジュール）を、文字にする。副作用がない。
import { GROUPS, LISTED, TAGLINE } from './docs';
import {
  CSV_OPT,
  FORMAT_OPT,
  HELP_OPT,
  NO_OPEN_OPT,
  OUT_OPT,
  PREFILL_OPT,
  RESET_OPT,
  ROOT_OPT,
  SURVEY_OPT,
  TIMEOUT_OPT,
  VERSION_OPT,
} from './options';
import type { CommandDoc } from './types';

interface Painter {
  readonly bold: (s: string) => string;
  readonly cmd: (s: string) => string;
}

const painter = (color: boolean): Painter =>
  color
    ? { bold: (s) => `\x1b[1m${s}\x1b[22m`, cmd: (s) => `\x1b[36m${s}\x1b[39m` }
    : { bold: (s) => s, cmd: (s) => s };

/** 表示の幅（全角は 2）。列をそろえるときだけ使う */
const width = (s: string): number => [...s].reduce((w, ch) => w + ((ch.codePointAt(0) ?? 0) >= 0x1100 ? 2 : 1), 0);

function table(
  rows: readonly (readonly [string, string])[],
  color: (s: string) => string,
  w: number = Math.max(...rows.map(([l]) => width(l))),
): string[] {
  return rows.map(([l, r]) => `  ${color(l)}${' '.repeat(w - width(l))}  ${r}`);
}

const plain = (s: string): string => s;

export function topHelp(color: boolean): string {
  const p = painter(color);
  const lines = [TAGLINE, '', `${p.bold('使い方:')} oshiete <コマンド> [オプション]`, ''];
  const nameW = Math.max(...LISTED.map((c) => width(c.synopsis)));
  for (const g of GROUPS) {
    lines.push(p.bold(g.title));
    lines.push(
      ...table(
        LISTED.filter((c) => c.group === g.id).map((c) => [c.synopsis, c.summary] as const),
        p.cmd,
        nameW,
      ),
    );
    lines.push('');
  }
  lines.push(p.bold('オプション'));
  lines.push(
    ...table(
      [
        ROOT_OPT,
        OUT_OPT,
        PREFILL_OPT,
        SURVEY_OPT,
        CSV_OPT,
        FORMAT_OPT,
        TIMEOUT_OPT,
        NO_OPEN_OPT,
        RESET_OPT,
        HELP_OPT,
        VERSION_OPT,
      ].map((o) => [o.flag, o.text] as const),
      plain,
    ),
  );
  lines.push(
    'ホスト型のオプション（--url・--user・--share など）: oshiete host --help、oshiete host <サブコマンド> --help',
  );
  lines.push('', p.bold('例'));
  lines.push(
    ...table(
      [
        ['oshiete check survey.json', '# 定義を検査する'],
        ['oshiete build survey.json -o hearing.html', '# 単体 HTML を作る（オフライン）'],
        ['oshiete export hearing.html', '# 単体 HTML から、定義（JSON）を取り出す'],
        ['oshiete read answers.md --survey survey.json', '# 回答を読む'],
        ['oshiete open survey.json', '# AI モードで、画面を開く'],
        ['oshiete poll hearing', '# 「AI に送る」が押されるまで待つ'],
        ['oshiete watch hearing', '# 押されるたびに、1 行ずつ出す'],
        ['oshiete apply hearing < next.json', '# 次の質問・メッセージを返す'],
        ['oshiete host deploy --admins-file admins.txt', '# ホスト型：Cloudflare にデプロイする'],
        ['oshiete host publish survey.json --share distribute', '# ホスト型：アンケートを公開する'],
      ],
      plain,
    ),
  );
  lines.push('');
  lines.push('コマンドごとの詳しい説明: oshiete <コマンド> --help（例: oshiete poll --help）');
  lines.push('どのコマンドも、出力は JSON 1 つです（失敗は {"ok": false, "errors": […]} と、終了コード 1）。');
  lines.push('内部用: serve（open が、自動で起こします。直接は使いません）');
  return `${lines.join('\n')}\n`;
}

export function commandHelp(c: CommandDoc, color: boolean): string {
  const p = painter(color);
  const lines = [`oshiete ${c.name} — ${c.summary}`, '', `${p.bold('使い方:')} oshiete ${p.cmd(c.usage)}`, ''];
  lines.push(...c.detail);
  lines.push('', p.bold('オプション'));
  lines.push(
    ...table(
      [...c.options, HELP_OPT].map((o) => [o.flag, o.text] as const),
      plain,
    ),
  );
  if (c.input) {
    lines.push('', p.bold('入力'));
    for (const l of c.input) lines.push(`  ${l}`);
  }
  lines.push('', p.bold('出力'));
  for (const l of c.output) lines.push(`  ${l}`);
  if (c.examples.length) {
    lines.push('', p.bold('例'));
    c.examples.forEach((e, i) => {
      if (i) lines.push('');
      lines.push(`  # ${e.note}`);
      for (const l of e.cmd) lines.push(`  ${l}`);
    });
  }
  if (c.see) lines.push('', `関連: ${c.see}`);
  return `${lines.join('\n')}\n`;
}

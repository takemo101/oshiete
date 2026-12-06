// 実際の子プロセス（`ProcessRunner` の実装）。引数は配列のまま渡す（`shell: false`：値が、シェルに解釈されない）。
import cp from 'node:child_process';
import type { ProcessOutcome, ProcessRunner } from './env';

/** 起動できなかったときの終了コード（シェルの「コマンドが見つからない」と同じ） */
const NOT_STARTED = 127;

export const spawnRunner: ProcessRunner = {
  run(req) {
    const { promise, resolve } = Promise.withResolvers<ProcessOutcome>();
    const child = cp.spawn(req.command, [...req.args], {
      cwd: req.cwd,
      stdio: [req.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout?.on('data', (d: Buffer) => stdout.push(d));
    child.stderr?.on('data', (d: Buffer) => stderr.push(d));
    const text = (chunks: Buffer[]): string => Buffer.concat(chunks).toString('utf8');
    child.on('error', (e) =>
      resolve({ code: NOT_STARTED, stdout: '', stderr: `${req.command} を起動できません: ${e.message}` }),
    );
    child.on('close', (code) => resolve({ code: code ?? 1, stdout: text(stdout), stderr: text(stderr) }));
    if (req.stdin !== undefined && child.stdin) {
      // 子が先に終わると、書き込みが EPIPE になる：その失敗は、終了コードで分かる
      child.stdin.on('error', () => undefined);
      child.stdin.end(req.stdin);
    }
    return promise;
  },
};

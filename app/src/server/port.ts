// `<root>` から決まる、安定したポート番号の候補。
// 同じプロジェクトは、起こし直しても、なるべく同じポート（＝同じオリジン）になる：ブラウザの localStorage が、引き継がれる。
// 起動のたびに作る合言葉（トークン）とは、関係がない。
import crypto from 'node:crypto';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import { errnoOf } from './files';

/** 候補の範囲：20000〜32767（OS が一時的に使う範囲の外） */
export const PORT_MIN = 20000;
export const PORT_MAX = 32767;
const SPAN = PORT_MAX - PORT_MIN + 1;

/** 決まったポートが使われていたとき、次の番号を、続けて何個まで試すか（最初の 1 個を含む） */
export const PORT_TRIES = 8;

/** realpath したルートから、試すポートを順に返す（範囲の中で、巡る）。sha256 の先頭 4 バイトで決める（版・プロセスで変わらない） */
export function portCandidates(realRoot: string, tries: number = PORT_TRIES): number[] {
  const start = crypto.createHash('sha256').update(realRoot).digest().readUInt32BE(0) % SPAN;
  return Array.from({ length: tries }, (_, i) => PORT_MIN + ((start + i) % SPAN));
}

/** 1 つのポートで、待ち受けを始める（始まったら解決・失敗したら、そのエラーで拒否） */
function listenOn(server: http.Server, port: number): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const onListening = (): void => {
    server.off('error', onError);
    resolve();
  };
  const onError = (e: Error): void => {
    server.off('listening', onListening);
    reject(e);
  };
  server.once('listening', onListening);
  server.once('error', onError);
  server.listen(port, '127.0.0.1');
  return promise;
}

/**
 * 127.0.0.1 の、最初に使えるポートで待ち受けさせて、そのポートを返す。使われていれば（EADDRINUSE）次の番号。
 * すべて使われていれば、OS が選ぶ空きポート（起動を、ポートの衝突で失敗させない）。EADDRINUSE 以外のエラーは、そのまま投げる。
 */
export async function listenFirstFree(server: http.Server, ports: readonly number[]): Promise<number> {
  for (const port of [...ports, 0]) {
    try {
      await listenOn(server, port);
      return (server.address() as AddressInfo).port;
    } catch (e) {
      if (errnoOf(e) !== 'EADDRINUSE') throw e;
    }
  }
  throw new Error('待ち受けできるポートがありません');
}

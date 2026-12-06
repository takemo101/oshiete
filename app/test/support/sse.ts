// SSE の読み手（テスト用）：`Response` の本文を、フレーム（`event:`・`id:`・`data:`）とコメント（`: ping`）に分けて、1 つずつ返す。

export interface SseFrame {
  readonly event: string;
  readonly id: string;
  readonly data: Record<string, unknown>;
}

export class SseReader {
  private readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  private readonly decoder = new TextDecoder();
  private buffer = '';

  constructor(res: Response) {
    if (res.body === null) throw new Error('SSE の本文がありません');
    this.reader = res.body.getReader();
  }

  /** 次のフレーム（`: ping` は読み飛ばす）。ストリームが終わっていれば undefined */
  async next(timeoutMs = 2000): Promise<SseFrame | undefined> {
    for (;;) {
      const got = await this.nextOrPing(timeoutMs);
      if (got !== 'ping') return got;
    }
  }

  /** 次のフレームか `: ping`。終わっていれば undefined。`timeoutMs` 来なければ、テストを失敗させる（本物の接続の見張り） */
  async nextOrPing(timeoutMs = 2000): Promise<SseFrame | 'ping' | undefined> {
    for (;;) {
      const at = this.buffer.indexOf('\n\n');
      if (at >= 0) {
        const block = this.buffer.slice(0, at);
        this.buffer = this.buffer.slice(at + 2);
        return block.startsWith(':') ? 'ping' : parseBlock(block);
      }
      const timer = new Promise<never>((_, reject) => {
        setTimeout(
          () => reject(new Error(`SSE が ${timeoutMs}ms 来ませんでした（受信済み: ${JSON.stringify(this.buffer)}）`)),
          timeoutMs,
        );
      });
      const chunk = await Promise.race([this.reader.read(), timer]);
      if (chunk.done) return undefined;
      this.buffer += this.decoder.decode(chunk.value, { stream: true });
    }
  }

  /** 次のフレームが、`event` であること */
  async expect(event: string, timeoutMs?: number): Promise<SseFrame> {
    const frame = await this.next(timeoutMs);
    if (frame?.event !== event) throw new Error(`${event} を待ちましたが、${frame ? frame.event : '（終了）'} でした`);
    return frame;
  }

  async cancel(): Promise<void> {
    await this.reader.cancel();
  }
}

function parseBlock(block: string): SseFrame {
  let event = 'message';
  let id = '';
  const data: string[] = [];
  for (const line of block.split('\n')) {
    if (line.startsWith('event: ')) event = line.slice(7);
    else if (line.startsWith('id: ')) id = line.slice(4);
    else if (line.startsWith('data: ')) data.push(line.slice(6));
  }
  const parsed: unknown = JSON.parse(data.join('\n'));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    throw new Error('data が、オブジェクトではありません');
  return { event, id, data: Object.fromEntries(Object.entries(parsed)) };
}

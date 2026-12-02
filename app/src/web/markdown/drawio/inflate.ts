// 圧縮された `<diagram>` の中身（draw.io の形式：URI エンコード → deflate-raw → base64）を、XML 文字列にする。
// ブラウザの `DecompressionStream` を使う（使えなければ、`DrawioError`）。展開後の大きさに上限（圧縮爆弾）：超えたら、そこで止める。
import { DrawioError } from './error';
import { LIMITS } from './limits';

const base64Bytes = (b64: string): Uint8Array<ArrayBuffer> => {
  const bin = atob(b64.replace(/\s+/g, ''));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

export async function inflateDiagram(b64: string): Promise<string> {
  if (typeof DecompressionStream === 'undefined') {
    throw new DrawioError(
      'このブラウザは、圧縮された図を展開できません。draw.io の「エクスポート → XML」で、圧縮しない形にしてください',
    );
  }
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = base64Bytes(b64);
  } catch (cause) {
    console.warn('oshiete: draw.io の圧縮された図が、base64 ではありません', cause); // 図の誤り（想定内）。理由を、画面に見せる
    throw new DrawioError('圧縮された図を読めません（base64 ではありません）');
  }
  if (bytes.length > LIMITS.xml) throw new DrawioError(`XML が大きすぎます（上限 ${LIMITS.xml / 1000}KB）`);
  const source = new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
  const reader = source.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > LIMITS.inflated) {
        await reader.cancel();
        throw new DrawioError('圧縮された図の展開後が大きすぎます');
      }
      chunks.push(value);
    }
  } catch (cause) {
    if (cause instanceof DrawioError) throw cause;
    console.warn('oshiete: draw.io の圧縮された図を展開できませんでした', cause); // 図の誤り（想定内）
    throw new DrawioError('圧縮された図を展開できません（壊れているか、draw.io の圧縮形式ではありません）');
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.length;
  }
  const text = new TextDecoder().decode(all);
  if (text.trimStart().startsWith('<')) return text; // URI エンコードされていない形
  try {
    return decodeURIComponent(text);
  } catch (cause) {
    console.warn('oshiete: draw.io の図の URI エンコードを戻せませんでした', cause); // 図の誤り（想定内）
    throw new DrawioError('圧縮された図を読めません（draw.io の圧縮形式ではありません）');
  }
}

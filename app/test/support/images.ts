// テスト用の画像（1x1 の PNG）。
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
export const PNG = Buffer.from(PNG_B64, 'base64');
export const PNG_URI = `data:image/png;base64,${PNG_B64}`;

/** 先頭が PNG で、指定のバイト数の画像ファイルの中身 */
export const pngOfSize = (bytes: number): Buffer =>
  bytes <= PNG.length ? PNG : Buffer.concat([PNG, Buffer.alloc(bytes - PNG.length)]);

// oshiete の版：ルートの package.json の `version` が正本。ビルドのとき、`__OSHIETE_VERSION__` を、この値で置き換える（esbuild の `define`）。
// 実行時にファイルを読まない（配布した 1 ファイルで動くこと）。ソースのまま動かすとき（テスト）は、開発版の表記。
declare const __OSHIETE_VERSION__: string | undefined;

export const VERSION: string = typeof __OSHIETE_VERSION__ === 'string' ? __OSHIETE_VERSION__ : '0.0.0-dev';

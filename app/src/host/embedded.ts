// ビルドのとき、esbuild の `define` で埋め込む値（Worker は、実行時にファイルを読まない）。ソースのまま動かすとき（テスト）は、ない。
//   __OSHIETE_VERSION__  oshiete の版（ルートの package.json の `version`）
//   __OSHIETE_GUIDES__   定義の書き方（`skills/oshiete/references/{schema,design-guide}.md`）：build-host.ts だけが埋め込む
declare const __OSHIETE_VERSION__: string | undefined;
declare const __OSHIETE_GUIDES__: { readonly schema: string; readonly design: string } | undefined;

/** 定義の書き方（MCP のリソース・ツールが返す。`text/markdown`） */
export interface Guides {
  readonly schema: string;
  readonly design: string;
}

export const EMBEDDED_VERSION: string = typeof __OSHIETE_VERSION__ === 'string' ? __OSHIETE_VERSION__ : '0.0.0-dev';
export const EMBEDDED_GUIDES: Guides | undefined =
  typeof __OSHIETE_GUIDES__ === 'undefined' ? undefined : __OSHIETE_GUIDES__;

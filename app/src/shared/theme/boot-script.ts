// ページの先頭で、保存された外観を `<html data-theme>` に反映する、外部スクリプト（`/theme.js`）の中身。
// CSP で、インラインのスクリプトは使えない（`script-src 'self'`）。同じオリジンから、配る。
// 画面のバンドルは、自分でも反映する（`startBrowserTheme`）。これは、バンドルを読まない簡素なページ（パスワード・エラー）と、描く前の反映（ちらつき防止）のためのもの。
// `THEME_STORAGE_KEY`・`THEME_ATTRIBUTE` と同じ値を使う（テストで、`parseTheme` と同じ振る舞いを確かめる）。
import { THEME_ATTRIBUTE, THEME_STORAGE_KEY } from './theme';

/** 保存が読めない（`localStorage` が使えない）ときは、属性を外す＝OS に合わせる */
export const THEME_BOOT_SCRIPT = `(function(){var r=document.documentElement;var t=null;try{t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)})}catch(e){t=null}if(t==="light"||t==="dark"){r.setAttribute(${JSON.stringify(THEME_ATTRIBUTE)},t)}else{r.removeAttribute(${JSON.stringify(THEME_ATTRIBUTE)})}})();\n`;

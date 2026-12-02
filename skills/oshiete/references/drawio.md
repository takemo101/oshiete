# draw.io の図を、質問に埋め込む（AI が書く XML の書式）

業務フロー・スイムレーン・シーケンス図・フローチャートを、Mermaid より細かく指定して描きたいときに読む（流れが単純なら、Mermaid で足りる）。

コードブロックの種類を `drawio` にして、中に draw.io（mxGraph）の XML を書く。画面が、**ブラウザの中で SVG にする**（同梱するものも、通信も、追加の指定も要らない）。右上の「拡大表示」で、ズーム・ドラッグできる。draw.io の「ファイル → エクスポート → XML」で得る `<mxGraphModel>…</mxGraphModel>` が、そのまま使える（`<mxfile><diagram>` で包んだ形・圧縮された形も読める。**AI が書くときは、圧縮しない `<mxGraphModel>` を書く**）。

## 書ける場所

**ブロックの Markdown**：質問・`info`・節・アンケート全体の `description`、`thanks`、compare の `aside` と `markdown` プレビュー、AI のメッセージ。**質問文（`title`）・選択肢の `description`・`pros` / `cons` などのインラインの Markdown には、書けない**（文字として出る）。

JSON の文字列に入れる：改行は `\n`。XML の属性は **`'`（シングルクォート）で書くと、`\"` を避けられる**。`check` は、図の XML を検査しない（`build` が通っても、描けないことがある）：書いたら、`open` か HTML を開いて、**図が出ること・文字が切れていないこと**を見る。

```json
{ "id": "flow", "type": "info", "title": "いまの流れ", "description": "```drawio\n<mxGraphModel><root><mxCell id='0'/><mxCell id='1' parent='0'/>…</root></mxGraphModel>\n```" }
```

## 書式の骨格

- 最初に `<mxCell id="0"/>` と `<mxCell id="1" parent="0"/>`。以降のセルは `parent="1"`（または、親になる図形の `id`）。
- 図形：`vertex="1"` と `<mxGeometry x y width height as="geometry"/>`。**子の座標は、親（レーン）の左上からの相対**。
- 線：`edge="1"`・`source`・`target`（図形の `id`）・`<mxGeometry relative="1" as="geometry"/>`。
- `value` がラベル。`html=1` を付けて、`&lt;br&gt;` で改行する（タグは文字に直される：装飾・リンク・画像は出ない）。`whiteSpace=wrap` で、図形の幅で折り返す（日本語も）。
- `value`・`style` の中の `<` `>` `"` `&` は、XML の実体（`&lt;` `&gt;` `&quot;` `&amp;`）にする。

## 使える図形（`style`）

| 図形 | style の例 |
| --- | --- |
| 四角・角丸 | `rounded=0;whiteSpace=wrap;html=1;`・`rounded=1;arcSize=20;…` |
| 楕円・菱形（分岐） | `ellipse;whiteSpace=wrap;html=1;`・`rhombus;whiteSpace=wrap;html=1;` |
| 端点・円柱（DB） | `shape=mxgraph.flowchart.terminator;…`・`shape=cylinder3;size=15;…` |
| 定義済み処理・入出力・六角形・書類 | `shape=process;`・`shape=parallelogram;`（`fixedSize=1;size=20`）・`shape=hexagon;`・`shape=document;` |
| 三角・テキストだけ・アクター | `triangle;direction=north;`・`text;html=1;`・`shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;` |
| スイムレーン | `swimlane;html=1;startSize=30;`（帯が上）・`swimlane;horizontal=0;startSize=20;`（帯が左・見出しは縦書き）。色は、帯が `fillColor`・本体が `swimlaneFillColor` |
| 表 | `shape=table;startSize=30;`＋行 `shape=tableRow;`＋セル `shape=partialRectangle;top=0;left=0;bottom=0;right=1;`（辺ごとに、線の有無） |
| シーケンス図 | 参加者 `shape=umlLifeline;perimeter=lifelinePerimeter;`（見出しの高さ `size=40`。高さ全体が生命線）・活性化の帯 `perimeter=orthogonalPerimeter;`・枠 `shape=umlFrame;width=40;height=20;`（alt・opt） |
| フローチャートの図形 | `shape=mxgraph.flowchart.` の `terminator`・`start_2`・`decision`・`database`・`document`・`process`・`predefined_process`・`data`・`preparation` |

**上の表にない `shape` は、四角で描き、図の下に「未対応の図形（…）は、四角で描きました」と出る**（BPMN・AWS などのアイコンは、四角になる）。画像（`shape=image`・`image=`）・リンクは、出ない。

## 色・線・文字

- `fillColor=#dae8fc;strokeColor=#6c8ebf;fontColor=#333333;`：**`#rgb`・`#rrggbb`・`none`・色名（`red`）・`light-dark(#fff,#121212)` だけ**。`rgb(…)`・`url(…)` は、無視される（図の下に、記録が出る）。
- 色を指定しない図形・線・文字は、画面の外観（ライト・ダーク）の標準の色。指定した地の上の、色を指定しない文字は、黒か白（地に合わせる）。純粋な黒の線・文字と白の地は、標準の色になる（ダークでも消えない）。
- `strokeWidth=2;dashed=1;opacity=60;fontSize=14;fontStyle=1`（1 太字・2 斜体・4 下線の足し算）・`align=left`・`verticalAlign=top`・`rotation=90`。

## 線（edge）

- `edgeStyle=orthogonalEdgeStyle;`：直角に曲がる線。なければ、直線。**曲がりは 1〜3 回の簡易ルーティングで、他の図形を避けない**：避けたいときは、経由点を書く。
- 接続点：`exitX=1;exitY=0.5;`（出る辺の割合）・`entryX=0.5;entryY=0;`。経由点：`<mxGeometry relative="1" as="geometry"><Array as="points"><mxPoint x="175" y="527"/></Array></mxGeometry>`（座標は、図全体）。
- ラベル：線の `value`。位置は `<mxGeometry x="-0.5" relative="1" as="geometry"><mxPoint x="10" y="-12" as="offset"/></mxGeometry>`（`x`：始点 −1〜終点 1）。線の上のラベルには、地の色が敷かれる。
- 矢印：`endArrow=classic`（既定）・`block`・`open`・`oval`・`diamond`・`none`。`startArrow`・`endFill=0`（白抜き）。
- 図形につながない線（シーケンス図のメッセージ）：`source`・`target` なしで、`<mxPoint x y as="sourcePoint"/>` と `<mxPoint x y as="targetPoint"/>`。

## 上限・失敗

XML は 500KB・セルは 2000 個・座標は ±100000・入れ子は 25 段・圧縮の展開後は 2MB まで。**1 つの `<mxfile>` に複数ページがあっても、最初のページだけ**。壊れた XML・上限超えは、**図の代わりに、理由と元の XML が文字で出る**（相手に見える）。**図は、20 個ほどの図形に収める**（多いと、相手の画面で読めない）。

## 例：二つのレーンの流れ（`<mxGraphModel>` の中身）

```xml
<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="sales" value="営業" style="swimlane;html=1;startSize=20;horizontal=0;fillColor=#dae8fc;strokeColor=#6c8ebf;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="460" height="120" as="geometry"/></mxCell>
<mxCell id="acct" value="経理" style="swimlane;html=1;startSize=20;horizontal=0;fillColor=#d5e8d4;strokeColor=#82b366;" vertex="1" parent="1"><mxGeometry x="0" y="120" width="460" height="120" as="geometry"/></mxCell>
<mxCell id="a" value="見積を&lt;br&gt;出す" style="rounded=1;whiteSpace=wrap;html=1;" vertex="1" parent="sales"><mxGeometry x="40" y="30" width="110" height="55" as="geometry"/></mxCell>
<mxCell id="b" value="承認？" style="rhombus;whiteSpace=wrap;html=1;" vertex="1" parent="sales"><mxGeometry x="210" y="25" width="100" height="65" as="geometry"/></mxCell>
<mxCell id="c" value="請求書を&lt;br&gt;作る" style="rounded=1;whiteSpace=wrap;html=1;" vertex="1" parent="acct"><mxGeometry x="300" y="30" width="110" height="55" as="geometry"/></mxCell>
<mxCell id="e1" style="edgeStyle=orthogonalEdgeStyle;html=1;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="e2" value="はい" style="edgeStyle=orthogonalEdgeStyle;html=1;exitX=1;exitY=0.5;entryX=0.5;entryY=0;" edge="1" parent="1" source="b" target="c"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>
```

見本は、`examples/showcase.survey.json` の `drawio_flow`。

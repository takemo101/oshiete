// draw.io（```drawio）の e2e で使う、作り物の XML（実際の draw.io が書き出したファイルではない）。
// SWIMLANE：プール・レーン・端点・処理・分岐・直交の矢印・線のラベルの業務フロー。SEQUENCE：生命線・活性化の帯・メッセージ・戻り・自己呼び出し・alt の枠のシーケンス図。
// FLOWCHART：`<mxfile><diagram>` で包んだ、分岐のあるフローチャート（`edgeLabel` の子・円柱・平行四辺形）。draw.io の書き出しの形（属性の並び・style）に似せて、手で書いた。
import zlib from 'node:zlib';

const BT = '```';

export const SWIMLANE = `<mxGraphModel dx="1186" dy="720" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="827" pageHeight="1169" math="0" shadow="0">
  <root>
    <mxCell id="0" />
    <mxCell id="1" parent="0" />
    <mxCell id="pool" value="受注から出荷までの流れ" style="swimlane;html=1;childLayout=stackLayout;resizeParent=1;resizeParentMax=0;horizontal=1;startSize=20;horizontalStack=0;whiteSpace=wrap;fillColor=#f5f5f5;fontColor=#333333;strokeColor=#666666;" vertex="1" parent="1">
      <mxGeometry x="40" y="40" width="760" height="450" as="geometry" />
    </mxCell>
    <mxCell id="lane1" value="営業" style="swimlane;html=1;startSize=20;horizontal=0;whiteSpace=wrap;fillColor=#dae8fc;strokeColor=#6c8ebf;swimlaneFillColor=#ffffff;" vertex="1" parent="pool">
      <mxGeometry y="20" width="760" height="140" as="geometry" />
    </mxCell>
    <mxCell id="lane2" value="経理" style="swimlane;html=1;startSize=20;horizontal=0;whiteSpace=wrap;fillColor=#d5e8d4;strokeColor=#82b366;swimlaneFillColor=#ffffff;" vertex="1" parent="pool">
      <mxGeometry y="160" width="760" height="140" as="geometry" />
    </mxCell>
    <mxCell id="lane3" value="倉庫" style="swimlane;html=1;startSize=20;horizontal=0;whiteSpace=wrap;fillColor=#ffe6cc;strokeColor=#d79b00;swimlaneFillColor=#ffffff;" vertex="1" parent="pool">
      <mxGeometry y="300" width="760" height="150" as="geometry" />
    </mxCell>
    <mxCell id="start" value="受注" style="strokeWidth=2;html=1;shape=mxgraph.flowchart.terminator;whiteSpace=wrap;" vertex="1" parent="lane1">
      <mxGeometry x="40" y="50" width="80" height="40" as="geometry" />
    </mxCell>
    <mxCell id="quote" value="見積を作成する" style="rounded=1;whiteSpace=wrap;html=1;absoluteArcSize=1;arcSize=14;strokeWidth=2;" vertex="1" parent="lane1">
      <mxGeometry x="170" y="40" width="110" height="60" as="geometry" />
    </mxCell>
    <mxCell id="ok1" value="顧客の承認" style="rhombus;whiteSpace=wrap;html=1;strokeWidth=2;" vertex="1" parent="lane1">
      <mxGeometry x="340" y="30" width="110" height="80" as="geometry" />
    </mxCell>
    <mxCell id="hold" value="注文を保留する" style="rounded=1;whiteSpace=wrap;html=1;absoluteArcSize=1;arcSize=14;strokeWidth=2;fillColor=#f8cecc;strokeColor=#b85450;" vertex="1" parent="lane1">
      <mxGeometry x="570" y="40" width="110" height="60" as="geometry" />
    </mxCell>
    <mxCell id="credit" value="与信を確認する" style="rounded=1;whiteSpace=wrap;html=1;absoluteArcSize=1;arcSize=14;strokeWidth=2;" vertex="1" parent="lane2">
      <mxGeometry x="335" y="40" width="110" height="60" as="geometry" />
    </mxCell>
    <mxCell id="ok2" value="与信は&lt;br&gt;問題ないか" style="rhombus;whiteSpace=wrap;html=1;strokeWidth=2;" vertex="1" parent="lane2">
      <mxGeometry x="490" y="30" width="110" height="80" as="geometry" />
    </mxCell>
    <mxCell id="ship" value="出荷を指示する" style="rounded=1;whiteSpace=wrap;html=1;absoluteArcSize=1;arcSize=14;strokeWidth=2;" vertex="1" parent="lane3">
      <mxGeometry x="470" y="45" width="110" height="60" as="geometry" />
    </mxCell>
    <mxCell id="done" value="出荷完了" style="strokeWidth=2;html=1;shape=mxgraph.flowchart.terminator;whiteSpace=wrap;" vertex="1" parent="lane3">
      <mxGeometry x="620" y="55" width="90" height="40" as="geometry" />
    </mxCell>
    <mxCell id="e1" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeWidth=2;" edge="1" parent="1" source="start" target="quote">
      <mxGeometry relative="1" as="geometry" />
    </mxCell>
    <mxCell id="e2" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeWidth=2;" edge="1" parent="1" source="quote" target="ok1">
      <mxGeometry relative="1" as="geometry" />
    </mxCell>
    <mxCell id="e3" value="はい" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeWidth=2;exitX=0.5;exitY=1;exitDx=0;exitDy=0;entryX=0;entryY=0.5;entryDx=0;entryDy=0;" edge="1" parent="1" source="ok1" target="credit">
      <mxGeometry relative="1" as="geometry" />
    </mxCell>
    <mxCell id="e4" value="いいえ" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeWidth=2;exitX=0.5;exitY=0;exitDx=0;exitDy=0;entryX=0.5;entryY=0;entryDx=0;entryDy=0;" edge="1" parent="1" source="ok1" target="quote">
      <mxGeometry relative="1" as="geometry">
        <Array as="points">
          <mxPoint x="435" y="70" />
          <mxPoint x="265" y="70" />
        </Array>
      </mxGeometry>
    </mxCell>
    <mxCell id="e5" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeWidth=2;" edge="1" parent="1" source="credit" target="ok2">
      <mxGeometry relative="1" as="geometry" />
    </mxCell>
    <mxCell id="e6" value="はい" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeWidth=2;" edge="1" parent="1" source="ok2" target="ship">
      <mxGeometry relative="1" as="geometry" />
    </mxCell>
    <mxCell id="e7" value="いいえ" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeWidth=2;" edge="1" parent="1" source="ok2" target="hold">
      <mxGeometry relative="1" as="geometry" />
    </mxCell>
    <mxCell id="e8" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeWidth=2;" edge="1" parent="1" source="ship" target="done">
      <mxGeometry relative="1" as="geometry" />
    </mxCell>
  </root>
</mxGraphModel>
`;

export const SEQUENCE = `<mxGraphModel dx="1100" dy="700" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="827" pageHeight="1169" math="0" shadow="0">
  <root>
    <mxCell id="0" />
    <mxCell id="1" parent="0" />
    <mxCell id="lf1" value="ブラウザ" style="shape=umlLifeline;perimeter=lifelinePerimeter;whiteSpace=wrap;html=1;container=1;dropTarget=0;collapsible=0;recursiveResize=0;outlineConnect=0;portConstraint=eastwest;newEdgeStyle={&quot;curved&quot;:0,&quot;rounded&quot;:0};" vertex="1" parent="1">
      <mxGeometry x="80" y="40" width="100" height="360" as="geometry" />
    </mxCell>
    <mxCell id="a1" value="" style="html=1;points=[[0,0,0,0,5],[0,1,0,0,-5],[1,0,0,0,5],[1,1,0,0,-5]];perimeter=orthogonalPerimeter;outlineConnect=0;targetShapes=umlLifeline;portConstraint=eastwest;newEdgeStyle={&quot;curved&quot;:0,&quot;rounded&quot;:0};" vertex="1" parent="lf1">
      <mxGeometry x="45" y="70" width="10" height="260" as="geometry" />
    </mxCell>
    <mxCell id="lf2" value="API サーバー" style="shape=umlLifeline;perimeter=lifelinePerimeter;whiteSpace=wrap;html=1;container=1;dropTarget=0;collapsible=0;recursiveResize=0;outlineConnect=0;portConstraint=eastwest;newEdgeStyle={&quot;curved&quot;:0,&quot;rounded&quot;:0};" vertex="1" parent="1">
      <mxGeometry x="300" y="40" width="100" height="360" as="geometry" />
    </mxCell>
    <mxCell id="a2" value="" style="html=1;points=[[0,0,0,0,5],[0,1,0,0,-5],[1,0,0,0,5],[1,1,0,0,-5]];perimeter=orthogonalPerimeter;outlineConnect=0;targetShapes=umlLifeline;portConstraint=eastwest;newEdgeStyle={&quot;curved&quot;:0,&quot;rounded&quot;:0};" vertex="1" parent="lf2">
      <mxGeometry x="45" y="90" width="10" height="190" as="geometry" />
    </mxCell>
    <mxCell id="lf3" value="データベース" style="shape=umlLifeline;perimeter=lifelinePerimeter;whiteSpace=wrap;html=1;container=1;dropTarget=0;collapsible=0;recursiveResize=0;outlineConnect=0;portConstraint=eastwest;newEdgeStyle={&quot;curved&quot;:0,&quot;rounded&quot;:0};" vertex="1" parent="1">
      <mxGeometry x="520" y="40" width="100" height="360" as="geometry" />
    </mxCell>
    <mxCell id="a3" value="" style="html=1;points=[[0,0,0,0,5],[0,1,0,0,-5],[1,0,0,0,5],[1,1,0,0,-5]];perimeter=orthogonalPerimeter;outlineConnect=0;targetShapes=umlLifeline;portConstraint=eastwest;newEdgeStyle={&quot;curved&quot;:0,&quot;rounded&quot;:0};" vertex="1" parent="lf3">
      <mxGeometry x="45" y="130" width="10" height="80" as="geometry" />
    </mxCell>
    <mxCell id="m1" value="注文を送信する" style="html=1;verticalAlign=bottom;endArrow=block;curved=0;rounded=0;entryX=0;entryY=0;entryDx=0;entryDy=5;" edge="1" parent="1" target="a2">
      <mxGeometry relative="1" as="geometry">
        <mxPoint x="135" y="135" as="sourcePoint" />
      </mxGeometry>
    </mxCell>
    <mxCell id="m2" value="在庫を確認する" style="html=1;verticalAlign=bottom;endArrow=block;curved=0;rounded=0;entryX=0;entryY=0;entryDx=0;entryDy=5;" edge="1" parent="1" source="a2" target="a3">
      <mxGeometry relative="1" as="geometry">
        <mxPoint x="355" y="175" as="sourcePoint" />
      </mxGeometry>
    </mxCell>
    <mxCell id="m3" value="在庫あり" style="html=1;verticalAlign=bottom;endArrow=open;dashed=1;endSize=8;curved=0;rounded=0;exitX=0;exitY=1;exitDx=0;exitDy=-5;" edge="1" parent="1" source="a3" target="a2">
      <mxGeometry relative="1" as="geometry">
        <mxPoint x="355" y="245" as="targetPoint" />
      </mxGeometry>
    </mxCell>
    <mxCell id="m4" value="受付番号" style="html=1;verticalAlign=bottom;endArrow=open;dashed=1;endSize=8;curved=0;rounded=0;exitX=0;exitY=1;exitDx=0;exitDy=-5;" edge="1" parent="1" source="a2" target="a1">
      <mxGeometry relative="1" as="geometry">
        <mxPoint x="135" y="315" as="targetPoint" />
      </mxGeometry>
    </mxCell>
    <mxCell id="m5" value="完了を表示する" style="html=1;align=left;spacingLeft=2;endArrow=block;rounded=0;edgeStyle=orthogonalEdgeStyle;curved=0;exitX=1;exitY=0.85;exitDx=0;exitDy=0;entryX=1;entryY=0.95;entryDx=0;entryDy=0;" edge="1" parent="1" source="a1" target="a1">
      <mxGeometry relative="1" as="geometry">
        <Array as="points">
          <mxPoint x="175" y="331" />
          <mxPoint x="175" y="351" />
        </Array>
      </mxGeometry>
    </mxCell>
    <mxCell id="frame" value="alt" style="shape=umlFrame;whiteSpace=wrap;html=1;pointerEvents=0;width=40;height=20;" vertex="1" parent="1">
      <mxGeometry x="50" y="100" width="610" height="270" as="geometry" />
    </mxCell>
  </root>
</mxGraphModel>
`;

export const FLOWCHART = `<mxfile host="app.diagrams.net" modified="2026-12-02T09:00:00.000Z" agent="Mozilla/5.0" version="24.7.5" type="device">
  <diagram name="ページ1" id="flow-1">
    <mxGraphModel dx="1000" dy="640" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="827" pageHeight="1169" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
        <mxCell id="s" value="開始" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;fillColor=#d5e8d4;strokeColor=#82b366;" vertex="1" parent="1">
          <mxGeometry x="200" y="20" width="80" height="80" as="geometry" />
        </mxCell>
        <mxCell id="in" value="注文データを&lt;br&gt;読み込む" style="shape=parallelogram;perimeter=parallelogramPerimeter;whiteSpace=wrap;html=1;fixedSize=1;fillColor=#dae8fc;strokeColor=#6c8ebf;" vertex="1" parent="1">
          <mxGeometry x="160" y="140" width="160" height="60" as="geometry" />
        </mxCell>
        <mxCell id="d1" value="金額は&lt;br&gt;10万円以上？" style="rhombus;whiteSpace=wrap;html=1;fillColor=#fff2cc;strokeColor=#d6b656;" vertex="1" parent="1">
          <mxGeometry x="160" y="240" width="160" height="100" as="geometry" />
        </mxCell>
        <mxCell id="p1" value="部長の承認を&lt;br&gt;もらう" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#f8cecc;strokeColor=#b85450;" vertex="1" parent="1">
          <mxGeometry x="400" y="260" width="140" height="60" as="geometry" />
        </mxCell>
        <mxCell id="p2" value="そのまま登録する" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#e1d5e7;strokeColor=#9673a6;" vertex="1" parent="1">
          <mxGeometry x="170" y="400" width="140" height="60" as="geometry" />
        </mxCell>
        <mxCell id="db" value="注文DB" style="shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;backgroundOutline=1;size=15;" vertex="1" parent="1">
          <mxGeometry x="420" y="390" width="100" height="80" as="geometry" />
        </mxCell>
        <mxCell id="end" value="終了" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;fillColor=#f5f5f5;strokeColor=#666666;fontColor=#333333;" vertex="1" parent="1">
          <mxGeometry x="200" y="520" width="80" height="80" as="geometry" />
        </mxCell>
        <mxCell id="e1" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;exitX=0.5;exitY=1;exitDx=0;exitDy=0;entryX=0.5;entryY=0;entryDx=0;entryDy=0;" edge="1" parent="1" source="s" target="in">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e2" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;" edge="1" parent="1" source="in" target="d1">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e3" value="はい" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;exitX=1;exitY=0.5;exitDx=0;exitDy=0;entryX=0;entryY=0.5;entryDx=0;entryDy=0;" edge="1" parent="1" source="d1" target="p1">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e4" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;exitX=0.5;exitY=1;exitDx=0;exitDy=0;entryX=0.5;entryY=0;entryDx=0;entryDy=0;" edge="1" parent="1" source="d1" target="p2">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e4l" value="いいえ" style="edgeLabel;html=1;align=center;verticalAlign=middle;resizable=0;points=[];" vertex="1" connectable="0" parent="e4">
          <mxGeometry x="-0.2" y="1" relative="1" as="geometry">
            <mxPoint as="offset" />
          </mxGeometry>
        </mxCell>
        <mxCell id="e5" value="承認済み" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;exitX=0.5;exitY=1;exitDx=0;exitDy=0;entryX=0.5;entryY=0;entryDx=0;entryDy=0;dashed=1;" edge="1" parent="1" source="p1" target="db">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e6" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;" edge="1" parent="1" source="p2" target="db">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e7" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;exitX=0.5;exitY=1;exitDx=0;exitDy=0;entryX=0.5;entryY=0;entryDx=0;entryDy=0;" edge="1" parent="1" source="p2" target="end">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
`;

/** `<mxfile>` の中の `<mxGraphModel>` を、draw.io の圧縮形式（URI エンコード → deflate-raw → base64）にした `<diagram>` の中身 */
export function compress(xml: string): string {
  const inner = /<mxGraphModel[\s\S]*<\/mxGraphModel>/.exec(xml)?.[0] ?? xml;
  return zlib.deflateRawSync(Buffer.from(encodeURIComponent(inner))).toString('base64');
}

export const drawioBlock = (xml: string): string => `${BT}drawio\n${xml.trim()}\n${BT}`;

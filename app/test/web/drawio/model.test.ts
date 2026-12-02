// @vitest-environment jsdom
// draw.io の XML → モデル：セル・親子の相対座標・レイヤーの順・mxfile・object の包み・上限・失敗（成功に見せない）・圧縮
import zlib from 'node:zlib';
import { expect, test } from 'vitest';
import { DrawioError } from '../../../src/web/markdown/drawio/error';
import { inflateDiagram } from '../../../src/web/markdown/drawio/inflate';
import { LIMITS } from '../../../src/web/markdown/drawio/limits';
import { edgeOf, geometry, modelOf, vertex, vertexOf, wrap } from '../../support/drawio';

test('子の座標は、親の左上からの相対（絶対にして持つ）。入れ子も', () => {
  const m = modelOf(
    wrap(
      vertex('lane', 100, 50, 300, 400, 'swimlane') +
        vertex('a', 20, 30, 10, 10, '', '', 'lane') +
        vertex('b', 5, 5, 10, 10, '', '', 'a'),
    ),
  );
  expect(vertexOf(m, 'lane').rect).toEqual({ x: 100, y: 50, w: 300, h: 400 });
  expect(vertexOf(m, 'a').rect).toMatchObject({ x: 120, y: 80 });
  expect(vertexOf(m, 'b').rect).toMatchObject({ x: 125, y: 85 });
  expect(vertexOf(m, 'a').container).toBe('lane');
  expect(vertexOf(m, 'lane').shape).toBe('swimlane');
});

test('描く順：親が子より先（定義が逆でも）・線は、そのレイヤーの図形の上・レイヤーは、定義の順', () => {
  const m = modelOf(
    `<mxGraphModel><root><mxCell id="0"/><mxCell id="L1" parent="0"/><mxCell id="L2" parent="0"/>` +
      vertex('child', 1, 1, 10, 10, '', '', 'parent') +
      vertex('parent', 0, 0, 50, 50, '', '', 'L1') +
      `<mxCell id="e" edge="1" parent="L1" source="parent" target="v2"><mxGeometry relative="1" as="geometry"/></mxCell>` +
      vertex('v2', 80, 0, 10, 10, '', '', 'L1') +
      vertex('top', 0, 0, 10, 10, '', '', 'L2') +
      `</root></mxGraphModel>`,
  );
  expect(m.items.map((i) => i.id)).toEqual(['parent', 'child', 'v2', 'e', 'top']);
});

test('線：source・target・経由点（親の座標で絶対に）・端の点・ラベルの位置。存在しない target は、無いものとして', () => {
  const m = modelOf(
    wrap(
      vertex('c', 100, 100, 200, 200) +
        vertex('a', 0, 0, 10, 10) +
        `<mxCell id="e" value="ラベル" edge="1" parent="c" source="a" target="ghost"><mxGeometry x="-0.5" y="7" relative="1" as="geometry"><mxPoint x="1" y="2" as="sourcePoint"/><mxPoint x="3" y="4" as="targetPoint"/><mxPoint x="9" y="8" as="offset"/><Array as="points"><mxPoint x="10" y="20"/></Array></mxGeometry></mxCell>`,
    ),
  );
  const e = edgeOf(m, 'e');
  expect(e.source).toBe('a');
  expect(e.target).toBeNull();
  expect(e.points).toEqual([{ x: 110, y: 120 }]); // 親（コンテナ）の原点を足す
  expect(e.sourcePoint).toEqual({ x: 101, y: 102 });
  expect(e.targetPoint).toEqual({ x: 103, y: 104 });
  expect(e.label).toEqual({ x: -0.5, y: 7, offset: { x: 9, y: 8 } });
  expect(e.text).toBe('ラベル');
});

test('線の上のラベル（親が線の頂点）は、onEdge で持つ。描く順は、線のあと', () => {
  const m = modelOf(
    wrap(
      vertex('a', 0, 0, 10, 10) +
        vertex('b', 100, 0, 10, 10) +
        `<mxCell id="e" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>` +
        `<mxCell id="lab" value="あり" style="edgeLabel;html=1;" vertex="1" connectable="0" parent="e"><mxGeometry x="0.2" y="5" relative="1" as="geometry"><mxPoint as="offset"/></mxGeometry></mxCell>`,
    ),
  );
  expect(vertexOf(m, 'lab').onEdge).toEqual({ edge: 'e', x: 0.2, y: 5, offset: { x: 0, y: 0 } });
  expect(m.items.map((i) => i.id)).toEqual(['a', 'b', 'e', 'lab']);
});

test('object・UserObject の包み：label がラベル・id は包みの id。<mxfile> の最初のページだけ（記録する）。link は持たない', () => {
  const inner = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><object label="包み" id="o1" link="https://evil.example"><mxCell style="html=1;" vertex="1" parent="1">${geometry(0, 0, 10, 10)}</mxCell></object></root></mxGraphModel>`;
  const m = modelOf(
    `<mxfile><diagram id="d" name="p1">${inner}</diagram><diagram id="d2" name="p2">${inner}</diagram></mxfile>`,
  );
  expect(vertexOf(m, 'o1').text).toBe('包み');
  expect(m.notes.join()).toContain('2 つ');
  expect(JSON.stringify(m.items)).not.toContain('evil');
});

test('html=1 のラベル：タグを外す。html でなければ、そのまま（タグも文字）', () => {
  const m = modelOf(
    wrap(
      vertex('h', 0, 0, 10, 10, 'html=1', '一<br>二<img src=x onerror=alert(1)><b>三</b>') +
        vertex('p', 0, 0, 10, 10, '', '<b>そのまま</b>'),
    ),
  );
  expect(vertexOf(m, 'h').text).toBe('一\n二三');
  expect(vertexOf(m, 'p').text).toBe('<b>そのまま</b>');
});

test('存在しない親は、最上位として描き、記録する。visible=0 は、子ごと描かない。未対応の shape は、四角で代用して記録する', () => {
  const m = modelOf(
    wrap(
      vertex('orphan', 3, 4, 10, 10, '', '', 'nowhere') +
        `<mxCell id="hid" vertex="1" visible="0" parent="1">${geometry(0, 0, 5, 5)}</mxCell>` +
        vertex('kid', 0, 0, 10, 10, '', '', 'hid') +
        vertex('odd', 0, 0, 10, 10, 'shape=mxgraph.bpmn.gateway2') +
        vertex('proto', 0, 0, 10, 10, 'shape=constructor'),
    ),
  );
  expect(vertexOf(m, 'orphan').rect).toMatchObject({ x: 3, y: 4 });
  expect(m.byId.has('hid')).toBe(false);
  expect(m.byId.has('kid')).toBe(false);
  expect(vertexOf(m, 'odd').shape).toBe('rect');
  expect(vertexOf(m, 'proto').shape).toBe('rect'); // Object.prototype の名前を、図形として引かない
  expect(m.notes.join('\n')).toContain('存在しない親');
  expect(m.notes.join('\n')).toContain('mxgraph.bpmn.gateway2');
});

test('失敗：壊れた XML・別の根・DOCTYPE・循環した親子・深すぎる入れ子・巨大な座標・セルが多すぎる・大きすぎる XML は、DrawioError', () => {
  const bad = (xml: string, re: RegExp) => {
    const attempt = () => modelOf(xml);
    expect(attempt, xml.slice(0, 60)).toThrow(DrawioError);
    expect(attempt, xml.slice(0, 60)).toThrow(re);
  };
  bad('<mxGraphModel><root>', /読めません/);
  bad('<svg xmlns="http://www.w3.org/2000/svg"/>', /mxGraphModel/);
  bad('<!DOCTYPE x [<!ENTITY a "b">]><mxGraphModel><root/></mxGraphModel>', /DOCTYPE/);
  bad(wrap(vertex('a', 0, 0, 10, 10, '', '', 'b') + vertex('b', 0, 0, 10, 10, '', '', 'a')), /循環/);
  const deep = Array.from({ length: LIMITS.depth + 2 }, (_, i) =>
    vertex(`n${i}`, 0, 0, 10, 10, '', '', i ? `n${i - 1}` : '1'),
  ).join('');
  bad(wrap(deep), /深すぎ/);
  bad(wrap(vertex('a', 1e9, 0, 10, 10)), /範囲/);
  bad(wrap(Array.from({ length: LIMITS.cells + 1 }, (_, i) => vertex(`c${i}`, 0, 0, 10, 10)).join('')), /セルが多すぎ/);
  bad(wrap(`<mxCell id="x" value="${'a'.repeat(LIMITS.xml)}" vertex="1" parent="1"/>`), /大きすぎ/);
  bad('<mxfile></mxfile>', /diagram/);
});

test('上限ちょうどは、通る（セル数・座標）', () => {
  const m = modelOf(
    wrap(
      Array.from({ length: LIMITS.cells - 3 }, (_, i) => vertex(`c${i}`, 0, 0, 10, 10)).join('') +
        vertex('far', LIMITS.coord, -LIMITS.coord, 10, 10),
    ),
  );
  expect(m.items).toHaveLength(LIMITS.cells - 2); // セル（0・1 を含む）が、ちょうど上限
});

test('圧縮された <diagram>（base64 + deflate-raw + URI エンコード）を、展開できる。壊れた・圧縮爆弾は、DrawioError', async () => {
  const xml = wrap(vertex('z', 1, 2, 30, 40, '', 'こんにちは'));
  const b64 = zlib.deflateRawSync(Buffer.from(encodeURIComponent(xml))).toString('base64');
  expect(await inflateDiagram(b64)).toBe(xml);
  // URI エンコードされていない形も、読める
  expect(await inflateDiagram(zlib.deflateRawSync(Buffer.from(xml)).toString('base64'))).toBe(xml);
  await expect(inflateDiagram('!!!not base64!!!')).rejects.toBeInstanceOf(DrawioError);
  await expect(inflateDiagram(Buffer.from('これは deflate ではない').toString('base64'))).rejects.toBeInstanceOf(
    DrawioError,
  );
  const bomb = zlib.deflateRawSync(Buffer.alloc(LIMITS.inflated + 10, 97)).toString('base64');
  await expect(inflateDiagram(bomb)).rejects.toThrow(/大きすぎ/);
});

// @vitest-environment jsdom
// 埋め込みの `#oshiete-live`：オフライン・AI モード・ホスト型の見分け。ホスト型と宣言していて読めないものは、オフラインにせず、始めない。
import { describe, expect, it } from 'vitest';
import { readEmbedded } from '../../src/web/embedded';
import { SAMPLE } from './support';

function docWith(live: string | null): Document {
  const doc = document.implementation.createHTMLDocument('t');
  const add = (id: string, text: string) => {
    const el = doc.createElement('script');
    el.type = 'application/json';
    el.id = id;
    el.textContent = text;
    doc.body.append(el);
  };
  add('oshiete-survey', JSON.stringify(SAMPLE));
  if (live !== null) add('oshiete-live', live);
  return doc;
}
const liveOf = (live: string | null) => {
  const read = readEmbedded(docWith(live));
  if (!read.ok) throw new Error(read.errors.map((e) => e.title).join());
  return read.value.live;
};

describe('#oshiete-live', () => {
  it('なければ・null なら、オフライン', () => {
    expect(liveOf(null)).toBeNull();
    expect(liveOf('null')).toBeNull();
  });

  it('AI モード（mode がない古い形でも）', () => {
    expect(liveOf('{"session":"s","api":"/api/s/s"}')).toEqual({ mode: 'ai', session: 's', api: '/api/s/s' });
  });

  it('ホスト型：共有のしかたと締め切りを読む', () => {
    const host = (share: string, deadline: string) =>
      `{"session":"s","api":"/api/s/s","mode":"host","share":"${share}","deadline":${deadline}}`;
    expect(liveOf(host('distribute', '"2026-12-20T08:00:00.000Z"'))).toEqual({
      mode: 'host',
      session: 's',
      api: '/api/s/s',
      share: 'distribute',
      deadline: '2026-12-20T08:00:00.000Z',
    });
    expect(liveOf(host('collaborate', 'null'))).toMatchObject({ mode: 'host', share: 'collaborate', deadline: null });
  });

  it('ホスト型と宣言していて、読めない（共有のしかたが不明）：オフライン・AI モードに落とさず、始めない', () => {
    const read = readEmbedded(
      docWith('{"session":"s","api":"/api/s/s","mode":"host","share":"everyone","deadline":null}'),
    );
    expect(read.ok).toBe(false);
  });
});

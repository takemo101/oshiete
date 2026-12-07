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
      respondent: { kind: 'anonymous' }, // 書かれていなければ、匿名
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

describe('#oshiete-live の respondent（招待＝記名・匿名）', () => {
  const live = (respondent: string, share = 'distribute') =>
    `{"session":"s","api":"/api/s/s","mode":"host","share":"${share}","deadline":null,"respondent":${respondent}}`;
  const failed = (json: string) => {
    const read = readEmbedded(docWith(json));
    return !read.ok;
  };

  it('招待：名前を読む。匿名と明示してもよい', () => {
    expect(liveOf(live('{"kind":"invite","name":"山田 太郎"}'))).toMatchObject({
      respondent: { kind: 'invite', name: '山田 太郎' },
    });
    expect(liveOf(live('{"kind":"anonymous"}'))).toMatchObject({ respondent: { kind: 'anonymous' } });
  });

  it('不正な respondent は、匿名に落とさず、始めない（名前の欠け・空・長すぎ・制御文字・知らない種類・共同回答との組み合わせ）', () => {
    expect(failed(live('{"kind":"invite"}'))).toBe(true);
    expect(failed(live('{"kind":"invite","name":""}'))).toBe(true);
    expect(failed(live(`{"kind":"invite","name":"${'あ'.repeat(61)}"}`))).toBe(true);
    expect(failed(live('{"kind":"invite","name":"a\\u0007b"}'))).toBe(true);
    expect(failed(live('{"kind":"member","name":"x"}'))).toBe(true);
    expect(failed(live('"山田"'))).toBe(true);
    expect(failed(live('{"kind":"invite","name":"山田"}', 'collaborate'))).toBe(true);
    expect(liveOf(live(`{"kind":"invite","name":"${'あ'.repeat(60)}"}`))).toMatchObject({
      respondent: { kind: 'invite' },
    });
  });

  it('AI モードの live は、respondent を見ない（変えない）', () => {
    expect(liveOf('{"session":"s","api":"/api/s/s","respondent":{"kind":"bad"}}')).toEqual({
      mode: 'ai',
      session: 's',
      api: '/api/s/s',
    });
  });
});

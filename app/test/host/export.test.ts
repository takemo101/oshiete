// 管理者の書き出し：`GET /api/admin/surveys/:id/definition`（intent つきの JSON）・`/html`（`oshiete build` と同じ単体 HTML）。
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { hashSurvey } from '../../src/shared';
import { workspace } from '../cli/helpers';
import { demoSurvey, questionAt } from '../support/demo-survey';
import { PNG_URI } from '../support/images';
import { FAKE_MERMAID, jsonScript } from '../support/public-dir';
import { basic, enter, json, makeHarness, publish } from './harness';

const survey = () => ({ ...demoSurvey(), id: 'ops' });
const SECRETS = ['SECRET-PURPOSE', 'SECRET-INTENT-TOOL', 'SECRET-INTENT-PAIN', 'SECRET-INTENT-LOAD'];
const withMermaid = () => {
  const s = survey();
  questionAt(s, 0, 0).description = '```mermaid\ngraph TD; A-->B\n```';
  return s;
};

describe('GET /api/admin/surveys/:id/definition', () => {
  it('保存された管理者の定義（intent を含む）を、pretty-print の JSON のダウンロードで返す', async () => {
    const h = makeHarness();
    await publish(h, survey());
    const res = await h.admin('/api/admin/surveys/ops/definition');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="ops.survey.json"');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const text = await res.text();
    expect(text).toBe(`${JSON.stringify(survey(), null, 2)}\n`);
    for (const secret of SECRETS) expect(text).toContain(secret);
  });

  it('認証なし・違うパスワード・回答者は 401（中身を出さない）', async () => {
    const h = makeHarness();
    await publish(h, survey(), { share: 'distribute', password: 'pw' });
    for (const path of ['/api/admin/surveys/ops/definition', '/api/admin/surveys/ops/html']) {
      const none = await h.call(path);
      expect(none.status, path).toBe(401);
      expect(none.headers.get('www-authenticate')).toContain('Basic');
      expect(await none.text()).not.toContain('SECRET');
      expect((await h.call(path, { authorization: basic('admin', 'wrong') })).status).toBe(401);
    }
  });

  it('ないアンケートは 404、不正な id は 400（いつもの形）', async () => {
    const h = makeHarness();
    for (const kind of ['definition', 'html']) {
      const none = await h.admin(`/api/admin/surveys/nothing/${kind}`);
      expect(none.status).toBe(404);
      expect(await json(none)).toMatchObject({ ok: false, kind: 'not-found' });
      expect((await h.admin(`/api/admin/surveys/BAD_ID/${kind}`)).status).toBe(400);
    }
  });
});

describe('GET /api/admin/surveys/:id/html', () => {
  it('単体 HTML のダウンロード：顧客向け（intent・purpose なし）・同じハッシュ・サーバーにつながない', async () => {
    const h = makeHarness();
    await publish(h, survey(), { share: 'distribute', password: 'pw' });
    const res = await h.admin('/api/admin/surveys/ops/html');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="ops.html"');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const html = await res.text();
    for (const secret of SECRETS) expect(html).not.toContain(secret);
    expect(jsonScript(html, 'oshiete-live')).toBeNull();
    expect(html).not.toContain('/api/s/');
    expect(jsonScript(html, 'oshiete-survey')).toMatchObject({ id: 'ops', title: '業務ヒアリング' });
    expect(jsonScript(html, 'oshiete-meta')).toEqual({ hash: hashSurvey(survey()), built: h.now() });
    // 回答者の画面（/s/:id）と、同じハッシュ（`oshiete build` で配ったものの回答が、ホストの定義と照らせる）
    const jar = await enter(h, 'ops', 'pw');
    const page = await (await h.call('/s/ops', { cookie: jar.header() })).text();
    expect(jsonScript(page, 'oshiete-meta')).toMatchObject({ hash: hashSurvey(survey()) });
  });

  it('mermaid は、使う定義にだけ同梱する（中の </script は、壊れない）', async () => {
    const h = makeHarness();
    await publish(h, survey());
    const other = { ...withMermaid(), id: 'diagram' };
    await publish(h, other);
    const plain = await (await h.admin('/api/admin/surveys/ops/html')).text();
    const diagram = await (await h.admin('/api/admin/surveys/diagram/html')).text();
    expect(plain).not.toContain('__mermaid');
    expect(diagram).toContain('__mermaid');
    expect(diagram.length - plain.length).toBeGreaterThanOrEqual(FAKE_MERMAID.length);
    expect((diagram.match(/<script/gi) ?? []).length).toBe((diagram.match(/<\/script>/gi) ?? []).length);
  });

  it('閲覧禁止（hidden）・参照のみのアンケートも、管理者は書き出せる（回答者は、404 のまま）', async () => {
    const h = makeHarness();
    await publish(h, survey());
    expect((await h.admin('/api/admin/surveys/ops/hide', { method: 'POST', json: {} })).status).toBe(200);
    expect((await h.call('/s/ops')).status).toBe(404);
    const def = await h.admin('/api/admin/surveys/ops/definition');
    expect(def.status).toBe(200);
    expect(await def.text()).toContain('SECRET-INTENT-TOOL');
    const html = await h.admin('/api/admin/surveys/ops/html');
    expect(html.status).toBe(200);
    expect(await html.text()).not.toContain('SECRET-INTENT-TOOL');
  });
});

describe('oshiete build と、同じ HTML', () => {
  /** ホストの書き出しと、書き出した定義を `oshiete build` した HTML が、`built`（時刻）以外は、1 文字も違わない */
  async function expectSameAsBuild(definition: Record<string, unknown>): Promise<void> {
    const h = makeHarness();
    await publish(h, definition);
    const id = String(definition.id);
    const exported = await (await h.admin(`/api/admin/surveys/${id}/definition`)).text();
    const fromHost = await (await h.admin(`/api/admin/surveys/${id}/html`)).text();

    const ws = workspace();
    try {
      const dir = ws.work();
      fs.writeFileSync(path.join(dir, 'in.json'), exported);
      const built = await ws.run(['build', path.join(dir, 'in.json'), '-o', path.join(dir, 'out.html')]);
      expect(built.code, built.stdout).toBe(0);
      const fromBuild = fs.readFileSync(path.join(dir, 'out.html'), 'utf8');
      const normalize = (html: string): string => html.replace(/"built":"[^"]*"/, '"built":"T"');
      expect(normalize(fromHost)).toBe(normalize(fromBuild));
      expect(normalize(fromHost)).toContain('"built":"T"');
    } finally {
      await ws.cleanup();
    }
  }

  it('ふつうの定義（intent・purpose つき）', async () => {
    await expectSameAsBuild(survey());
  });

  it('mermaid・埋め込み画像（data URI）つきの定義', async () => {
    const s = withMermaid();
    questionAt(s, 0, 1).description = `![図](${PNG_URI})`;
    await expectSameAsBuild(s);
  });
});

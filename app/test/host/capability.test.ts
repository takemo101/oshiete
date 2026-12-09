// 能力の表（回答者の API × モード × 状態）：同じ操作が、状態ごとに、仕様どおりに通る／断られる。
// 仕様：docs/design.md「公開の状態」「招待モード」「共同回答」。表そのものを、テストにしている（出る／出ない／拒否の取り違えを、固定する）。
import { afterAll, describe, expect, it } from 'vitest';
import { FileHostRepository } from '../../src/server/host-file-repository';
import { type Answer, buildAnswersDoc, emptySheet, hashSurvey, parseSurvey, toAnswersFile } from '../../src/shared';
import { demoSurvey, someAnswers, stateBody } from '../support/demo-survey';
import { rmTmp, tmpDir } from '../support/tmp';
import {
  durableObjectsAvailable,
  enter,
  type Harness,
  Jar,
  json,
  makeHarness,
  publish,
  ROOM_BACKENDS,
  seededRandom,
} from './harness';

const DAY = 86_400_000;
const survey = () => ({ ...demoSurvey(), id: 'ops' });
/** 保存先・部屋の実装：メモリ・ファイル（`host dev`）・D1＋Durable Object（Worker） */
type Backend = 'memory' | 'file' | 'durable-object';
const BACKENDS: readonly Backend[] = [
  'memory',
  'file',
  ...ROOM_BACKENDS.filter((b) => b === 'durable-object' && durableObjectsAvailable),
];
const tmpDirs: string[] = [];
afterAll(() => {
  for (const d of tmpDirs) rmTmp(d);
});
function harnessOn(backend: Backend, seed: number): Harness {
  if (backend === 'file') {
    const dir = tmpDir();
    tmpDirs.push(dir);
    return makeHarness({ random: seededRandom(seed), repo: new FileHostRepository(dir) });
  }
  return makeHarness({ random: seededRandom(seed), rooms: backend });
}

type Mode = 'password' | 'no-password' | 'invite' | 'collaborate';
/** 回答者から見た状態。`invite-expired`・`revoked`・`reissued`・`removed` は、招待だけ */
type State = 'open' | 'closed' | 'expired' | 'hidden' | 'invite-expired' | 'revoked' | 'reissued' | 'removed';

interface Scene {
  readonly h: Harness;
  /** 回答者のクッキー（状態を変える前に、入っておく） */
  readonly jar: Jar;
  /** 管理者が、その状態にする */
  apply(state: State): Promise<void>;
}

async function scene(mode: Mode, backend: Backend): Promise<Scene> {
  const h = harnessOn(backend, 5);
  const admin = (path: string, json?: unknown) => h.admin(`/api/admin/surveys/ops${path}`, { json });
  if (mode === 'invite') {
    await publish(h, survey(), { share: 'distribute', access: 'invite' });
    const added = (await (await admin('/invites', { names: ['花子'], expiresAt: null })).json()) as {
      invites: { id: string; url: string }[];
    };
    const [invite] = added.invites;
    if (invite === undefined) throw new Error('招待者を作れません');
    const jar = new Jar().take(await h.call(new URL(invite.url).pathname));
    return {
      h,
      jar,
      async apply(state) {
        await applyCommon(h, state);
        if (state === 'invite-expired')
          await h.admin(`/api/admin/surveys/ops/invites/${invite.id}`, {
            method: 'PATCH',
            json: { expiresAt: new Date(h.nowMs() - 1000).toISOString() },
          });
        if (state === 'revoked') await admin(`/invites/${invite.id}/revoke`, {});
        if (state === 'reissued') await admin(`/invites/${invite.id}/reissue`, {});
        if (state === 'removed') await h.admin(`/api/admin/surveys/ops/invites/${invite.id}`, { method: 'DELETE' });
      },
    };
  }
  if (mode === 'collaborate') {
    const published = await publish(h, survey(), { share: 'collaborate' });
    return {
      h,
      jar: await enter(h, 'ops', String(published.password)),
      apply: (s) => applyCommon(h, s, 'collaborate'),
    };
  }
  if (mode === 'no-password') {
    await publish(h, survey(), { share: 'distribute', noPassword: true });
    return { h, jar: new Jar().take(await h.call('/s/ops')), apply: (s) => applyCommon(h, s) };
  }
  await publish(h, survey(), { share: 'distribute', password: 'pw' });
  return { h, jar: await enter(h, 'ops', 'pw'), apply: (s) => applyCommon(h, s) };
}

async function applyCommon(
  h: Harness,
  state: State,
  share: 'distribute' | 'collaborate' = 'distribute',
): Promise<void> {
  if (state === 'closed') await h.admin('/api/admin/surveys/ops/close', { json: { message: '終わり' } });
  if (state === 'hidden') await h.admin('/api/admin/surveys/ops/hide', { json: {} });
  if (state === 'expired') {
    await h.admin('/api/admin/surveys/ops', {
      method: 'PUT',
      json: { survey: survey(), share, deadline: new Date(h.nowMs() + DAY).toISOString() },
    });
    h.advance(2 * DAY);
  }
}

/** 回答者の 4 つの操作。`state`＝配布の自分の回答／共同回答の部屋 */
function probes(mode: Mode, s: Scene) {
  const cookie = s.jar.header();
  const collaborate = mode === 'collaborate';
  return {
    page: () => s.h.call('/s/ops', { cookie }),
    read: () => s.h.call(collaborate ? '/api/s/ops/room' : '/api/s/ops/state', { cookie }),
    write: () =>
      collaborate
        ? s.h.call('/api/s/ops/room/ops', { cookie, json: { ops: [] } })
        : s.h.call('/api/s/ops/state', { method: 'PUT', cookie, json: stateBody(someAnswers()) }),
    submit: () =>
      s.h.call('/api/s/ops/submit', {
        cookie,
        json: collaborate ? {} : stateBody(someAnswers(), { finished: true }),
      }),
  };
}

/** 期待：[ページ, 読む, 書く, 提出] の状態コード。参照のみ＝読めて書けない。閲覧禁止＝存在しない。招待の無効＝認証が要る */
const OPEN = [200, 200, 200, 200];
const VIEW_ONLY = [200, 200, 409, 409];
const GONE = [404, 404, 404, 404];
/** 招待が使えない：ページは「招待の URL から」の案内（200）、API は 401 */
const NO_PASS = [200, 401, 401, 401];

const TABLE: readonly { mode: Mode; state: State; expect: readonly number[] }[] = [
  ...(['password', 'no-password', 'collaborate', 'invite'] as const).flatMap((mode) => [
    { mode, state: 'open' as const, expect: OPEN },
    { mode, state: 'closed' as const, expect: VIEW_ONLY },
    { mode, state: 'expired' as const, expect: VIEW_ONLY },
    { mode, state: 'hidden' as const, expect: GONE },
  ]),
  { mode: 'invite', state: 'invite-expired', expect: VIEW_ONLY },
  { mode: 'invite', state: 'revoked', expect: NO_PASS },
  { mode: 'invite', state: 'reissued', expect: NO_PASS },
  { mode: 'invite', state: 'removed', expect: NO_PASS },
];

describe.each(BACKENDS)('回答者の API：モード × 状態（%s）', (backend) => {
  it.each(TABLE)('$mode × $state → ページ・読む・書く・提出 = $expect', async ({ mode, state, expect: want }) => {
    const s = await scene(mode, backend);
    await s.apply(state);
    const p = probes(mode, s);
    const got = [(await p.page()).status, (await p.read()).status, (await p.write()).status, (await p.submit()).status];
    expect(got).toEqual(want);
  });

  it.each(['password', 'no-password', 'collaborate', 'invite'] as const)(
    '%s：参照のみのあと公開に戻すと、同じ回答者が、また書ける（回答も残っている）',
    async (mode) => {
      const s = await scene(mode, backend);
      await s.apply('closed');
      await s.h.admin('/api/admin/surveys/ops/open', { json: {} });
      const p = probes(mode, s);
      expect((await p.write()).status).toBe(200);
      expect((await p.submit()).status).toBe(200);
      // 提出のあとも、期限まで、同じ回答者は、書ける（再編集）
      expect((await p.write()).status).toBe(200);
    },
  );

  it.each(['password', 'collaborate', 'invite'] as const)(
    '%s：閲覧禁止から戻すと、入り直さなくても、また使える（回答は残っている）',
    async (mode) => {
      const s = await scene(mode, backend);
      const p = probes(mode, s);
      expect((await p.submit()).status).toBe(200);
      await s.apply('hidden');
      expect((await p.read()).status).toBe(404);
      await s.h.admin('/api/admin/surveys/ops/open', { json: {} });
      const read = await json(await p.read());
      if (mode === 'collaborate') expect((read.room as { submittedAt: unknown }).submittedAt).not.toBeNull();
      else expect(read.state).not.toBeNull();
    },
  );
});

describe.each(BACKENDS)('回答者の入口：状態ごとに、入れる／入れない（%s）', (backend) => {
  it('パスワード：参照のみ・期限切れでも入れる。閲覧禁止は 404（unlock も）', async () => {
    for (const state of ['closed', 'expired'] as const) {
      const s = await scene('password', backend);
      await s.apply(state);
      expect((await s.h.call('/s/ops/unlock', { json: { password: 'pw' } })).status).toBe(200);
    }
    const s = await scene('password', backend);
    await s.apply('hidden');
    expect((await s.h.call('/s/ops/unlock', { json: { password: 'pw' } })).status).toBe(404);
  });

  it('招待の URL：参照のみ・期限切れ・招待者の期限切れでも入れる（303）。閲覧禁止は 404。取り消しは 403', async () => {
    const urlOf = async (h: Harness, expiresAt: string | null = null) => {
      const added = (await (
        await h.admin('/api/admin/surveys/ops/invites', { json: { names: [`n${Math.random()}`], expiresAt } })
      ).json()) as { invites: { id: string; url: string }[] };
      const [first] = added.invites;
      if (first === undefined) throw new Error('招待者を作れません');
      return { path: new URL(first.url).pathname, id: first.id };
    };
    const enterWith = async (state: State, expect_: number) => {
      const h = harnessOn(backend, 9);
      await publish(h, survey(), { share: 'distribute', access: 'invite' });
      const { path, id } = await urlOf(h, state === 'invite-expired' ? new Date(h.nowMs() + 1000).toISOString() : null);
      if (state === 'invite-expired') h.advance(5000);
      if (state === 'revoked') await h.admin(`/api/admin/surveys/ops/invites/${id}/revoke`, { json: {} });
      await applyCommon(h, state);
      expect((await h.call(path)).status).toBe(expect_);
    };
    await enterWith('open', 303);
    await enterWith('closed', 303);
    await enterWith('expired', 303);
    await enterWith('invite-expired', 303);
    await enterWith('hidden', 404);
    await enterWith('revoked', 403);
  });
});

describe.each(BACKENDS)('パスワードの変更と回答者（%s）', (backend) => {
  it.each(['password', 'no-password', 'collaborate'] as const)(
    '%s：パスワードを変える（外す）と、古いクッキーの API は 401。ページから入り直しても、同じ回答者（自分の回答に戻れる）',
    async (mode) => {
      const s = await scene(mode, backend);
      const p = probes(mode, s);
      expect((await p.write()).status).toBe(200);
      expect((await p.submit()).status).toBe(200);
      const body = mode === 'password' || mode === 'collaborate' ? { noPassword: true } : { password: 'new-pw' };
      expect((await s.h.admin('/api/admin/surveys/ops/password', { json: body })).status).toBe(200);
      expect((await p.read()).status).toBe(401);
      // 入り直す：パスワードなしになった／もとからなし＝ページを開くだけ。パスワードが付いた＝入力する
      if ('noPassword' in body) {
        s.jar.take(await s.h.call('/s/ops', { cookie: s.jar.header() }));
      } else {
        s.jar.take(await s.h.call('/s/ops/unlock', { json: { password: 'new-pw' }, cookie: s.jar.header() }));
      }
      const read = await json(await probes(mode, s).read());
      if (mode === 'collaborate') expect((read.room as { submittedAt: unknown }).submittedAt).not.toBeNull();
      else expect(read.state).not.toBeNull();
    },
  );
});

/* ---------- 管理 API ⇄ MCP：同じ操作は、同じ状態で、同じ可否 ---------- */

interface Mcp {
  isError: boolean;
  kind?: string;
  value: Record<string, unknown>;
}
async function mcp(h: Harness, secret: string, name: string, args: Record<string, unknown>): Promise<Mcp> {
  const res = await h.call('/mcp', {
    json: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    authorization: `Bearer ${secret}`,
  });
  const body = (await res.json()) as { result: { isError?: boolean; content: { text: string }[] } };
  const text = body.result.content[0]?.text ?? '{}';
  const value = JSON.parse(text) as Record<string, unknown>;
  return {
    isError: body.result.isError === true,
    kind: typeof value.kind === 'string' ? value.kind : undefined,
    value,
  };
}

type Setup = 'password' | 'invite' | 'collaborate';
const SETUPS: readonly Setup[] = ['password', 'invite', 'collaborate'];
const STATES: readonly ('open' | 'closed' | 'hidden' | 'expired')[] = ['open', 'closed', 'hidden', 'expired'];

async function adminScene(setup: Setup, state: (typeof STATES)[number]) {
  const h = makeHarness({ random: seededRandom(3) });
  await publish(h, survey(), {
    share: setup === 'collaborate' ? 'collaborate' : 'distribute',
    ...(setup === 'invite' ? { access: 'invite' } : {}),
  });
  if (setup === 'invite') await h.admin('/api/admin/surveys/ops/invites', { json: { names: ['花子'] } });
  const made = (await (await h.admin('/api/admin/keys', { json: { name: 'k' } })).json()) as { secret: string };
  await applyCommon(h, state, setup === 'collaborate' ? 'collaborate' : 'distribute');
  return { h, secret: made.secret };
}

const OPS: readonly {
  name: string;
  tool: string;
  args: Record<string, unknown>;
  admin: (h: Harness) => Promise<Response>;
}[] = [
  {
    name: '一覧の 1 件',
    tool: 'oshiete_get_survey',
    args: { id: 'ops' },
    admin: (h) => h.admin('/api/admin/surveys/ops'),
  },
  {
    name: '定義',
    tool: 'oshiete_get_definition',
    args: { id: 'ops' },
    admin: (h) => h.admin('/api/admin/surveys/ops/definition'),
  },
  {
    name: '回答',
    tool: 'oshiete_get_responses',
    args: { id: 'ops' },
    admin: (h) => h.admin('/api/admin/surveys/ops/responses'),
  },
  {
    name: '集計',
    tool: 'oshiete_get_aggregate',
    args: { id: 'ops' },
    admin: (h) => h.admin('/api/admin/surveys/ops/aggregate'),
  },
  {
    name: '招待者の一覧',
    tool: 'oshiete_list_invites',
    args: { id: 'ops' },
    admin: (h) => h.admin('/api/admin/surveys/ops/invites'),
  },
  {
    name: '招待者の追加',
    tool: 'oshiete_add_invites',
    args: { id: 'ops', names: ['次郎'] },
    admin: (h) => h.admin('/api/admin/surveys/ops/invites', { json: { names: ['次郎'] } }),
  },
  {
    name: '公開中に戻す',
    tool: 'oshiete_set_status',
    args: { id: 'ops', status: 'open' },
    admin: (h) => h.admin('/api/admin/surveys/ops/open', { json: {} }),
  },
  {
    name: '参照のみ',
    tool: 'oshiete_set_status',
    args: { id: 'ops', status: 'closed' },
    admin: (h) => h.admin('/api/admin/surveys/ops/close', { json: {} }),
  },
  {
    name: '閲覧禁止',
    tool: 'oshiete_set_status',
    args: { id: 'ops', status: 'hidden' },
    admin: (h) => h.admin('/api/admin/surveys/ops/hide', { json: {} }),
  },
  {
    name: 'パスワード',
    tool: 'oshiete_set_password',
    args: { id: 'ops', mode: 'auto' },
    admin: (h) => h.admin('/api/admin/surveys/ops/password', { json: {} }),
  },
  {
    name: '定義の差し替え（回答なし）',
    tool: 'oshiete_update_survey',
    args: { id: 'ops', definition: { ...survey(), title: '直した' } },
    admin: (h) =>
      h.admin('/api/admin/surveys/ops', {
        method: 'PUT',
        json: { survey: { ...survey(), title: '直した' }, share: 'x' },
      }),
  },
  {
    name: '削除',
    tool: 'oshiete_delete_survey',
    args: { id: 'ops', confirmId: 'ops' },
    admin: (h) => h.admin('/api/admin/surveys/ops?confirm=ops', { method: 'DELETE' }),
  },
];

describe('管理 API と MCP：モード × 状態 × 操作で、可否が同じ', () => {
  for (const setup of SETUPS) {
    for (const state of STATES) {
      for (const op of OPS) {
        // 定義の差し替え（管理 API の PUT）は share が要る：アンケートと同じ値にする
        it(`${setup} × ${state} × ${op.name}`, async () => {
          const a = await adminScene(setup, state);
          const b = await adminScene(setup, state);
          const admin =
            op.tool === 'oshiete_update_survey'
              ? await a.h.admin('/api/admin/surveys/ops', {
                  method: 'PUT',
                  json: {
                    survey: { ...survey(), title: '直した' },
                    share: setup === 'collaborate' ? 'collaborate' : 'distribute',
                  },
                })
              : await op.admin(a.h);
          const viaMcp = await mcp(b.h, b.secret, op.tool, op.args);
          expect({ op: op.name, ok: !viaMcp.isError, kind: viaMcp.kind }).toEqual({
            op: op.name,
            ok: admin.ok,
            kind: admin.ok ? undefined : ((await admin.json()) as { kind?: string }).kind,
          });
        });
      }
    }
  }
});

/* ---------- 管理者の操作：状態に依らず通る（取り込み・招待者の操作・削除・回答を読む） ---------- */

const parsedSurvey = (() => {
  const parsed = parseSurvey(survey());
  if (!parsed.ok) throw new Error('定義が通りません');
  return parsed.value.survey;
})();
/** オフラインの HTML が書き出す回答ファイル */
function answersFile(answers: Record<string, Answer>): string {
  const doc = buildAnswersDoc(
    parsedSurvey,
    { ...emptySheet(), answers, respondent: '田中', finished: true },
    { hash: hashSurvey(survey()), now: '2026-11-01T03:00:00.000Z' },
  );
  return toAnswersFile(parsedSurvey, doc);
}
const FILE = answersFile({ tool: { value: 'excel' }, memo: { value: '引き継ぎが大変です' } });

describe('管理者の操作は、公開の状態に依らず通る', () => {
  it.each(STATES)(
    '取り込み（配布＋パスワード）：%s でも入る。入ったあと、MCP の差し替えは has-responses・削除は件数の確認が要る',
    async (state) => {
      const { h, secret } = await adminScene('password', state);
      const res = await h.admin('/api/admin/surveys/ops/import', { json: { files: [{ name: 'a.md', text: FILE }] } });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ imported: 1, duplicates: 0 });
      const row = await json(await h.admin('/api/admin/surveys/ops'));
      expect(row).toMatchObject({ respondents: { total: 1, submitted: 1 } });
      const update = await mcp(h, secret, 'oshiete_update_survey', {
        id: 'ops',
        definition: { ...survey(), title: 'x' },
      });
      expect(update).toMatchObject({ isError: true, kind: 'has-responses' });
      const del = await mcp(h, secret, 'oshiete_delete_survey', { id: 'ops', confirmId: 'ops' });
      expect(del).toMatchObject({ isError: true, kind: 'confirm-mismatch' });
      expect(
        (await mcp(h, secret, 'oshiete_delete_survey', { id: 'ops', confirmId: 'ops', confirmResponses: 1 })).isError,
      ).toBe(false);
    },
  );

  it.each(['invite', 'collaborate'] as const)('取り込みは %s では 409（状態に依らず）', async (setup) => {
    for (const state of STATES) {
      const { h } = await adminScene(setup, state);
      const res = await h.admin('/api/admin/surveys/ops/import', { json: { files: [{ name: 'a.md', text: FILE }] } });
      expect([setup, state, res.status]).toEqual([setup, state, 409]);
    }
  });

  it.each(STATES)('招待者の操作（追加・改名・期限・取り消し・再発行・削除）は、%s でも通る', async (state) => {
    const { h } = await adminScene('invite', state);
    const api = (path: string, init: Parameters<Harness['admin']>[1]) =>
      h.admin(`/api/admin/surveys/ops/invites${path}`, init);
    const [first] = ((await (await api('', {})).json()) as { invites: { id: string }[] }).invites;
    if (first === undefined) throw new Error('招待者がいません');
    const base = `/${first.id}`;
    const results = [
      (await api('', { json: { names: ['次郎'] } })).status,
      (await api(base, { method: 'PATCH', json: { name: '花子（改）' } })).status,
      (await api(base, { method: 'PATCH', json: { expiresAt: new Date(h.nowMs() + DAY).toISOString() } })).status,
      (await api(`${base}/revoke`, { json: {} })).status,
      (await api(`${base}/reissue`, { json: {} })).status,
      (await api(base, { method: 'DELETE' })).status,
    ];
    expect(results).toEqual([201, 200, 200, 200, 200, 200]);
  });

  it.each(['password', 'invite', 'collaborate'] as const)(
    '%s：閲覧禁止でも、管理者は、回答・集計・定義を読める。パスワードも変えられる（招待を除く）',
    async (setup) => {
      const { h } = await adminScene(setup, 'hidden');
      for (const path of ['responses', 'aggregate', 'definition', 'table.csv', 'html']) {
        expect([path, (await h.admin(`/api/admin/surveys/ops/${path}`)).status]).toEqual([path, 200]);
      }
      const pw = await h.admin('/api/admin/surveys/ops/password', { json: {} });
      expect(pw.status).toBe(setup === 'invite' ? 409 : 200);
    },
  );
});

describe('削除して、同じ ID で公開し直す', () => {
  it.each(BACKENDS)('旧クッキーは、新しいアンケートの入口（パスワード）を、すり抜けられない（%s）', async (backend) => {
    const s = await scene('password', backend);
    const { h } = s;
    expect((await h.admin('/api/admin/surveys/ops?confirm=ops', { method: 'DELETE' })).status).toBe(200);
    h.advance(1000);
    await publish(h, survey(), { share: 'distribute', password: 'brand-new' });
    const cookie = s.jar.header();
    // パスワードの入力画面が出る（200 だが、画面は、回答の画面ではない）。API は 401
    expect((await h.call('/api/s/ops/state', { cookie })).status).toBe(401);
    expect((await h.call('/api/s/ops/state', { method: 'PUT', cookie, json: stateBody(someAnswers()) })).status).toBe(
      401,
    );
    const page = await h.call('/s/ops', { cookie });
    expect(await page.text()).not.toContain('oshiete-live');
    // 新しいパスワードで入れば、普通に使える
    const again = await enter(h, 'ops', 'brand-new');
    expect((await h.call('/api/s/ops/state', { cookie: again.header() })).status).toBe(200);
  });
});

describe('期限が過ぎたアンケートを「公開中」に戻す', () => {
  it('管理 API・MCP とも、結果の effectiveStatus は closed のまま。MCP は、期限を直す案内（note）を添える', async () => {
    const { h, secret } = await adminScene('password', 'expired');
    const viaApi = await json(await h.admin('/api/admin/surveys/ops/open', { json: {} }));
    expect(viaApi).toMatchObject({ status: 'open', effectiveStatus: 'closed' });
    const viaMcp = await mcp(h, secret, 'oshiete_set_status', { id: 'ops', status: 'open' });
    expect(viaMcp.value).toMatchObject({ status: 'open', effectiveStatus: 'closed' });
    expect(String(viaMcp.value.note)).toContain('oshiete_set_deadline');
    // 期限を直せば、書ける。note は、出ない
    expect((await mcp(h, secret, 'oshiete_set_deadline', { id: 'ops', deadline: null })).isError).toBe(false);
    const fixed = await mcp(h, secret, 'oshiete_set_status', { id: 'ops', status: 'open' });
    expect(fixed.value).toMatchObject({ effectiveStatus: 'open' });
    expect(fixed.value.note).toBeUndefined();
  });
});

describe('パスワードのクッキーの Secure：https のときだけ', () => {
  it('https（本番）は Secure あり。手元の http（host dev）は Secure なし', async () => {
    const h = makeHarness({ random: seededRandom(5) });
    await publish(h, survey(), { share: 'distribute', password: 'pw' });
    const unlock = (origin: string) =>
      h.app.request(`${origin}/s/ops/unlock`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-requested-with': 'oshiete' },
        body: JSON.stringify({ password: 'pw' }),
      });
    expect((await unlock('https://oshiete.test')).headers.get('set-cookie') ?? '').toMatch(/Secure/i);
    const local = await unlock('http://127.0.0.1:8787');
    expect(local.status).toBe(200);
    expect(local.headers.get('set-cookie') ?? '').toMatch(/oshiete_s_ops=/);
    expect(local.headers.get('set-cookie') ?? '').not.toMatch(/Secure/i);
    // パスワードなしの入口（GET /s/:id）も同じ
    await publish(h, { ...survey(), id: 'open-door' }, { share: 'distribute', noPassword: true });
    expect((await h.app.request('https://oshiete.test/s/open-door')).headers.get('set-cookie') ?? '').toMatch(
      /Secure/i,
    );
    expect((await h.app.request('http://127.0.0.1:8787/s/open-door')).headers.get('set-cookie') ?? '').not.toMatch(
      /Secure/i,
    );
  });
});

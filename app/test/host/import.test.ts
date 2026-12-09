// 回答ファイルの取り込み（管理者）：配布＋パスワードのアンケートに、匿名の回答として足す。再取り込みは増えない。1 つ不正でも、ほかは入る。
import { describe, expect, it } from 'vitest';
import { type Answer, buildAnswersDoc, emptySheet, hashSurvey, parseSurvey, toAnswersFile } from '../../src/shared';
import { demoSurvey } from '../support/demo-survey';
import { type Harness, json, makeHarness, publish, seededRandom } from './harness';

const definition = (id = 'ops') => ({ ...demoSurvey(), id });
const survey = (id = 'ops') => {
  const parsed = parseSurvey(definition(id));
  if (!parsed.ok) throw new Error('定義が通りません');
  return parsed.value.survey;
};

interface FileOpts {
  readonly respondent?: string;
  readonly finished?: boolean;
  readonly startedAt?: string;
  readonly updatedAt?: string;
  readonly id?: string;
  readonly hash?: string | null;
  readonly json?: boolean;
}
/** オフラインの HTML が書き出す回答ファイル（.md／.json） */
function answersFile(answers: Record<string, Answer>, o: FileOpts = {}): string {
  const s = survey(o.id ?? 'ops');
  const sheet = {
    ...emptySheet(),
    answers,
    respondent: o.respondent ?? '田中',
    startedAt: o.startedAt ?? '2026-11-01T01:00:00.000Z',
    updatedAt: o.updatedAt ?? '2026-11-01T02:00:00.000Z',
    finished: o.finished ?? true,
  };
  const hash = o.hash === null ? undefined : (o.hash ?? hashSurvey(definition(o.id ?? 'ops')));
  const doc = buildAnswersDoc(s, sheet, { hash, now: '2026-11-01T03:00:00.000Z' });
  return o.json === true ? JSON.stringify(doc) : toAnswersFile(s, doc);
}
const some = (extra: Record<string, Answer> = {}): Record<string, Answer> => ({
  tool: { value: 'excel' },
  pain: { value: ['double', 'lost'] },
  load: { value: 4 },
  memo: { value: '引き継ぎが大変です' },
  ...extra,
});

async function setup(access: Record<string, unknown> = { password: 'pw' }) {
  const h = makeHarness({ random: seededRandom(3) });
  await publish(h, definition(), { share: 'distribute', ...access });
  return h;
}
const post = (h: Harness, files: { name: string; text: string }[], dryRun?: boolean, id = 'ops') =>
  h.admin(`/api/admin/surveys/${id}/import`, { json: { files, ...(dryRun === undefined ? {} : { dryRun }) } });
const responses = async (h: Harness) =>
  (await json(await h.admin('/api/admin/surveys/ops/responses'))).responses as {
    rid: string;
    status: string;
    name?: string;
    doc: { respondent?: { name: string }; answers: { id: string; status: string }[] };
  }[];

describe('取り込み：成功', () => {
  it('.md と .json の 2 件が入る。報告・一覧・集計・CSV に出る。回答者名・時刻・提出済みは、ファイルのとおり', async () => {
    const h = await setup();
    const res = await post(h, [
      { name: 'a.md', text: answersFile(some()) },
      {
        name: 'b.json',
        text: answersFile(some({ tool: { value: 'paper' } }), { respondent: '佐藤', finished: false, json: true }),
      },
    ]);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      dryRun: false,
      imported: 2,
      duplicates: 0,
      skipped: [],
      warnings: [],
      files: [
        { name: 'a.md', status: 'imported', respondent: '田中', answered: 4 },
        { name: 'b.json', status: 'imported', respondent: '佐藤', answered: 4 },
      ],
    });
    const list = await responses(h);
    expect(list).toHaveLength(2);
    expect(list.every((r) => /^imp_[0-9a-f]{32}$/.test(r.rid))).toBe(true);
    expect(list.every((r) => r.name === undefined)).toBe(true); // 匿名（招待の名前は、ない）
    const byName = Object.fromEntries(list.map((r) => [r.doc.respondent?.name, r]));
    expect(byName.田中?.status).toBe('submitted');
    expect(byName.佐藤?.status).toBe('partial');
    const stored = (await h.repo.listResponses('ops' as never)).find((r) => r.sheet.respondent === '田中');
    expect(stored).toMatchObject({
      startedAt: '2026-11-01T01:00:00.000Z',
      updatedAt: '2026-11-01T02:00:00.000Z',
      submittedAt: '2026-11-01T02:00:00.000Z',
    });

    const agg = await json(await h.admin('/api/admin/surveys/ops/aggregate'));
    expect(agg.respondents).toEqual({ total: 2, submitted: 1, partial: 1 });
    const tool = (agg.questions as { id: string; options: { id: string; count: number }[] }[]).find(
      (q) => q.id === 'tool',
    );
    expect(Object.fromEntries((tool?.options ?? []).map((o) => [o.id, o.count]))).toMatchObject({ excel: 1, paper: 1 });
    const csv = await (await h.admin('/api/admin/surveys/ops/table.csv')).text();
    expect(csv).toContain('引き継ぎが大変です');
    const row = await json(await h.admin('/api/admin/surveys/ops'));
    expect(row.respondents).toEqual({ total: 2, submitted: 1, partial: 1 });
  });

  it('取り込んだ回答は、rid（imp_…）で 1 件ずつ削除できる', async () => {
    const h = await setup();
    await post(h, [{ name: 'a.md', text: answersFile(some()) }]);
    const [only] = await responses(h);
    expect((await h.admin(`/api/admin/surveys/ops/responses/${only?.rid}`, { method: 'DELETE' })).status).toBe(200);
    expect(await responses(h)).toEqual([]);
  });

  it('状態（参照のみ・閲覧禁止）・期限が過ぎていても、取り込める（管理者の操作）', async () => {
    const h = await setup();
    await h.admin('/api/admin/surveys/ops/hide', { json: {} });
    expect(
      ((await (await post(h, [{ name: 'a.md', text: answersFile(some()) }])).json()) as { imported: number }).imported,
    ).toBe(1);
    await h.admin('/api/admin/surveys/ops/close', { json: {} });
    expect(
      (
        (await (await post(h, [{ name: 'b.md', text: answersFile(some(), { respondent: '別' }) }])).json()) as {
          imported: number;
        }
      ).imported,
    ).toBe(1);
  });

  it('時刻・回答者名が、ファイルにないとき：取り込みの時刻・空の名前。形が読めない時刻も、取り込みの時刻', async () => {
    const h = await setup();
    const doc = JSON.parse(answersFile(some(), { json: true })) as Record<string, unknown>;
    delete doc.respondent;
    doc.startedAt = 'いつか';
    delete doc.updatedAt;
    doc.status = 'complete';
    await post(h, [{ name: 'a.json', text: JSON.stringify(doc) }]);
    const [stored] = await h.repo.listResponses('ops' as never);
    expect(stored).toMatchObject({ startedAt: h.now(), updatedAt: h.now(), submittedAt: '2026-11-01T03:00:00.000Z' });
    expect(stored?.sheet.respondent).toBe('');
  });
});

describe('取り込み：重複・別のアンケート・内容の変更・すべて ignored・不正', () => {
  it('同じファイルの再取り込みは、書かずに duplicates（増えない）。改行・BOM の違いも、同じファイル。同じ要求の中の重複も', async () => {
    const h = await setup();
    const text = answersFile(some());
    expect(((await (await post(h, [{ name: 'a.md', text }])).json()) as { imported: number }).imported).toBe(1);
    const again = (await (
      await post(h, [
        { name: 'copy.md', text },
        { name: 'crlf.md', text: `\ufeff${text.replace(/\n/g, '\r\n')}\n` },
      ])
    ).json()) as Record<string, unknown>;
    expect(again).toMatchObject({ imported: 0, duplicates: 2, skipped: [] });
    expect((again.files as { status: string }[]).map((f) => f.status)).toEqual(['duplicate', 'duplicate']);
    expect(await responses(h)).toHaveLength(1);
    // 別のアンケートでは、同じファイルでも、別の回答（pid は、アンケートごとに保存）
    const inner = (await (
      await post(h, [
        { name: 'x.md', text: answersFile(some(), { respondent: '別人' }) },
        { name: 'x2.md', text: answersFile(some(), { respondent: '別人' }) },
      ])
    ).json()) as { imported: number; duplicates: number };
    expect(inner).toMatchObject({ imported: 1, duplicates: 1 });
  });

  it('内容が 1 つでも違えば、別の回答（名前だけ違う・値だけ違う）', async () => {
    const h = await setup();
    await post(h, [{ name: 'a.md', text: answersFile(some()) }]);
    const res = (await (
      await post(h, [
        { name: 'b.md', text: answersFile(some(), { respondent: '別' }) },
        { name: 'c.md', text: answersFile(some({ load: { value: 2 } })) },
      ])
    ).json()) as { imported: number };
    expect(res.imported).toBe(2);
    expect(await responses(h)).toHaveLength(3);
  });

  it('別のアンケートのファイルは、skipped（理由つき）。書かない', async () => {
    const h = await setup();
    const res = (await (
      await post(h, [{ name: 'other.md', text: answersFile(some(), { id: 'other' }) }])
    ).json()) as Record<string, unknown>;
    expect(res).toMatchObject({
      imported: 0,
      skipped: [{ name: 'other.md', reason: '別のアンケートの回答ファイルです' }],
      files: [{ name: 'other.md', status: 'skipped' }],
    });
    expect(await responses(h)).toEqual([]);
  });

  it('内容が変わっている（hash 違い）：取り込めるぶんだけ入れて、warnings。ignored の質問も、warnings に出す', async () => {
    const h = await setup();
    const doc = JSON.parse(answersFile(some(), { json: true, hash: 'old-hash' })) as {
      answers: Record<string, unknown>[];
    };
    doc.answers.push({ id: 'ghost', type: 'text', question: '消えた質問', status: 'answered', value: 'x', text: 'x' });
    const res = (await (await post(h, [{ name: 'old.json', text: JSON.stringify(doc) }])).json()) as {
      imported: number;
      warnings: { name: string; message: string }[];
    };
    expect(res.imported).toBe(1);
    expect(res.warnings.map((w) => w.name)).toEqual(['old.json', 'old.json']);
    expect(res.warnings[0]?.message).toContain('内容が');
    expect(res.warnings[1]?.message).toContain('ghost');
    const [stored] = await h.repo.listResponses('ops' as never);
    expect(Object.keys(stored?.sheet.answers ?? {})).not.toContain('ghost');
  });

  it('すべて ignored のファイル・回答のないファイルは skipped（取り込まない）', async () => {
    const h = await setup();
    const allGhost = JSON.parse(answersFile({}, { json: true })) as { answers: unknown[] };
    allGhost.answers = [{ id: 'ghost', type: 'text', question: 'x', status: 'answered', value: 'x', text: 'x' }];
    const empty = answersFile({}, { json: true });
    const res = (await (
      await post(h, [
        { name: 'ghost.json', text: JSON.stringify(allGhost) },
        { name: 'empty.json', text: empty },
      ])
    ).json()) as { imported: number; skipped: { name: string; reason: string }[] };
    expect(res.imported).toBe(0);
    expect(res.skipped.map((s) => s.name)).toEqual(['ghost.json', 'empty.json']);
    expect(res.skipped[0]?.reason).toContain('定義に合う回答がありません');
    expect(res.skipped[1]?.reason).toContain('取り込める回答がありません');
    expect(await responses(h)).toEqual([]);
  });

  it('壊れたファイル・別の形式が混ざっても、ほかは入る（全体の失敗にしない）', async () => {
    const h = await setup();
    const res = (await (
      await post(h, [
        { name: 'broken.json', text: '{ not json' },
        { name: 'plain.md', text: '# ただのメモ' },
        { name: 'wrong.json', text: JSON.stringify({ format: 'something/1' }) },
        { name: 'good.md', text: answersFile(some()) },
        { name: 'empty.txt', text: '' },
      ])
    ).json()) as {
      ok: boolean;
      imported: number;
      skipped: { name: string; reason: string }[];
      files: { name: string; status: string }[];
    };
    expect(res).toMatchObject({ ok: true, imported: 1 });
    expect(res.skipped.map((s) => s.name)).toEqual(['broken.json', 'plain.md', 'wrong.json', 'empty.txt']);
    expect(res.skipped.every((s) => s.reason.length > 0)).toBe(true);
    expect(res.files.map((f) => f.status)).toEqual(['skipped', 'skipped', 'skipped', 'imported', 'skipped']);
    expect(await responses(h)).toHaveLength(1);
  });
});

describe('取り込み：dryRun・対象・上限・認証', () => {
  it('dryRun は、何も書かず、同じ報告を返す（そのあとの本番も、同じ件数）', async () => {
    const h = await setup();
    const files = [
      { name: 'a.md', text: answersFile(some()) },
      { name: 'bad.md', text: 'x' },
    ];
    const dry = (await (await post(h, files, true)).json()) as Record<string, unknown>;
    expect(dry).toMatchObject({ dryRun: true, imported: 1, duplicates: 0, skipped: [{ name: 'bad.md' }] });
    expect(await h.repo.listResponses('ops' as never)).toEqual([]);
    const real = (await (await post(h, files, false)).json()) as Record<string, unknown>;
    expect({ ...real, dryRun: true }).toEqual(dry);
    // 取り込んだあとの dryRun は、duplicate と報告する
    const again = (await (await post(h, files, true)).json()) as { imported: number; duplicates: number };
    expect(again).toMatchObject({ imported: 0, duplicates: 1 });
    expect(await h.repo.listResponses('ops' as never)).toHaveLength(1);
  });

  it('共同回答・招待のアンケートは 409（import-unsupported・理由は日本語）。何も書かない', async () => {
    const h = makeHarness({ random: seededRandom(3) });
    await publish(h, definition('team'), { share: 'collaborate', password: 'pw' });
    await publish(h, definition('inv'), { share: 'distribute', access: 'invite' });
    for (const [id, word] of [
      ['team', '共同回答'],
      ['inv', '招待'],
    ] as const) {
      const res = await post(h, [{ name: 'a.md', text: answersFile(some(), { id }) }], false, id);
      expect(res.status, id).toBe(409);
      const body = await json(res);
      expect(body).toMatchObject({ ok: false, kind: 'import-unsupported' });
      expect(String(body.message)).toContain(word);
      expect(await h.repo.listResponses(id as never)).toEqual([]);
    }
    // 招待のアンケートでは、dryRun でも 409
    expect((await post(h, [{ name: 'a.md', text: 'x' }], true, 'inv')).status).toBe(409);
  });

  it('ないアンケートは 404。本文の形の誤りは 400', async () => {
    const h = await setup();
    expect((await post(h, [{ name: 'a.md', text: 'x' }], false, 'none')).status).toBe(404);
    for (const bad of [
      {},
      { files: [] },
      { files: 'x' },
      { files: [{ name: 'a' }] },
      { files: [{ name: '', text: 'x' }] },
      { files: [{ name: 'a', text: 1 }] },
      { files: [{ name: 'a', text: 'x' }], dryRun: 'yes' },
      'x',
    ]) {
      const res = await h.admin('/api/admin/surveys/ops/import', { json: bad });
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect(await json(res)).toMatchObject({ ok: false, kind: 'invalid-input' });
    }
  });

  it('上限：201 ファイル・1 ファイル 1MB 超は 400（import-limit）。ちょうどの 200 ファイル・1MB 以内は通る', async () => {
    const h = await setup();
    const many = Array.from({ length: 201 }, (_, i) => ({ name: `f${i}.md`, text: 'x' }));
    const tooMany = await post(h, many);
    expect(tooMany.status).toBe(400);
    expect(await json(tooMany)).toMatchObject({ kind: 'import-limit' });
    const big = await post(h, [{ name: 'big.md', text: 'あ'.repeat(400_000) }]); // 1.2MB（バイト）
    expect(big.status).toBe(400);
    expect(await json(big)).toMatchObject({ kind: 'import-limit', message: expect.stringContaining('big.md') });
    expect(await h.repo.listResponses('ops' as never)).toEqual([]);
    const ok200 = await post(h, many.slice(0, 200));
    expect(ok200.status).toBe(200);
    expect(((await ok200.json()) as { skipped: unknown[] }).skipped).toHaveLength(200);
    expect((await post(h, [{ name: 'edge.md', text: 'x'.repeat(1024 * 1024) }])).status).toBe(200);
  });

  it('管理者だけ：認証なし・API キー・CSRF ヘッダーなしは通らない。何も書かない', async () => {
    const h = await setup();
    const body = { files: [{ name: 'a.md', text: answersFile(some()) }] };
    expect((await h.call('/api/admin/surveys/ops/import', { json: body })).status).toBe(401);
    const made = (await (await h.admin('/api/admin/keys', { json: { name: 'k' } })).json()) as { secret: string };
    expect(
      (await h.call('/api/admin/surveys/ops/import', { json: body, authorization: `Bearer ${made.secret}` })).status,
    ).toBe(401);
    expect((await h.admin('/api/admin/surveys/ops/import', { json: body, csrf: false })).status).toBe(403);
    expect(await h.repo.listResponses('ops' as never)).toEqual([]);
  });
});

describe('取り込み：秘密・MCP', () => {
  it('取り込みの報告・一覧に、パスワード・招待の token など、秘密が出ない。MCP の結果にも、取り込みのツールはない', async () => {
    const h = makeHarness({ random: seededRandom(3) });
    const pub = await publish(h, definition(), { share: 'distribute' });
    const res = await post(h, [{ name: 'a.md', text: answersFile(some()) }]);
    const text = await res.text();
    expect(text).not.toContain(String(pub.password));
    expect(text).not.toMatch(/pbkdf2/);
    const made = (await (await h.admin('/api/admin/keys', { json: { name: 'k' } })).json()) as { secret: string };
    const tools = (await (
      await h.call('/mcp', {
        json: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
        authorization: `Bearer ${made.secret}`,
      })
    ).json()) as { result: { tools: { name: string }[] } };
    expect(tools.result.tools.some((t) => /import/.test(t.name))).toBe(false);
  });
});

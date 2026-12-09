// 管理 API の経路（`/api/admin/*`）：薄く：検査 → ユースケース（shared/host）→ 応答。認証（Basic／Access）・CSRF は、app.ts のミドルウェア（登録順は、そのまま）。
// 組み立て（`createHostApp`）が、ミドルウェアのあとに、これを呼ぶ。
import type { Context, Hono } from 'hono';
import {
  type AdminAuthSetting,
  addInvites,
  adminAggregate,
  adminDefinition,
  adminResponses,
  adminTable,
  changePassword,
  closeSurvey,
  createKey,
  deleteKey,
  firstError as first,
  getAdminSurvey,
  type HostCore,
  type HostError,
  hideSurvey,
  importAnswerFiles,
  invariant,
  inviteUrl,
  listAdminSurveys,
  listInvitesAdmin,
  listKeys,
  notifyRoomChanged,
  parseImportBody,
  patchInvite,
  publishState,
  publishSurvey,
  reissueInvite,
  removeInvite,
  removeResponse,
  removeSurveyAndNotify,
  renderOfflineHtml,
  reopenSurvey,
  revokeInvite,
  type StoredSurvey,
  type SurveyId,
  usesMermaid,
} from '../shared';
import type { AppEnv } from './app-env';
import { LIMITS, readJson } from './body';
import type { HostDeps } from './deps';

export interface AdminRouteParts {
  readonly core: HostCore;
  readonly deps: HostDeps;
  readonly adminAuth: AdminAuthSetting;
  readonly failJson: (c: Context, e: HostError) => Response;
  readonly surveyIdOf: (c: Context) => SurveyId | undefined;
  /** 画面の雛形（`app.html`） */
  readonly pageTemplate: () => Promise<string>;
}

export function registerAdminRoutes(app: Hono<AppEnv>, parts: AdminRouteParts): void {
  const { core, deps, adminAuth, failJson, surveyIdOf, pageTemplate } = parts;
  const { rooms, assets, clock } = deps;
  /** `:id` を検査して、ユースケースを呼ぶ。失敗は、状態コードつきの JSON */
  const withId =
    (run: (c: Context, id: SurveyId) => Promise<Response>) =>
    async (c: Context): Promise<Response> => {
      const id = surveyIdOf(c);
      return id === undefined
        ? failJson(c, {
            kind: 'invalid-input',
            issues: [{ path: 'id', message: '英小文字・数字・ハイフンで、48 字以内' }],
          })
        : run(c, id);
    };
  const stateJson = (c: Context, survey: StoredSurvey): Response =>
    c.json({ ok: true, ...publishState(survey, clock.now()) });

  app.get('/api/admin/whoami', (c) =>
    c.json({ auth: adminAuth.mode === 'access' ? 'access' : 'basic', user: c.get('adminUser') }),
  );

  /* ---------- 管理者：API キー（`/mcp` に入る鍵。管理者の認証だけ。キーでは、`/api/admin/*` に入れない） ---------- */
  app.get('/api/admin/keys', async (c) => c.json({ keys: await listKeys(core) }));
  app.post('/api/admin/keys', async (c) => {
    const created = await createKey(core, await readJson(c, LIMITS.unlock));
    return created.ok ? c.json(created.value, 201) : failJson(c, first(created.errors));
  });
  app.delete('/api/admin/keys/:id', async (c) => {
    const removed = await deleteKey(core, c.req.param('id') ?? '');
    return removed.ok ? c.json({ ok: true }) : failJson(c, first(removed.errors));
  });

  app.get('/api/admin/surveys', async (c) => c.json(await listAdminSurveys(core)));

  app.get(
    '/api/admin/surveys/:id',
    withId(async (c, id) => {
      const r = await getAdminSurvey(core, id);
      return r.ok ? c.json(r.value) : failJson(c, first(r.errors));
    }),
  );

  /* ---------- 管理者：招待者（URL は、追加・再発行の応答にだけ出る。一覧には、token・URL を含まない） ---------- */
  app.get(
    '/api/admin/surveys/:id/invites',
    withId(async (c, id) => {
      const r = await listInvitesAdmin(core, id);
      return r.ok ? c.json({ invites: r.value.invites }) : failJson(c, first(r.errors));
    }),
  );
  app.post(
    '/api/admin/surveys/:id/invites',
    withId(async (c, id) => {
      const r = await addInvites(core, id, await readJson(c, LIMITS.invites));
      if (!r.ok) return failJson(c, first(r.errors));
      const origin = new URL(c.req.url).origin;
      return c.json(
        {
          invites: r.value.map(({ invite, token }) => ({
            id: invite.id,
            name: invite.name,
            url: inviteUrl(origin, id, token),
            expiresAt: invite.expiresAt,
          })),
        },
        201,
      );
    }),
  );
  app.post(
    '/api/admin/surveys/:id/invites/:inviteId/reissue',
    withId(async (c, id) => {
      const r = await reissueInvite(core, id, c.req.param('inviteId') ?? '');
      if (!r.ok) return failJson(c, first(r.errors));
      const { invite, token } = r.value;
      return c.json({ id: invite.id, name: invite.name, url: inviteUrl(new URL(c.req.url).origin, id, token) });
    }),
  );
  app.post(
    '/api/admin/surveys/:id/invites/:inviteId/revoke',
    withId(async (c, id) => {
      const r = await revokeInvite(core, id, c.req.param('inviteId') ?? '');
      return r.ok ? c.json({ ok: true }) : failJson(c, first(r.errors));
    }),
  );
  app.patch(
    '/api/admin/surveys/:id/invites/:inviteId',
    withId(async (c, id) => {
      const r = await patchInvite(core, id, c.req.param('inviteId') ?? '', await readJson(c, LIMITS.unlock));
      return r.ok ? c.json({ ok: true }) : failJson(c, first(r.errors));
    }),
  );
  app.delete(
    '/api/admin/surveys/:id/invites/:inviteId',
    withId(async (c, id) => {
      const r = await removeInvite(core, id, c.req.param('inviteId') ?? '');
      return r.ok ? c.json({ ok: true }) : failJson(c, first(r.errors));
    }),
  );

  app.put(
    '/api/admin/surveys/:id',
    withId(async (c, id) => {
      const published = await publishSurvey(core, id, await readJson(c, LIMITS.admin), {
        force: c.req.query('force') === '1',
      });
      if (!published.ok) return failJson(c, first(published.errors));
      const { survey, created, password } = published.value;
      await notifyRoomChanged(rooms, survey);
      return c.json({
        ok: true,
        url: `${new URL(c.req.url).origin}/s/${id}`,
        hash: survey.hash,
        created,
        ...publishState(survey, clock.now()),
        ...(password !== undefined ? { password } : {}),
      });
    }),
  );

  app.post(
    '/api/admin/surveys/:id/password',
    withId(async (c, id) => {
      const changed = await changePassword(core, id, await readJson(c, LIMITS.unlock, false));
      if (!changed.ok) return failJson(c, first(changed.errors));
      const { password } = changed.value;
      return c.json({ ok: true, ...(password !== undefined ? { password } : {}) });
    }),
  );

  app.post(
    '/api/admin/surveys/:id/close',
    withId(async (c, id) => {
      const r = await closeSurvey(core, id, await readJson(c, LIMITS.unlock, false));
      if (!r.ok) return failJson(c, first(r.errors));
      await notifyRoomChanged(rooms, r.value);
      return stateJson(c, r.value);
    }),
  );
  app.post(
    '/api/admin/surveys/:id/hide',
    withId(async (c, id) => {
      const r = await hideSurvey(core, id);
      if (!r.ok) return failJson(c, first(r.errors));
      await notifyRoomChanged(rooms, r.value);
      return stateJson(c, r.value);
    }),
  );
  app.post(
    '/api/admin/surveys/:id/open',
    withId(async (c, id) => {
      const r = await reopenSurvey(core, id, await readJson(c, LIMITS.unlock, false));
      if (!r.ok) return failJson(c, first(r.errors));
      await notifyRoomChanged(rooms, r.value);
      return stateJson(c, r.value);
    }),
  );

  app.delete(
    '/api/admin/surveys/:id',
    withId(async (c, id) => {
      const r = await removeSurveyAndNotify(core, rooms, id, c.req.query('confirm'));
      if (!r.ok) return failJson(c, first(r.errors));
      return c.json({ ok: true });
    }),
  );

  app.get(
    '/api/admin/surveys/:id/responses',
    withId(async (c, id) => {
      const r = await adminResponses(core, rooms, id);
      return r.ok ? c.json(r.value) : failJson(c, first(r.errors));
    }),
  );
  app.get(
    '/api/admin/surveys/:id/aggregate',
    withId(async (c, id) => {
      const r = await adminAggregate(core, id);
      return r.ok ? c.json(r.value) : failJson(c, first(r.errors));
    }),
  );
  app.get(
    '/api/admin/surveys/:id/table.csv',
    withId(async (c, id) => {
      const r = await adminTable(core, id);
      if (!r.ok) return failJson(c, first(r.errors));
      return new Response(r.value, {
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="${id}-table.csv"`,
        },
      });
    }),
  );
  // 書き出し：どちらも、ダウンロードとして返す（`hidden` でも、管理者には出せる）
  const attachment = (body: string, contentType: string, filename: string): Response =>
    new Response(body, {
      headers: {
        'content-type': contentType,
        'content-disposition': `attachment; filename="${filename}"`,
        'cache-control': 'no-store',
      },
    });
  app.get(
    '/api/admin/surveys/:id/definition',
    withId(async (c, id) => {
      const r = await adminDefinition(core, id);
      if (!r.ok) return failJson(c, first(r.errors));
      return attachment(
        `${JSON.stringify(r.value.definition, null, 2)}\n`,
        'application/json; charset=utf-8',
        `${id}.survey.json`,
      );
    }),
  );
  // `oshiete build` と同じ単体 HTML（顧客向けに、intent などを除く。サーバーにつながない。mermaid は、使う定義にだけ）
  app.get(
    '/api/admin/surveys/:id/html',
    withId(async (c, id) => {
      const r = await adminDefinition(core, id);
      if (!r.ok) return failJson(c, first(r.errors));
      const { definition, hash } = r.value;
      let mermaidSource: string | undefined;
      if (usesMermaid(definition)) {
        const mermaid = await assets.get('mermaid.min.js');
        invariant(mermaid?.ok, 'mermaid.min.js の静的アセットがありません');
        mermaidSource = await mermaid.text();
      }
      const html = renderOfflineHtml({
        template: await pageTemplate(),
        survey: definition,
        hash,
        built: clock.now(),
        ...(mermaidSource === undefined ? {} : { mermaidSource }),
      });
      return attachment(html, 'text/html; charset=utf-8', `${id}.html`);
    }),
  );
  // 回答ファイルの取り込み（匿名の回答として足す。配布＋パスワードだけ）。1 つ不正でも、ほかは取り込む
  app.post(
    '/api/admin/surveys/:id/import',
    withId(async (c, id) => {
      const body = parseImportBody(await readJson(c, LIMITS.import));
      if (!body.ok) return failJson(c, first(body.errors));
      const stored = await deps.repo.getSurvey(id);
      if (stored === undefined) return failJson(c, { kind: 'not-found' });
      const report = await importAnswerFiles(core, stored, body.value.files, { dryRun: body.value.dryRun });
      return report.ok ? c.json({ ok: true, ...report.value }) : failJson(c, first(report.errors));
    }),
  );
  app.delete(
    '/api/admin/surveys/:id/responses/:rid',
    withId(async (c, id) => {
      const r = await removeResponse(core, id, c.req.param('rid') ?? '');
      return r.ok ? c.json({ ok: true }) : failJson(c, first(r.errors));
    }),
  );
}

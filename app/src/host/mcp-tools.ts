// MCP のツール（`oshiete_` 接頭）。1 つのツール＝名前・説明（AI が読む）・手書きの JSON Schema・引数の検査（zod/mini）・実行。
// 実行は、既存のユースケース（shared/host）を呼ぶだけ：規則を、複製しない。種類ごとの登録簿（`TOOLS`）。
// 招待の URL・token は、ツールの結果に出さない（再発行は、ツールにしない）。秘密（API キー）も、出さない。
import * as z from 'zod/mini';
import {
  addInvites,
  adminAggregate,
  adminDefinition,
  adminResponsePage,
  changePassword,
  closeSurvey,
  describeHostError,
  estimateMinutes,
  formatIssue,
  getAdminSurvey,
  type HostCore,
  type HostError,
  hideSurvey,
  inspectSurvey,
  isAnswerable,
  type KeyScope,
  listAdminSurveys,
  listInvitesAdmin,
  parseInviteId,
  parseSurveyId,
  patchInvite,
  publishState,
  publishSurvey,
  type RoomPort,
  removeInvite,
  removeSurvey,
  reopenSurvey,
  replaceDefinition,
  revokeInvite,
  type SurveyId,
  setDeadline,
} from '../shared';
import type { Guides } from './embedded';

/** 1 回の結果の、最大の大きさ（バイト） */
export const RESULT_MAX_BYTES = 200 * 1024;

export interface ToolContext {
  readonly core: HostCore;
  readonly rooms: RoomPort;
  /** `https://…`（公開の URL を作る） */
  readonly origin: string;
  readonly scope: KeyScope;
  readonly guides: Guides | undefined;
}

/** ツールの結果：成功は値（JSON になる）、業務の失敗は `kind` と日本語の文 */
export type ToolOutcome =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly kind: string; readonly message: string };

export interface Tool {
  readonly name: string;
  readonly description: string;
  /** 書き込み（`full` のキーだけ） */
  readonly write: boolean;
  /** 元に戻せない */
  readonly destructive: boolean;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  call(ctx: ToolContext, raw: unknown): Promise<ToolOutcome>;
}

const done = (value: unknown): ToolOutcome => ({ ok: true, value });
const refuse = (kind: string, message: string): ToolOutcome => ({ ok: false, kind, message });
const fromError = (e: HostError): ToolOutcome => refuse(e.kind, describeHostError(e).join('\n'));
const first = (errors: readonly HostError[]): HostError => {
  const [e] = errors;
  if (e === undefined) throw new Error('失敗には、理由が 1 つ以上あります');
  return e;
};
type Res<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly errors: readonly HostError[] };
const via = <T>(r: Res<T>, ok: (v: T) => unknown): ToolOutcome =>
  r.ok ? done(ok(r.value)) : fromError(first(r.errors));

/* ---------- JSON Schema（手書き）の部品 ---------- */
const str = (description: string, extra: Record<string, unknown> = {}) => ({ type: 'string', description, ...extra });
const obj = (properties: Record<string, unknown>, required: readonly string[] = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const ID = str('アンケートの ID（例: customer-interview）');
const INVITE = str('招待者の名前、または inv_… の ID');
const PASSWORD_MODE = {
  type: 'object',
  description: 'パスワード。mode: auto＝ランダムに作る（結果に 1 回だけ出る）・custom＝value を使う・none＝なし',
  properties: { mode: { type: 'string', enum: ['auto', 'custom', 'none'] }, value: { type: 'string' } },
  required: ['mode'],
  additionalProperties: false,
};

/* ---------- 引数（zod/mini） ---------- */
const idOnly = z.strictObject({ id: z.string() });
const passwordArg = z.strictObject({
  mode: z.enum(['auto', 'custom', 'none']),
  value: z.optional(z.string()),
});

/** ツールを作る。引数は、境界で検査する（zod/mini）。検査に落ちたら、実行しない */
function tool<S extends z.ZodMiniType>(def: {
  name: string;
  description: string;
  write?: boolean;
  destructive?: boolean;
  inputSchema: Record<string, unknown>;
  args: S;
  run: (ctx: ToolContext, args: z.output<S>) => Promise<ToolOutcome>;
}): Tool {
  return {
    name: def.name,
    description: def.description,
    write: def.write ?? false,
    destructive: def.destructive ?? false,
    inputSchema: def.inputSchema,
    async call(ctx, raw) {
      const parsed = z.safeParse(def.args, raw ?? {});
      if (!parsed.success) {
        const where = parsed.error.issues.map((i) => i.path.map(String).join('.') || '（引数）').join('、');
        return refuse('invalid-arguments', `引数が正しくありません: ${where}。inputSchema のとおりに指定してください`);
      }
      return def.run(ctx, parsed.data);
    },
  };
}

const surveyIdOf = (raw: string): SurveyId | undefined => {
  const id = parseSurveyId(raw);
  return id.ok ? id.value : undefined;
};
const badId = (): ToolOutcome => refuse('invalid-id', 'ID は、英小文字・数字・ハイフンで、48 字以内にしてください');

/** `id` を検査して、実行する */
const withId =
  (run: (ctx: ToolContext, id: SurveyId) => Promise<ToolOutcome>) =>
  async (ctx: ToolContext, args: { id: string }): Promise<ToolOutcome> => {
    const id = surveyIdOf(args.id);
    return id === undefined ? badId() : run(ctx, id);
  };

/** 共同回答の部屋に、変更を知らせる（これまでの管理 API と同じ） */
const notifyRoom = async (ctx: ToolContext, id: SurveyId): Promise<void> => {
  if ((await ctx.core.repo.getSurvey(id))?.share === 'collaborate') await ctx.rooms.surveyChanged(id);
};

/** パスワードの指定（`password` の本文）：auto＝省略（ランダム）・custom＝値・none＝なし */
function passwordBody(
  p: z.output<typeof passwordArg> | undefined,
): { ok: true; body: Record<string, unknown> } | { ok: false } {
  if (p === undefined || p.mode === 'auto') return { ok: true, body: {} };
  if (p.mode === 'none') return { ok: true, body: { noPassword: true } };
  return p.value === undefined || p.value === '' ? { ok: false } : { ok: true, body: { password: p.value } };
}
const PASSWORD_VALUE_REQUIRED = '（password.mode が custom のときは、value が必要です）';

/** 招待者を、名前か `inv_…` で引く */
async function findInvite(ctx: ToolContext, id: SurveyId, ref: string) {
  const invites = await ctx.core.repo.listInvites(id);
  const byId = parseInviteId(ref);
  return byId.ok ? invites.find((i) => i.id === byId.value) : invites.find((i) => i.name === ref.trim());
}

/** 招待者の操作：アンケートの検査（招待のアンケートか）→ 招待者を引く → 実行 */
const withInvite =
  <A extends { id: string; invite: string }>(
    run: (ctx: ToolContext, id: SurveyId, invite: { id: string; name: string }, args: A) => Promise<ToolOutcome>,
  ) =>
  async (ctx: ToolContext, args: A): Promise<ToolOutcome> => {
    const id = surveyIdOf(args.id);
    if (id === undefined) return badId();
    const listed = await listInvitesAdmin(ctx.core, id); // 招待のアンケートか（なければ not-found・not-invite-survey）
    if (!listed.ok) return fromError(first(listed.errors));
    const found = await findInvite(ctx, id, args.invite);
    return found === undefined ? fromError({ kind: 'invite-not-found' }) : run(ctx, id, found, args);
  };

const byteLength = (text: string): number => new TextEncoder().encode(text).length;
/** 結果の枠（`content` の外側・説明の文）の余白 */
const MARGIN_BYTES = 2048;

/** 回答の 1 ページを、結果の上限（200KB）に収める：入りきらないぶんは落として、続きの取り方（nextCursor）を書く */
function fitPage(items: readonly { readonly rid: string }[], total: number, nextCursor: string | undefined): unknown {
  const kept = [...items];
  const build = (truncated: boolean, cursor: string | undefined) => ({
    total,
    responses: kept,
    ...(cursor === undefined ? {} : { nextCursor: cursor }),
    ...(truncated
      ? {
          truncated: true,
          note: '結果が大きいので、途中までです。続きは、nextCursor を cursor に渡して、もう一度呼んでください',
        }
      : {}),
  });
  let cut = false;
  while (
    kept.length > 1 &&
    byteLength(JSON.stringify(build(cut, nextCursor ?? 'x'))) > RESULT_MAX_BYTES - MARGIN_BYTES
  ) {
    kept.pop();
    cut = true;
  }
  return build(cut, cut ? kept.at(-1)?.rid : nextCursor);
}

/* ---------- ツール ---------- */

const READ_ONLY_TOOLS: readonly Tool[] = [
  tool({
    name: 'oshiete_list_surveys',
    description:
      'ホストにあるアンケートの一覧を返す（id・title・share・access・status・deadline・回答者数・提出数）。読み取りのみ。',
    inputSchema: obj({}),
    args: z.strictObject({}),
    async run(ctx) {
      const rows = await listAdminSurveys(ctx.core);
      return done({
        surveys: rows.map((s) => ({
          id: s.id,
          title: s.title,
          share: s.share,
          access: s.access,
          status: s.status,
          effectiveStatus: s.effectiveStatus,
          deadline: s.deadline,
          respondents: s.respondents,
        })),
      });
    },
  }),
  tool({
    name: 'oshiete_get_survey',
    description:
      'アンケート 1 件の詳細（状態・期限・パスワードの有無〔値は返さない〕・招待のアンケートは invites の集計）を返す。読み取りのみ。',
    inputSchema: obj({ id: ID }, ['id']),
    args: idOnly,
    run: withId(async (ctx, id) => via(await getAdminSurvey(ctx.core, id), (row) => row)),
  }),
  tool({
    name: 'oshiete_get_definition',
    description:
      '管理者用の定義（JSON）を返す。intent・purpose など、顧客に見せない項目を含む：顧客向けの出力ではない（顧客に渡すときは、取り除く）。読み取りのみ。',
    inputSchema: obj({ id: ID }, ['id']),
    args: idOnly,
    run: withId(async (ctx, id) =>
      via(await adminDefinition(ctx.core, id), (d) => ({ id, hash: d.hash, definition: d.definition })),
    ),
  }),
  tool({
    name: 'oshiete_get_aggregate',
    description:
      '集計（質問ごとの人数・割合・平均・自由記述の一覧など。管理画面の集計と同じ）を返す。招待（記名）のアンケートでは、自由記述などに名前が入る：個人情報として扱う。読み取りのみ。',
    inputSchema: obj({ id: ID }, ['id']),
    args: idOnly,
    run: withId(async (ctx, id) => via(await adminAggregate(ctx.core, id), (a) => a)),
  }),
  tool({
    name: 'oshiete_get_responses',
    description:
      '回答の一覧（1 人 1 件。rid・status・submittedAt・answers）をページ分けで返す。招待（記名）のアンケートは name つき：名前つきの個人情報。扱いに注意する。結果が大きいときは、切り詰めて nextCursor を返す（次の呼び出しの cursor に渡す）。読み取りのみ。',
    inputSchema: obj(
      {
        id: ID,
        limit: { type: 'integer', minimum: 1, maximum: 200, description: '1 ページの件数（既定 50）' },
        cursor: str('前のページの nextCursor'),
      },
      ['id'],
    ),
    args: z.strictObject({
      id: z.string(),
      limit: z.optional(z.int().check(z.gte(1), z.lte(200))),
      cursor: z.optional(z.string()),
    }),
    run: async (ctx, args) => {
      const id = surveyIdOf(args.id);
      if (id === undefined) return badId();
      const page = await adminResponsePage(ctx.core, ctx.rooms, id, { limit: args.limit ?? 50, after: args.cursor });
      if (!page.ok) return fromError(first(page.errors));
      const items = page.value.responses.map((r) => ({
        rid: r.rid,
        ...(r.name === undefined ? {} : { name: r.name }),
        ...(r.contributors === undefined ? {} : { contributors: r.contributors }),
        status: r.status,
        submittedAt: r.submittedAt,
        updatedAt: r.updatedAt,
        answers: r.doc.answers,
      }));
      return done(fitPage(items, page.value.total, page.value.nextCursor));
    },
  }),
  tool({
    name: 'oshiete_list_invites',
    description:
      '招待のアンケートの、招待者の一覧（名前・状態・開封・提出・期限）。URL・token は返さない。読み取りのみ。',
    inputSchema: obj({ id: ID }, ['id']),
    args: idOnly,
    run: withId(async (ctx, id) =>
      via(await listInvitesAdmin(ctx.core, id), (r) => ({ invites: r.invites, tally: r.tally })),
    ),
  }),
  tool({
    name: 'oshiete_validate_survey',
    description:
      '定義（JSON）を検査する（oshiete check と同じ）。何も保存しない。ok・errors・warnings・questions（答える質問の数）・estimateMinutes を返す。読み取りのみ。',
    inputSchema: obj({ definition: { type: 'object', description: '定義（oshiete.survey/1 の JSON）' } }, [
      'definition',
    ]),
    args: z.strictObject({ definition: z.unknown() }),
    async run(_ctx, args) {
      const { result, warnings } = inspectSurvey(args.definition);
      if (!result.ok) {
        return done({
          ok: false,
          errors: result.errors.map(formatIssue),
          warnings: warnings.map(formatIssue),
          questions: 0,
          estimateMinutes: null,
        });
      }
      return done({
        ok: true,
        id: result.value.id,
        errors: [],
        warnings: warnings.map(formatIssue),
        questions: result.value.questions.filter(isAnswerable).length,
        estimateMinutes: estimateMinutes(result.value),
      });
    },
  }),
  tool({
    name: 'oshiete_get_authoring_guide',
    description:
      '定義の書き方（スキーマ・質問の種類）と、質問の作り方（設計の指針）を返す。同じ内容は、リソース oshiete://guide/schema・oshiete://guide/design でも読める。読み取りのみ。',
    inputSchema: obj({}),
    args: z.strictObject({}),
    async run(ctx) {
      return ctx.guides === undefined
        ? refuse('guide-unavailable', '書き方の文書が、このホストに入っていません')
        : done({ schema: ctx.guides.schema, design: ctx.guides.design });
    },
  }),
];

const WRITE_TOOLS: readonly Tool[] = [
  tool({
    name: 'oshiete_publish_survey',
    description:
      '新しいアンケートを公開する（oshiete host publish と同じ規則：検査・ID の衝突は already-exists）。書き込み（full のキーだけ）。password.mode が auto なら、作ったパスワードは、この結果に 1 回だけ出る（保存しない：利用者に渡す）。access が invite のときは、パスワードを使わず、公開したあと、招待者を追加する。画像は、埋め込み済み（data URI）か http(s) の URL にする。',
    write: true,
    inputSchema: obj(
      {
        definition: { type: 'object', description: '定義（oshiete.survey/1 の JSON。ID は、定義の id）' },
        share: { type: 'string', enum: ['distribute', 'collaborate'], description: '既定 distribute' },
        access: {
          type: 'string',
          enum: ['password', 'invite'],
          description: '既定 password。invite は distribute とだけ',
        },
        password: PASSWORD_MODE,
        deadline: str('回答の締め切り（ISO 8601）'),
      },
      ['definition'],
    ),
    args: z.strictObject({
      definition: z.record(z.string(), z.unknown()),
      share: z.optional(z.enum(['distribute', 'collaborate'])),
      access: z.optional(z.enum(['password', 'invite'])),
      password: z.optional(passwordArg),
      deadline: z.optional(z.string()),
    }),
    async run(ctx, args) {
      const id = typeof args.definition.id === 'string' ? surveyIdOf(args.definition.id) : undefined;
      if (id === undefined)
        return refuse('invalid-id', '定義の id が、英小文字・数字・ハイフンで、48 字以内ではありません');
      if ((await ctx.core.repo.getSurvey(id)) !== undefined) return fromError({ kind: 'already-exists', id });
      const password = passwordBody(args.password);
      if (!password.ok) return refuse('invalid-arguments', `パスワードの値がありません${PASSWORD_VALUE_REQUIRED}`);
      const published = await publishSurvey(
        ctx.core,
        id,
        {
          survey: args.definition,
          share: args.share ?? 'distribute',
          ...(args.access === undefined ? {} : { access: args.access }),
          ...(args.deadline === undefined ? {} : { deadline: args.deadline }),
          ...password.body,
        },
        { force: false },
      );
      if (!published.ok) return fromError(first(published.errors));
      const { survey, password: generated } = published.value;
      if (survey.share === 'collaborate') await ctx.rooms.surveyChanged(id);
      return done({
        ok: true,
        id,
        url: `${ctx.origin}/s/${id}`,
        hash: survey.hash,
        share: survey.share,
        ...publishState(survey, ctx.core.clock.now()),
        ...(generated === undefined
          ? {}
          : { password: generated, passwordNote: 'このパスワードは、この結果にしか出ません' }),
      });
    },
  }),
  tool({
    name: 'oshiete_update_survey',
    description:
      '定義を差し替える。回答が 1 件もないときだけできる（回答があれば has-responses：新しい ID で公開し直すか、回答を pull で取ってから削除する）。id・share・access・期限・パスワードは変わらない。definition.id は、id と同じにする。招待のアンケートは、招待者がいても、回答がなければ差し替えられる。書き込み（full のキーだけ）。',
    write: true,
    inputSchema: obj({ id: ID, definition: { type: 'object', description: '新しい定義（id は同じ）' } }, [
      'id',
      'definition',
    ]),
    args: z.strictObject({ id: z.string(), definition: z.unknown() }),
    run: async (ctx, args) => {
      const id = surveyIdOf(args.id);
      if (id === undefined) return badId();
      const replaced = await replaceDefinition(ctx.core, id, args.definition);
      if (!replaced.ok) return fromError(first(replaced.errors));
      await notifyRoom(ctx, id);
      return done({ ok: true, hash: replaced.value.hash });
    },
  }),
  tool({
    name: 'oshiete_set_status',
    description:
      '公開の状態を変える。open＝公開中・closed＝参照のみ（回答者は入れて自分の回答を見られるが、書けない。message は回答者に出る一言）・hidden＝閲覧禁止（回答者は入れない。回答は残る）。書き込み（full のキーだけ）。',
    write: true,
    inputSchema: obj(
      {
        id: ID,
        status: { type: 'string', enum: ['open', 'closed', 'hidden'] },
        message: str('closed のときの、回答者への一言'),
      },
      ['id', 'status'],
    ),
    args: z.strictObject({
      id: z.string(),
      status: z.enum(['open', 'closed', 'hidden']),
      message: z.optional(z.string()),
    }),
    run: async (ctx, args) => {
      const id = surveyIdOf(args.id);
      if (id === undefined) return badId();
      const changed =
        args.status === 'open'
          ? await reopenSurvey(ctx.core, id, {})
          : args.status === 'closed'
            ? await closeSurvey(ctx.core, id, args.message === undefined ? {} : { message: args.message })
            : await hideSurvey(ctx.core, id);
      if (!changed.ok) return fromError(first(changed.errors));
      await notifyRoom(ctx, id);
      return done({ ok: true, ...publishState(changed.value, ctx.core.clock.now()) });
    },
  }),
  tool({
    name: 'oshiete_set_deadline',
    description:
      '回答の締め切りを変える（ISO 8601。null で期限なし）。過ぎたアンケートは、参照のみになる。公開の状態は変えない。書き込み（full のキーだけ）。',
    write: true,
    inputSchema: obj({ id: ID, deadline: { type: ['string', 'null'], description: 'ISO 8601。null で期限なし' } }, [
      'id',
      'deadline',
    ]),
    args: z.strictObject({ id: z.string(), deadline: z.nullable(z.string()) }),
    run: async (ctx, args) => {
      const id = surveyIdOf(args.id);
      if (id === undefined) return badId();
      const changed = await setDeadline(ctx.core, id, args.deadline);
      if (!changed.ok) return fromError(first(changed.errors));
      await notifyRoom(ctx, id);
      return done({ ok: true, ...publishState(changed.value, ctx.core.clock.now()) });
    },
  }),
  tool({
    name: 'oshiete_set_password',
    description:
      'パスワードを変える（password のアンケートだけ。招待のアンケートは not-password-survey）。入っていた回答者は、入り直しになる（回答は残る）。mode が auto なら、作ったパスワードは、この結果に 1 回だけ出る。書き込み（full のキーだけ）。',
    write: true,
    inputSchema: obj(
      { id: ID, mode: { type: 'string', enum: ['auto', 'custom', 'none'] }, value: str('custom のときのパスワード') },
      ['id', 'mode'],
    ),
    args: z.strictObject({ id: z.string(), mode: z.enum(['auto', 'custom', 'none']), value: z.optional(z.string()) }),
    run: async (ctx, args) => {
      const id = surveyIdOf(args.id);
      if (id === undefined) return badId();
      const body = passwordBody({ mode: args.mode, value: args.value });
      if (!body.ok) return refuse('invalid-arguments', `パスワードの値がありません${PASSWORD_VALUE_REQUIRED}`);
      const changed = await changePassword(ctx.core, id, body.body);
      if (!changed.ok) return fromError(first(changed.errors));
      const { password } = changed.value;
      return done({
        ok: true,
        ...(password === undefined ? {} : { password, passwordNote: 'このパスワードは、この結果にしか出ません' }),
      });
    },
  }),
  tool({
    name: 'oshiete_delete_survey',
    description:
      'アンケートを削除する。回答も消える。元に戻せない。利用者の明示の依頼があるときだけ使う。confirmId は id と同じ値、回答があるときは confirmResponses に回答者数（oshiete_get_survey の respondents.total）を渡す。どちらかが違えば、何も消さない。書き込み（full のキーだけ）。',
    write: true,
    destructive: true,
    inputSchema: obj(
      {
        id: ID,
        confirmId: str('id と同じ値（確認）'),
        confirmResponses: { type: 'integer', minimum: 0, description: '回答者数（回答があるとき）' },
      },
      ['id', 'confirmId'],
    ),
    args: z.strictObject({
      id: z.string(),
      confirmId: z.string(),
      confirmResponses: z.optional(z.int().check(z.gte(0))),
    }),
    run: async (ctx, args) => {
      const id = surveyIdOf(args.id);
      if (id === undefined) return badId();
      if (args.confirmId !== args.id)
        return refuse('confirm-mismatch', 'confirmId が id と同じではありません。何も削除していません');
      const found = await ctx.core.repo.getSurvey(id);
      if (found === undefined) return fromError({ kind: 'not-found' });
      const { total } = await ctx.core.repo.countResponses(id);
      if (total > 0 && args.confirmResponses !== total) {
        return refuse(
          'confirm-mismatch',
          `回答が ${total} 件あります。confirmResponses に ${total} を渡してください（何も削除していません）`,
        );
      }
      const removed = await removeSurvey(ctx.core, id, args.confirmId);
      if (!removed.ok) return fromError(first(removed.errors));
      if (found.share === 'collaborate') await ctx.rooms.surveyChanged(id);
      return done({ ok: true, deleted: id, responses: total });
    },
  }),
  tool({
    name: 'oshiete_add_invites',
    description:
      '招待者を追加する（招待のアンケートだけ。名前は 1〜60 文字・アンケートの中で一意。重複があれば 1 人も作らない）。**URL は返さない**：URL は、管理画面の「招待」タブで「URL を再発行」して受け取る（作った招待者の URL は、まだ誰にも渡っていない）。書き込み（full のキーだけ）。',
    write: true,
    inputSchema: obj(
      {
        id: ID,
        names: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 200 },
        expiresAt: { type: ['string', 'null'], description: '招待者ごとの期限（ISO 8601）' },
      },
      ['id', 'names'],
    ),
    args: z.strictObject({ id: z.string(), names: z.array(z.string()), expiresAt: z.optional(z.nullable(z.string())) }),
    run: async (ctx, args) => {
      const id = surveyIdOf(args.id);
      if (id === undefined) return badId();
      const added = await addInvites(ctx.core, id, {
        names: args.names,
        ...(args.expiresAt === undefined ? {} : { expiresAt: args.expiresAt }),
      });
      if (!added.ok) return fromError(first(added.errors));
      // URL・token は、返さない（発行した直後の、この場でしか作れないものを、AI の結果に残さない）
      return done({
        ok: true,
        count: added.value.length,
        invites: added.value.map(({ invite }) => ({ id: invite.id, name: invite.name, expiresAt: invite.expiresAt })),
        note: 'URL は返しません。管理画面の「招待」タブで、「URL を再発行」して受け取ってください',
      });
    },
  }),
  tool({
    name: 'oshiete_revoke_invite',
    description: '招待者の URL を無効にする（回答は残る）。書き込み（full のキーだけ）。',
    write: true,
    inputSchema: obj({ id: ID, invite: INVITE }, ['id', 'invite']),
    args: z.strictObject({ id: z.string(), invite: z.string() }),
    run: withInvite(async (ctx, id, invite) => via(await revokeInvite(ctx.core, id, invite.id), () => ({ ok: true }))),
  }),
  tool({
    name: 'oshiete_remove_invite',
    description:
      '招待者を削除する。その人の回答も消える。元に戻せない。利用者の明示の依頼があるときだけ使う。confirmName は、招待者の名前と同じ値。書き込み（full のキーだけ）。',
    write: true,
    destructive: true,
    inputSchema: obj({ id: ID, invite: INVITE, confirmName: str('招待者の名前（確認）') }, [
      'id',
      'invite',
      'confirmName',
    ]),
    args: z.strictObject({ id: z.string(), invite: z.string(), confirmName: z.string() }),
    run: withInvite(async (ctx, id, invite, args: { id: string; invite: string; confirmName: string }) => {
      if (args.confirmName !== invite.name) {
        return refuse(
          'confirm-mismatch',
          `confirmName が、招待者の名前（${invite.name}）と同じではありません。何も削除していません`,
        );
      }
      return via(await removeInvite(ctx.core, id, invite.id), () => ({ ok: true, removed: invite.name }));
    }),
  }),
  tool({
    name: 'oshiete_set_invite_expiry',
    description:
      '招待者ごとの期限を変える（ISO 8601。null で、アンケートの期限に従う）。過ぎた人は、参照のみになる。書き込み（full のキーだけ）。',
    write: true,
    inputSchema: obj({ id: ID, invite: INVITE, expiresAt: { type: ['string', 'null'] } }, [
      'id',
      'invite',
      'expiresAt',
    ]),
    args: z.strictObject({ id: z.string(), invite: z.string(), expiresAt: z.nullable(z.string()) }),
    run: withInvite(async (ctx, id, invite, args: { expiresAt: string | null; id: string; invite: string }) =>
      via(await patchInvite(ctx.core, id, invite.id, { expiresAt: args.expiresAt }), () => ({ ok: true })),
    ),
  }),
  tool({
    name: 'oshiete_rename_invite',
    description:
      '招待者の名前を直す（1〜60 文字・アンケートの中で一意）。回答・管理画面には、新しい名前が出る。書き込み（full のキーだけ）。',
    write: true,
    inputSchema: obj({ id: ID, invite: INVITE, name: str('新しい名前') }, ['id', 'invite', 'name']),
    args: z.strictObject({ id: z.string(), invite: z.string(), name: z.string() }),
    run: withInvite(async (ctx, id, invite, args: { name: string; id: string; invite: string }) =>
      via(await patchInvite(ctx.core, id, invite.id, { name: args.name }), () => ({ ok: true })),
    ),
  }),
];

export const TOOLS: readonly Tool[] = [...READ_ONLY_TOOLS, ...WRITE_TOOLS];

// 境界の入出力：HTTP の本文（PUT state・POST submit・POST more）・CLI の標準入力（apply）・状態 API の応答。
// 境界で zod の形を parse して、型つきの値（または Result の失敗）にする。内側は、`unknown` を受けない（docs/design-principles.md の 1）。
import { z } from 'zod';
import type { Answer, AnswerSheet } from '../answers';
import { isObject } from '../json';
import { fail, ok, type Result } from '../result';
import { fitOpinions, isAnswerable, type Question, questionIndex, type Survey, stripForCustomer } from '../survey';
import type { InputIssue } from './errors';
import type { Reply, Session } from './session';

/**
 * zod の標準のエラー文の言語。既定は、zod の英語。日本語にするのは、`server/`・`cli/` の入口（`setZodMessages`）だけ：
 * 画面は、これを呼ばない（zod の言語ファイルを、画面のバンドルに入れない。画面で出す文言は、自前の日本語の文）。
 * import しただけでは、何も実行しない。
 */
let zodMessages: z.core.$ZodErrorMap | undefined;

export function setZodMessages(messages: z.core.$ZodErrorMap): void {
  zodMessages = messages;
}

/** 「別の案を見たい」で頼める数 */
export const MORE_COUNT_MAX = 3;
/** 「別の案を見たい」の、相手の指示の最大文字数 */
export const MORE_PROMPT_MAX = 1000;

/** zod の問題を、path つきの日本語に（未知のキーは、使えるキーを添える） */
function issuesOf(
  error: z.ZodError,
  prefix: string,
  rootMessage: string | undefined,
  allowedKeys?: readonly string[],
): InputIssue[] {
  return error.issues.map((issue) => {
    const path = [prefix, ...issue.path.map(String)].filter((p) => p !== '').join('.');
    if (issue.code === 'unrecognized_keys') {
      const allowed = allowedKeys ? `（使えるのは ${allowedKeys.join('・')} です）` : '';
      return { path, message: `未知のキーです: ${issue.keys.join('、')}${allowed}` };
    }
    if (issue.code === 'invalid_type' && issue.path.length === 0 && rootMessage) return { path, message: rootMessage };
    return { path, message: issue.message };
  });
}

function parseBy<S extends z.ZodType>(
  schema: S,
  raw: unknown,
  opts: { prefix?: string; rootMessage?: string; allowedKeys?: readonly string[] } = {},
): Result<z.output<S>, InputIssue> {
  const r = schema.safeParse(raw, zodMessages ? { error: zodMessages } : undefined);
  return r.success ? ok(r.data) : fail(...issuesOf(r.error, opts.prefix ?? '', opts.rootMessage, opts.allowedKeys));
}

/* ---------- 回答（画面 → サーバー） ---------- */

const AnswerValueSchema = z.union([
  z.string(),
  z.number(),
  z.array(z.string()),
  z.record(z.string(), z.union([z.string(), z.number(), z.array(z.string())])),
]);

const PinSchema = z.object({
  opt: z.string(),
  block: z.number().int().min(0),
  x: z.number(),
  y: z.number(),
  text: z.string(),
});

/** 1 つの質問への回答（画面が送る形。知らないキーは、捨てる） */
const AnswerSchema = z.object({
  value: AnswerValueSchema.nullish(),
  pass: z.enum(['unknown', 'declined']).nullish(),
  other: z.string().nullish(),
  comment: z.string().nullish(),
  notes: z.record(z.string(), z.string()).nullish(),
  pins: z.array(PinSchema).nullish(),
});

/** `PUT state`・`POST submit` の本文。`answers` の中身は、定義を見ながら（`parseStateBody`）絞る */
export const StateBody = z.object({
  answers: z.record(z.string(), z.unknown(), { error: 'answers が、オブジェクトではありません' }).optional(),
  respondent: z.string().optional(),
  startedAt: z.string().nullish(),
  finished: z.boolean().optional(),
});

/** compare の回答（案ごとの意見・ピン）を、定義に合うものだけに絞る */
function compareAnswer(q: Question, a: z.output<typeof AnswerSchema>): Pick<Answer, 'notes' | 'pins'> {
  return q.type === 'compare' ? fitOpinions(q, a.notes ?? undefined, a.pins ?? undefined) : {};
}

/** 画面から来た回答を、検査して `AnswerSheet` にする（知らない質問・知らないキーは、捨てる）。更新時刻は、サーバーが付ける */
export function parseStateBody(survey: Survey, raw: unknown, now: string): Result<AnswerSheet, InputIssue> {
  const body = parseBy(StateBody, raw, { rootMessage: '本文が、JSON のオブジェクトではありません' });
  if (!body.ok) return body;
  const questions = questionIndex(survey);
  const answers: Record<string, Answer> = {};
  const issues: InputIssue[] = [];
  for (const [id, entry] of Object.entries(body.value.answers ?? {})) {
    const q = questions.get(id);
    if (q === undefined || !isAnswerable(q) || !isObject(entry)) continue;
    const a = parseBy(AnswerSchema, entry, { prefix: `answers.${id}` });
    if (!a.ok) {
      issues.push(...a.errors);
      continue;
    }
    const v = a.value;
    const answer: Answer = {
      ...(v.value !== undefined && v.value !== null ? { value: v.value } : {}),
      ...(v.pass ? { pass: v.pass } : {}),
      ...(typeof v.other === 'string' ? { other: v.other } : {}),
      ...(typeof v.comment === 'string' ? { comment: v.comment } : {}),
      ...compareAnswer(q, v),
    };
    if (Object.keys(answer).length > 0) answers[id] = answer;
  }
  if (issues.length > 0) return fail(...issues);
  return ok({
    answers,
    respondent: (body.value.respondent ?? '').slice(0, 200),
    startedAt: body.value.startedAt ? body.value.startedAt.slice(0, 40) : null,
    updatedAt: now,
    finished: body.value.finished === true,
  });
}

/* ---------- 別の案を見たい（画面 → サーバー） ---------- */

const MoreBodySchema = z.object({
  question: z.string(),
  count: z.number().int().min(1).max(MORE_COUNT_MAX),
  prompt: z.string().max(MORE_PROMPT_MAX).optional(),
  state: z.unknown().optional(),
});

export interface MoreBody {
  readonly question: string;
  readonly count: number;
  readonly prompt: string;
  /** 送ったときの回答（なければ、サーバーが持っている回答） */
  readonly sheet: AnswerSheet | undefined;
}

export function parseMoreBody(survey: Survey, raw: unknown, now: string): Result<MoreBody, InputIssue> {
  const body = parseBy(MoreBodySchema, raw, { rootMessage: '本文が、JSON のオブジェクトではありません' });
  if (!body.ok) return body;
  const { question, count, prompt, state } = body.value;
  if (state === undefined) return ok({ question, count, prompt: prompt ?? '', sheet: undefined });
  const sheet = parseStateBody(survey, state, now);
  if (!sheet.ok)
    return fail(...sheet.errors.map((e) => ({ path: `state${e.path ? `.${e.path}` : ''}`, message: e.message })));
  return ok({ question, count, prompt: prompt ?? '', sheet: sheet.value });
}

/* ---------- AI の返信（標準入力 → apply） ---------- */

const APPEND_MESSAGE = 'append は、節（{title, questions[]}）の配列にしてください（空にはできません）';

const SectionJson = z.record(z.string(), z.unknown(), { error: 'append の中身は、節のオブジェクトにしてください' });
const OptionJson = z.record(z.string(), z.unknown(), { error: 'options の中身は、案のオブジェクトにしてください' });

const APPLY_KEYS = ['round', 'append', 'addOptions', 'declineMore', 'message', 'close'] as const;

export const ApplyInput = z.strictObject({
  round: z.number({ error: 'round は、整数にしてください' }).int({ error: 'round は、整数にしてください' }).optional(),
  append: z.array(SectionJson, { error: APPEND_MESSAGE }).min(1, { error: APPEND_MESSAGE }).optional(),
  addOptions: z
    .array(
      z.strictObject({
        question: z.string({ error: 'addOptions の question は、compare の質問 id にしてください' }),
        options: z
          .array(OptionJson, { error: 'addOptions の options は、案の配列にしてください' })
          .min(1, { error: 'addOptions の options は、1 つ以上の案にしてください' }),
      }),
      { error: 'addOptions は、[{question, options[]}] の配列にしてください' },
    )
    .min(1, { error: 'addOptions は、空にできません' })
    .optional(),
  declineMore: z
    .string({ error: 'declineMore は、相手向けの理由（文字列）にしてください' })
    .trim()
    .min(1, { error: 'declineMore は、空にできません' })
    .optional(),
  message: z
    .string({ error: 'message は、Markdown の文字列にしてください' })
    .trim()
    .min(1, { error: 'message は、空にできません' })
    .optional(),
  close: z
    .union(
      [
        z.literal(true),
        z.strictObject({ message: z.string({ error: 'close.message は、文字列にしてください' }).optional() }),
      ],
      {
        error: 'close は、{"message": "…"} の形にしてください',
      },
    )
    .optional(),
});

/** 標準入力の JSON（`apply`）を、検査して `Reply` にする */
export function parseApplyInput(raw: unknown): Result<Reply, InputIssue> {
  const r = parseBy(ApplyInput, raw, {
    rootMessage:
      '標準入力は、JSON のオブジェクト（{round, append?, addOptions?, declineMore?, message?, close?}）にしてください',
    allowedKeys: APPLY_KEYS,
  });
  if (!r.ok) return r;
  const { round, append, addOptions, declineMore, message, close } = r.value;
  return ok({
    ...(round !== undefined ? { round } : {}),
    ...(append !== undefined ? { append } : {}),
    ...(addOptions !== undefined ? { addOptions } : {}),
    ...(declineMore !== undefined ? { declineMore } : {}),
    ...(message !== undefined ? { message } : {}),
    ...(close !== undefined ? { close: { message: close === true ? '' : (close.message ?? '') } } : {}),
  });
}

/** 画面の「終了」（`POST close`）の本文。省略できる */
export const CloseBody = z.object({ message: z.string().optional() });

export function parseCloseBody(raw: unknown): Result<{ message: string }, InputIssue> {
  const r = parseBy(CloseBody, raw, { rootMessage: '本文が、JSON のオブジェクトではありません' });
  return r.ok ? ok({ message: r.value.message ?? '' }) : r;
}

/** CLI → サーバーの知らせ（`POST notify`）の本文 */
export const NotifyBody = z.object({ events: z.array(z.enum(['survey', 'closed'])).optional() });

/* ---------- 応答（サーバー → 画面） ---------- */

/** AI からのメッセージ（Markdown） */
const AiMessageSchema = z.object({ id: z.number(), round: z.number(), at: z.string(), body: z.string() });

const PublicMetaSchema = z.object({
  closed: z.boolean(),
  closeMessage: z.string(),
  /** 定義の round（AI が節を足すたびに増える） */
  round: z.number(),
  /** 「AI に送る」の返事を待っている */
  waiting: z.boolean(),
  pendingRound: z.number().nullable(),
  /** 「別の案を見たい」の返事を待っている（画面は、スケルトンを出す。リロードでも復元） */
  pendingMore: z.object({ question: z.string(), count: z.number() }).nullable(),
  /** AI が案を作れなかったときの、相手向けの 1 文 */
  notice: z.string().nullable(),
  /** AI からのメッセージの履歴（新しい順。最大 50） */
  messages: z.array(AiMessageSchema),
});
export type PublicMeta = z.infer<typeof PublicMetaSchema>;

/** SSE の `survey` と、`GET state` の共通部分：顧客向けの定義・ハッシュ・meta */
export const SurveyEventSchema = z.object({
  survey: z.record(z.string(), z.unknown()),
  hash: z.string(),
  meta: PublicMetaSchema,
});
export type SurveyEvent = z.infer<typeof SurveyEventSchema>;

const SheetSchema = z.object({
  answers: z.record(z.string(), AnswerSchema),
  respondent: z.string(),
  startedAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
  finished: z.boolean(),
});

/** `GET /api/s/:session/state` */
export const StateResponseSchema = SurveyEventSchema.extend({ state: SheetSchema });
/** 回答シートは、検査済みの型（`AnswerSheet`）のまま返す（スキーマは、画面が受け取るときの検査用） */
export type StateResponse = SurveyEvent & { readonly state: AnswerSheet };

/** SSE の `closed` */
export interface ClosedEvent {
  readonly message: string;
}

export const publicMeta = (s: Session): PublicMeta => ({
  closed: s.closed !== null,
  closeMessage: s.closed?.message ?? '',
  round: s.round,
  waiting: s.waiting,
  pendingRound: s.pendingRound,
  pendingMore: s.pendingMore,
  notice: s.notice,
  messages: [...s.messages].reverse(),
});

/** 画面に渡す、顧客向けの定義（AI 専用のキーを除く）・ハッシュ・meta */
export const surveyPayload = (s: Session): SurveyEvent => ({
  survey: stripForCustomer(s.raw),
  hash: s.hash,
  meta: publicMeta(s),
});

// 埋め込みの JSON（`#oshiete-survey`・`#oshiete-meta`・`#oshiete-live`）を、境界で parse して、型つきの値にする。
import * as z from 'zod/mini';
import {
  type AnswerSheet,
  asSurveyHash,
  fail,
  formatIssue,
  hashSurvey,
  ok,
  type Result,
  type Survey,
  type SurveyHash,
} from '../shared';
import { parseDefinition } from './definition';
import type { LiveEndpoint } from './features/session/api';
import { sheetSchema } from './persistence/sheet-schema';

export interface Embedded {
  readonly survey: Survey;
  readonly hash: SurveyHash;
  /** 回答を最初から入れておく（HTML を作るときの --prefill） */
  readonly prefill: AnswerSheet | null;
  /** AI モード・ホスト型のときだけ */
  readonly live: LiveEndpoint | null;
}

/** 画面を始められない理由（日本語の行） */
export interface BootFailure {
  readonly title: string;
  readonly lines: readonly string[];
}

const meta = z.object({ hash: z.optional(z.string()), prefill: z.optional(z.unknown()) });
const aiLive = z.object({ session: z.string(), api: z.string(), mode: z.optional(z.literal('ai')) });
/** 招待された人の名前：1〜60 文字・制御文字なし（サーバーと同じ規則）。表示は、文字として（`textContent`・React のテキスト） */
const inviteeName = z.string().check(
  z.minLength(1),
  z.maxLength(60),
  z.refine((name) => !/\p{Cc}/u.test(name), '名前に制御文字があります'),
);
const respondent = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('invite'), name: inviteeName }),
  z.object({ kind: z.literal('anonymous') }),
]);
const hostLive = z
  .object({
    session: z.string(),
    api: z.string(),
    mode: z.literal('host'),
    share: z.enum(['distribute', 'collaborate']),
    deadline: z.nullable(z.string()),
    /** 招待のアンケートは、`kind:'invite'`。なければ（配布・共同回答）匿名 */
    respondent: z._default(respondent, { kind: 'anonymous' }),
  })
  // 招待（記名）は、配布とだけ組み合わせる。共同回答で名前が来たら、設定の誤り
  .check(
    z.refine(
      (live) => live.respondent.kind === 'anonymous' || live.share === 'distribute',
      '招待は、配布とだけ組み合わせられます',
    ),
  );
const declaresHost = z.object({ mode: z.literal('host') });

/** `#oshiete-live`：なければ（null）オフライン。ホスト型と宣言していて読めないものは、AI モードやオフラインにせず、失敗にする */
function parseLive(raw: unknown): Result<LiveEndpoint | null, BootFailure> {
  if (raw === null) return ok(null);
  const host = hostLive.safeParse(raw);
  if (host.success) return ok(host.data);
  if (declaresHost.safeParse(raw).success)
    return fail({
      title: 'サーバーの設定を読めません',
      lines: ['アンケートの配信の設定（ホスト型）に誤りがあります', ...host.error.issues.map((i) => i.message)],
    });
  const ai = aiLive.safeParse(raw);
  return ok(ai.success ? { mode: 'ai', session: ai.data.session, api: ai.data.api } : null);
}

function readJson(doc: Document, id: string): Result<unknown, string> {
  const el = doc.getElementById(id);
  if (!el) return fail(`#${id} が見つかりません`);
  try {
    return ok(JSON.parse(el.textContent ?? ''));
  } catch (fault) {
    return fail(`#${id} の JSON が壊れています（${fault instanceof Error ? fault.message : String(fault)}）`);
  }
}

export function readEmbedded(doc: Document): Result<Embedded, BootFailure> {
  const rawSurvey = readJson(doc, 'oshiete-survey');
  if (!rawSurvey.ok)
    return fail({
      title: 'アンケートの定義を読めません',
      lines: ['定義（JSON）が見つからないか、壊れています', ...rawSurvey.errors],
    });
  const parsed = parseDefinition(rawSurvey.value);
  if (!parsed.ok) return fail({ title: 'アンケートの定義に誤りがあります', lines: parsed.errors.map(formatIssue) });

  // meta・live は、無くても（古い HTML でも）動く：読めなければ、既定の値
  const rawMeta = readJson(doc, 'oshiete-meta');
  const metaValue = rawMeta.ok ? meta.safeParse(rawMeta.value) : null;
  const rawLive = readJson(doc, 'oshiete-live');
  const liveValue = rawLive.ok ? parseLive(rawLive.value) : ok(null);
  if (!liveValue.ok) return fail(...liveValue.errors);

  const hash =
    metaValue?.success && metaValue.data.hash ? asSurveyHash(metaValue.data.hash) : hashSurvey(rawSurvey.value);
  const prefillValue =
    metaValue?.success && metaValue.data.prefill !== undefined ? sheetSchema.safeParse(metaValue.data.prefill) : null;
  return ok({
    survey: parsed.value.survey,
    hash,
    prefill: prefillValue?.success ? prefillValue.data : null,
    live: liveValue.value,
  });
}

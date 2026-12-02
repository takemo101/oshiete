// 埋め込みの JSON（`#oshiete-survey`・`#oshiete-meta`・`#oshiete-live`）を、境界で parse して、型つきの値にする。
import * as z from 'zod/mini';
import {
  type AnswerSheet,
  asSurveyHash,
  fail,
  formatIssue,
  hashSurvey,
  ok,
  parseSurvey,
  type Result,
  type Survey,
  type SurveyHash,
} from '../shared';
import type { LiveEndpoint } from './features/session/api';
import { sheetSchema } from './persistence/sheet-schema';

export interface Embedded {
  readonly survey: Survey;
  readonly hash: SurveyHash;
  /** 回答を最初から入れておく（HTML を作るときの --prefill） */
  readonly prefill: AnswerSheet | null;
  /** AI モードのときだけ */
  readonly live: LiveEndpoint | null;
}

/** 画面を始められない理由（日本語の行） */
export interface BootFailure {
  readonly title: string;
  readonly lines: readonly string[];
}

const meta = z.object({ hash: z.optional(z.string()), prefill: z.optional(z.unknown()) });
const live = z.nullable(z.object({ session: z.string(), api: z.string() }));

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
  const parsed = parseSurvey(rawSurvey.value);
  if (!parsed.ok) return fail({ title: 'アンケートの定義に誤りがあります', lines: parsed.errors.map(formatIssue) });

  // meta・live は、無くても（古い HTML でも）動く：読めなければ、既定の値
  const rawMeta = readJson(doc, 'oshiete-meta');
  const metaValue = rawMeta.ok ? meta.safeParse(rawMeta.value) : null;
  const rawLive = readJson(doc, 'oshiete-live');
  const liveValue = rawLive.ok ? live.safeParse(rawLive.value) : null;

  const hash =
    metaValue?.success && metaValue.data.hash ? asSurveyHash(metaValue.data.hash) : hashSurvey(rawSurvey.value);
  const prefillValue =
    metaValue?.success && metaValue.data.prefill !== undefined ? sheetSchema.safeParse(metaValue.data.prefill) : null;
  return ok({
    survey: parsed.value.survey,
    hash,
    prefill: prefillValue?.success ? prefillValue.data : null,
    live: liveValue?.success ? liveValue.data : null,
  });
}

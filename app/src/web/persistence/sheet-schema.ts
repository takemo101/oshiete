// 境界（localStorage・サーバーの応答・埋め込みの prefill）から来る `unknown` を、`AnswerSheet` にする（Parse, Don't Validate）。
// 壊れた回答 1 件で、全体を捨てない：回答ごとに検査して、読めないものだけを落とす。
import * as z from 'zod/mini';
import { type Answer, type AnswerSheet, parseOptionId, toPercent } from '../../shared';

const optionId = z.pipe(
  z.string(),
  z.transform((s, ctx) => {
    const parsed = parseOptionId(s);
    if (parsed.ok) return parsed.value;
    ctx.issues.push({ code: 'custom', message: parsed.errors.join(' '), input: s });
    return z.NEVER;
  }),
);

export const pin = z.object({
  opt: optionId,
  block: z.int().check(z.gte(0)),
  x: z.pipe(z.number(), z.transform(toPercent)),
  y: z.pipe(z.number(), z.transform(toPercent)),
  text: z.string(),
});

export const answerValue = z.union([
  z.string(),
  z.number(),
  z.array(z.string()),
  z.record(z.string(), z.union([z.string(), z.number(), z.array(z.string())])),
]);

const answer = z.object({
  value: z.optional(answerValue),
  other: z.optional(z.string()),
  comment: z.optional(z.string()),
  pass: z.optional(z.enum(['unknown', 'declined'])),
  notes: z.optional(z.record(z.string(), z.string())),
  pins: z.optional(
    z.pipe(
      z.array(z.unknown()),
      z.transform((items) =>
        items.flatMap((item) => {
          const parsed = pin.safeParse(item);
          return parsed.success ? [parsed.data] : [];
        }),
      ),
    ),
  ),
});

/** 読めた回答だけを残す（読めない回答は、その 1 件だけを落とす） */
export const answersSchema = z.pipe(
  z.record(z.string(), z.unknown()),
  z.transform((record): Record<string, Answer> => {
    const out: Record<string, Answer> = {};
    for (const [id, raw] of Object.entries(record)) {
      const parsed = answer.safeParse(raw);
      if (parsed.success) out[id] = parsed.data;
    }
    return out;
  }),
);

/** 回答シート（`answers` ほかは、読めなければ、空・既定の値にする） */
export const sheetSchema = z.pipe(
  z.object({
    answers: z.catch(answersSchema, {}),
    respondent: z.catch(z.string(), ''),
    startedAt: z.catch(z.nullable(z.string()), null),
    updatedAt: z.catch(z.nullable(z.string()), null),
    finished: z.catch(z.boolean(), false),
  }),
  z.transform((s): AnswerSheet => s),
);

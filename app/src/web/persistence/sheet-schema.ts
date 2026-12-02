// 境界（localStorage・サーバーの応答・埋め込みの prefill）から来る `unknown` を、`AnswerSheet` にする（Parse, Don't Validate）。
// 壊れた回答 1 件で、全体を捨てない：回答ごとに検査して、読めないものだけを落とす。
import { z } from 'zod';
import { type Answer, type AnswerSheet, parseOptionId, toPercent } from '../../shared';

const optionId = z.string().transform((s, ctx) => {
  const parsed = parseOptionId(s);
  if (parsed.ok) return parsed.value;
  ctx.addIssue({ code: 'custom', message: parsed.errors.join(' ') });
  return z.NEVER;
});

const pin = z.object({
  opt: optionId,
  block: z.number().int().min(0),
  x: z.number().transform(toPercent),
  y: z.number().transform(toPercent),
  text: z.string(),
});

const answerValue = z.union([
  z.string(),
  z.number(),
  z.array(z.string()),
  z.record(z.string(), z.union([z.string(), z.number(), z.array(z.string())])),
]);

const answer = z.object({
  value: answerValue.optional(),
  other: z.string().optional(),
  comment: z.string().optional(),
  pass: z.enum(['unknown', 'declined']).optional(),
  notes: z.record(z.string(), z.string()).optional(),
  pins: z
    .array(z.unknown())
    .transform((items) =>
      items.flatMap((item) => {
        const parsed = pin.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      }),
    )
    .optional(),
});

/** 読めた回答だけを残す（読めない回答は、その 1 件だけを落とす） */
export const answersSchema = z.record(z.string(), z.unknown()).transform((record): Record<string, Answer> => {
  const out: Record<string, Answer> = {};
  for (const [id, raw] of Object.entries(record)) {
    const parsed = answer.safeParse(raw);
    if (parsed.success) out[id] = parsed.data;
  }
  return out;
});

/** 回答シート（`answers` ほかは、読めなければ、空・既定の値にする） */
export const sheetSchema = z
  .object({
    answers: answersSchema.catch({}),
    respondent: z.string().catch(''),
    startedAt: z.string().nullable().catch(null),
    updatedAt: z.string().nullable().catch(null),
    finished: z.boolean().catch(false),
  })
  .transform((s): AnswerSheet => s);

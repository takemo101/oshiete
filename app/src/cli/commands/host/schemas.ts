// 管理者 API の応答の形（境界：サーバーの返事を、検査して、型にする）。
import { z } from 'zod';

const Share = z.enum(['distribute', 'collaborate']);
const Status = z.enum(['open', 'closed', 'hidden']);

export const SurveySummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  share: Share,
  status: Status,
  effectiveStatus: Status,
  /** `open` のまま、期限が過ぎた */
  expired: z.boolean(),
  deadline: z.string().nullable(),
  hasPassword: z.boolean(),
  hash: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  respondents: z.object({ total: z.number(), submitted: z.number(), partial: z.number() }),
});
export type SurveySummary = z.infer<typeof SurveySummarySchema>;
export const SurveyListSchema = z.array(SurveySummarySchema);

export const PublishResultSchema = z.object({
  url: z.string(),
  hash: z.string(),
  created: z.boolean(),
  password: z.string().optional(),
});
export type PublishResult = z.infer<typeof PublishResultSchema>;

export const PasswordResultSchema = z.object({ password: z.string().optional() });

export const StatusChangeSchema = z.object({
  status: Status,
  effectiveStatus: Status,
  deadline: z.string().nullable(),
});
export type StatusChange = z.infer<typeof StatusChangeSchema>;

/** `rid` は、ファイル名になる：パスに使える文字だけ（サーバーの返事で、`../` を通さない） */
export const RID = /^[A-Za-z0-9_-]{1,64}$/;

export const ResponsesSchema = z.object({
  survey: z.unknown(),
  responses: z.array(
    z.object({
      rid: z.string().regex(RID, 'rid は、英数字・-・_ だけです'),
      status: z.enum(['submitted', 'partial']),
      updatedAt: z.string(),
      submittedAt: z.string().nullable(),
      doc: z.unknown(),
    }),
  ),
});

/** エラー本文：`{ok:false, error, errors[]}` */
export const ErrorBodySchema = z.object({ error: z.string().optional(), errors: z.array(z.string()).optional() });

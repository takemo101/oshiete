// 管理者 API の応答の形（境界：サーバーの返事を、検査して、型にする）。
import { z } from 'zod';

const Share = z.enum(['distribute', 'collaborate']);
const Status = z.enum(['open', 'closed', 'hidden']);

const Access = z.enum(['password', 'invite']);
export type Access = z.infer<typeof Access>;

/** 招待者の状態（サーバーが、導出して返す） */
export const INVITE_STATUSES = ['revoked', 'expired', 'submitted', 'answering', 'opened', 'unopened'] as const;
const InviteStatus = z.enum(INVITE_STATUSES);

export const SurveySummarySchema = z.object({
  id: z.string(),
  /** 古い Worker は、返さない（password） */
  access: Access.default('password'),
  /** invite のときだけ：状態ごとの人数 */
  invites: z
    .object({
      total: z.number(),
      unopened: z.number(),
      opened: z.number(),
      answering: z.number(),
      submitted: z.number(),
      revoked: z.number(),
      expired: z.number(),
    })
    .optional(),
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
  access: Access.optional(),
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
      /** 招待のアンケートだけ：招待者の名前（記名） */
      name: z.string().optional(),
      status: z.enum(['submitted', 'partial']),
      updatedAt: z.string(),
      submittedAt: z.string().nullable(),
      doc: z.unknown(),
    }),
  ),
});

/** エラー本文：`{ok:false, error, errors[]}` */
export const ErrorBodySchema = z.object({
  /** エラーの種類（`duplicate-name` など。古い Worker は、返さない） */
  kind: z.string().optional(),
  /** 日本語の説明（古い Worker では、種類） */
  error: z.string().optional(),
  message: z.string().optional(),
  errors: z.array(z.string()).optional(),
  /** 招待者の名前の、重複（409 duplicate-name）・不正（400 invalid-name）の一覧 */
  names: z.array(z.string()).optional(),
});

/** 招待者（URL・token は、含まない） */
export const InviteSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: InviteStatus,
  createdAt: z.string(),
  expiresAt: z.string().nullable(),
  firstOpenedAt: z.string().nullable(),
  lastOpenedAt: z.string().nullable(),
  openCount: z.number(),
  submittedAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
});
export type Invite = z.infer<typeof InviteSchema>;
export const InviteListSchema = z.object({ invites: z.array(InviteSchema) });

/** 発行・再発行の応答（`url` は、この応答だけ。画面に出さず、ファイルにだけ書く） */
export const IssuedInviteSchema = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string(),
  expiresAt: z.string().nullable().optional(),
});
export type IssuedInvite = z.infer<typeof IssuedInviteSchema>;
export const IssuedListSchema = z.object({ invites: z.array(IssuedInviteSchema) });

export const OkSchema = z.object({}).passthrough();

// ホストのアプリ（Hono）の、要求ごとの変数。app.ts と、経路を持つモジュールが共有する。
import type { Pid, StoredSurvey } from '../shared';

export type Respondent = { readonly kind: 'anonymous' } | { readonly kind: 'invite'; readonly name: string };

export interface Vars {
  /** その人から見たアンケート（招待のときは、期限が、招待者の期限との早いほう） */
  survey: StoredSurvey;
  pid: Pid;
  respondent: Respondent;
  /** 管理者の経路を通った人（Basic：ユーザー名、Access：メールアドレス・`token:<クライアント ID>`） */
  adminUser: string;
}
export type AppEnv = { Variables: Vars };

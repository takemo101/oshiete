// `host status [<id>]`：アンケートの一覧、または 1 つの人数・状態。

import type { Args } from '../../args';
import { type CliContext, failure, type Output, sessionArg } from '../../context';
import { describeFailures } from './api-failure';
import { connect } from './connect';
import type { SurveySummary } from './schemas';

/** 回答者から見た状態の呼び名（`effectiveStatus` と「期限切れ」を区別する） */
export function stateLabel(s: Pick<SurveySummary, 'status' | 'effectiveStatus' | 'expired'>): string {
  if (s.effectiveStatus === 'hidden') return '閲覧禁止';
  if (s.effectiveStatus === 'closed') return s.expired ? '期限切れ' : '参照のみ';
  return '公開中';
}

export async function status(args: Args, ctx: CliContext): Promise<Output> {
  const want = args.pos[0] === undefined ? undefined : sessionArg(args.pos[0], 'host status [<id>]');
  if (want && !want.ok) return failure(want.errors);
  const conn = connect(args, ctx);
  if (!conn.ok) return failure(conn.errors);
  const { client } = conn.value;
  const list = await client.listSurveys();
  if (!list.ok) return failure(describeFailures(list.errors));
  const picked = want?.ok ? list.value.filter((s) => s.id === want.value) : list.value;
  if (want?.ok && picked.length === 0) return failure([`アンケート ${want.value} が、ホストにありません`]);
  return {
    ok: true,
    surveys: picked.map((s) => ({ ...s, state: stateLabel(s), url: client.surveyUrl(s.id) })),
  };
}

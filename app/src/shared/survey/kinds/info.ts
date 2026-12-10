// info（説明だけ。答えない）。
import { pick } from '../../json';
import { IssueCollector } from '../issues';
import type { InfoQuestion } from '../types';
import { NO_EXTRAS, type QuestionKind } from './kind';

export const infoKind: QuestionKind<InfoQuestion> = {
  answerable: false,
  recommendable: false,
  commentByDefault: false,

  parse(raw, common, at, warnings) {
    const e = new IssueCollector(warnings);
    if (!common.description.trim() && !common.title.trim()) e.error(at, 'info には、title か description が必要です');
    return e.finish<InfoQuestion>(() => ({
      ...common,
      type: 'info',
      tone: pick(raw.tone, ['info', 'tip', 'warn'] as const) ?? 'info',
    }));
  },

  stateOf: () => 'empty',
  reasonOf: () => '入力が途中です',
  textOf: () => '',
  clean: () => '',
  fits: () => false,
  extras: () => NO_EXTRAS,
  markdown: () => null,
  view: () => null,
  seconds: (q) => Math.min(60, 5 + Math.ceil(q.description.length / 25)),
};

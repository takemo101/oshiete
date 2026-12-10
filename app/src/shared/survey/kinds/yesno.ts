import { parseOptionId } from '../../ids';
import { isString } from '../../json';
import { invariant } from '../../result';
import { IssueCollector } from '../issues';
import type { YesNoQuestion } from '../types';
import { hasValue, NO_EXTRAS, type QuestionKind } from './kind';
import { choiceMarkdown, choiceState, choiceText } from './single';
import { readingSeconds } from './timing';

export const yesNoKind: QuestionKind<YesNoQuestion> = {
  answerable: true,
  recommendable: false,
  commentByDefault: true,

  parse(raw, common, _at, warnings) {
    const e = new IssueCollector(warnings);
    const yes = parseOptionId('yes');
    const no = parseOptionId('no');
    invariant(yes.ok && no.ok, 'yes / no は、選択肢の id として使えるはず');
    const options: YesNoQuestion['options'] = [
      { id: yes.value, label: isString(raw.yesLabel) ? raw.yesLabel : 'はい' },
      { id: no.value, label: isString(raw.noLabel) ? raw.noLabel : 'いいえ' },
    ];
    return e.finish<YesNoQuestion>(() => ({ ...common, type: 'yesno', options }));
  },
  stateOf: choiceState,
  reasonOf: () => '「その他」の内容を書いてください',
  textOf: choiceText,
  clean: (_q, a) => a.value ?? '',
  fits: (q, value) => q.options.some((o) => o.id === value),
  extras: () => NO_EXTRAS,
  markdown: choiceMarkdown,
  view(q, e) {
    const o = hasValue(e) ? q.options.find((x) => x.id === e.value) : undefined;
    return o
      ? { kind: 'bool', value: o.id === 'yes', label: o.label, tone: o.id === 'yes' ? 'positive' : 'neutral' }
      : null;
  },
  seconds: (q) => 8 + readingSeconds(q),
};

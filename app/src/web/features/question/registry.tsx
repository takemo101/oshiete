// 質問の種類 → コンポーネントの登録簿。種類を足して、コンポーネントを忘れると、型エラーになる。
// 画面は、`switch (question.type)` を持たず、`<QuestionView>` に任せる（docs/design-principles.md の 3）。
import type { ComponentType } from 'react';
import { CompareQuestion } from '../compare/CompareQuestion';
import { AllocateView } from './allocate';
import { DateView } from './date';
import { InfoView } from './info';
import { ListView } from './list';
import { MatrixView } from './matrix';
import { MultiView } from './multi';
import { NumberView } from './number';
import { RankView } from './rank';
import { ScaleView } from './scale';
import { SingleView } from './single';
import { TextView } from './text';
import type { QuestionViewProps, QuestionViews } from './types';
import { YesNoView } from './yesno';

export const questionViews: QuestionViews = {
  single: SingleView,
  multi: MultiView,
  yesno: YesNoView,
  scale: ScaleView,
  text: TextView,
  number: NumberView,
  date: DateView,
  rank: RankView,
  matrix: MatrixView,
  allocate: AllocateView,
  list: ListView,
  compare: CompareQuestion,
  info: InfoView,
};

/** 質問の種類に合うコンポーネントで描く */
export function QuestionView(props: QuestionViewProps) {
  // `questionViews` の型が、「種類 K のコンポーネントは、種類 K の質問を受ける」ことを保証している。
  // 種類が実行時にしか決まらない（`question.type`）ので、ここ 1 か所だけ、型を、広げて呼ぶ
  const View = questionViews[props.question.type] as ComponentType<QuestionViewProps>;
  return <View {...props} />;
}

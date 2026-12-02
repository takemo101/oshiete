// biome-ignore-all lint/a11y/useSemanticElements: ラジオ・チェックの並びは、中に画像・説明を入れられる `button` ＋ ARIA の役割（role）で作る（標準の input では、見た目を作れない）
// 単一選択（カード・一覧・ドロップダウン）。はい／いいえ（yesno.tsx）も、同じラジオの並びを使う。
import { useState } from 'react';
import type { Option, OptionId, SingleQuestion } from '../../../shared';
import { titleIdOf } from './anchors';
import { stringOf } from './answer-values';
import { arrowNavigation } from './arrow-nav';
import { hasSafeImage, KeyHint, OptionLabel, OtherInput, ProsCons, WhyRecommended } from './choice-parts';
import { usePickShortcut } from './pick-shortcuts';
import type { AnswerActions, QuestionViewProps } from './types';

interface RadioChoicesProps {
  readonly titleId: string;
  readonly questionId: SingleQuestion['id'];
  readonly options: readonly Option[];
  readonly chosen: string | undefined;
  readonly other: string;
  readonly actions: AnswerActions;
  readonly recommended?: readonly OptionId[];
  readonly why?: string;
  readonly reversible?: boolean;
  readonly layout: 'cards' | 'list';
  readonly yesNo?: boolean;
}

export function RadioChoices(props: RadioChoicesProps) {
  const { options, chosen, actions } = props;
  const [justPicked, setJustPicked] = useState<string | null>(null);
  const recommended = new Set<string>(props.recommended ?? []);

  const pick = (index: number) => {
    const option = options[index];
    if (!option || chosen === option.id) return;
    setJustPicked(option.other ? option.id : null);
    actions.setValue(option.id);
  };
  usePickShortcut(props.questionId, pick);

  const hasImages = options.some(hasSafeImage);
  const cls = ['choices', props.layout, props.yesNo ? 'yn' : '', hasImages ? 'has-img' : ''].filter(Boolean).join(' ');
  return (
    <div className="choice-wrap">
      <div className={cls} role="radiogroup" aria-labelledby={props.titleId} onKeyDown={arrowNavigation('button.opt')}>
        {options.map((option, i) => {
          const on = chosen === option.id;
          const isRecommended = recommended.has(option.id);
          return (
            <div
              key={option.id}
              className={`opt-wrap${isRecommended ? ' rec' : ''}${on ? ' on' : ''}${hasSafeImage(option) ? ' has-pic' : ''}`}
            >
              <button
                type="button"
                className="opt"
                role="radio"
                aria-checked={on}
                data-oid={option.id}
                onClick={() => pick(i)}
              >
                <span className="mk" aria-hidden="true" />
                <OptionLabel option={option} recommended={isRecommended} />
                <KeyHint index={i} />
              </button>
              {isRecommended && props.why ? <WhyRecommended why={props.why} /> : null}
              <ProsCons option={option} />
              {on && option.other ? (
                <OtherInput
                  label={option.label || 'その他'}
                  text={props.other}
                  onText={actions.setOther}
                  focusOnMount={justPicked === option.id}
                />
              ) : null}
            </div>
          );
        })}
      </div>
      {props.reversible === undefined ? null : (
        <div className="hint rev">{props.reversible ? '後から変えられます' : '後から変えにくい選択です'}</div>
      )}
    </div>
  );
}

function Dropdown({ question, answer, actions }: QuestionViewProps<SingleQuestion>) {
  const chosen = stringOf(answer?.value) ?? '';
  const option = question.options.find((o) => o.id === chosen);
  usePickShortcut(question.id, (index) => {
    const picked = question.options[index];
    if (picked) actions.setValue(picked.id);
  });
  return (
    <div className="choice-wrap dropdown">
      <select
        className="sel"
        aria-labelledby={titleIdOf(question.id)}
        value={chosen}
        onChange={(e) => actions.setValue(e.target.value || undefined)}
      >
        <option value="">選んでください</option>
        {question.options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      {option?.other ? (
        <OtherInput label="その他" text={answer?.other ?? ''} onText={actions.setOther} focusOnMount={false} />
      ) : null}
    </div>
  );
}

export function SingleView(props: QuestionViewProps<SingleQuestion>) {
  const { question, answer, actions } = props;
  if (question.style === 'dropdown') return <Dropdown {...props} />;
  return (
    <RadioChoices
      titleId={titleIdOf(question.id)}
      questionId={question.id}
      options={question.options}
      chosen={stringOf(answer?.value)}
      other={answer?.other ?? ''}
      actions={actions}
      recommended={question.recommended}
      why={question.why}
      reversible={question.reversible}
      layout={question.style === 'list' ? 'list' : 'cards'}
    />
  );
}

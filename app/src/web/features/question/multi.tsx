// biome-ignore-all lint/a11y/useSemanticElements: ラジオ・チェックの並びは、中に画像・説明を入れられる `button` ＋ ARIA の役割（role）で作る（標準の input では、見た目を作れない）
// 複数選択（チェックの並び）。最小・最大・「特になし」（exclusive）・「その他」の自由記述。
import { useEffect, useState } from 'react';
import type { MultiQuestion } from '../../../shared';
import { titleIdOf } from './anchors';
import { stringsOf } from './answer-values';
import { arrowNavigation } from './arrow-nav';
import { hasSafeImage, KeyHint, OptionLabel, OtherInput, ProsCons, WhyRecommended } from './choice-parts';
import { usePickShortcut } from './pick-shortcuts';
import type { QuestionViewProps } from './types';

const FLASH_MS = 2000;

function limitText(q: MultiQuestion): string {
  if (q.min !== undefined && q.max !== undefined) return `${q.min}〜${q.max} 個`;
  if (q.min !== undefined) return `${q.min} 個以上`;
  if (q.max !== undefined) return `${q.max} 個まで`;
  return 'いくつでも';
}

export function MultiView({ question: q, answer, actions }: QuestionViewProps<MultiQuestion>) {
  const chosen = stringsOf(answer?.value);
  const [flash, setFlash] = useState<string | null>(null);
  const [justPicked, setJustPicked] = useState<string | null>(null);
  const recommended = new Set<string>(q.recommended ?? []);

  useEffect(() => {
    if (flash === null) return;
    const timer = setTimeout(() => setFlash(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flash]);

  const pick = (index: number) => {
    const option = q.options[index];
    if (!option) return;
    let next = [...chosen];
    if (next.includes(option.id)) next = next.filter((id) => id !== option.id);
    else if (option.exclusive) next = [option.id];
    else {
      next = next.filter((id) => !q.options.find((o) => o.id === id)?.exclusive);
      if (q.max !== undefined && next.length >= q.max) return setFlash(`${q.max} 個まで選べます`);
      next.push(option.id);
    }
    const ordered = q.options.map((o) => o.id).filter((id) => next.includes(id)); // 選択肢の並びの順にそろえる
    setJustPicked(ordered.includes(option.id) && option.other ? option.id : null);
    actions.setValue(ordered.length > 0 ? ordered : undefined);
  };
  usePickShortcut(q.id, pick);

  const cls = ['choices', 'cards', q.options.some(hasSafeImage) ? 'has-img' : ''].filter(Boolean).join(' ');
  return (
    <div className="choice-wrap">
      <div className={cls} role="group" aria-labelledby={titleIdOf(q.id)} onKeyDown={arrowNavigation('button.opt')}>
        {q.options.map((option, i) => {
          const on = chosen.includes(option.id);
          const isRecommended = recommended.has(option.id);
          return (
            <div
              key={option.id}
              className={`opt-wrap${isRecommended ? ' rec' : ''}${on ? ' on' : ''}${hasSafeImage(option) ? ' has-pic' : ''}`}
            >
              <button
                type="button"
                className="opt"
                role="checkbox"
                aria-checked={on}
                data-oid={option.id}
                onClick={() => pick(i)}
              >
                <span className="mk" aria-hidden="true" />
                <OptionLabel option={option} recommended={isRecommended} />
                <KeyHint index={i} />
              </button>
              {isRecommended && q.why ? <WhyRecommended why={q.why} /> : null}
              <ProsCons option={option} />
              {on && option.other ? (
                <OtherInput
                  label={option.label || 'その他'}
                  text={answer?.other ?? ''}
                  onText={actions.setOther}
                  focusOnMount={justPicked === option.id}
                />
              ) : null}
            </div>
          );
        })}
      </div>
      <div className={`hint multi-hint${flash ? ' warn' : ''}`} aria-live="polite">
        {flash ?? `${limitText(q)}選べます。選択中：${chosen.length} 個`}
      </div>
      {q.reversible === undefined ? null : (
        <div className="hint rev">{q.reversible ? '後から変えられます' : '後から変えにくい選択です'}</div>
      )}
    </div>
  );
}

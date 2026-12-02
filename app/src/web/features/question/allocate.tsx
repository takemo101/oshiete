// biome-ignore-all lint/a11y/useSemanticElements: ラジオ・チェックの並びは、中に画像・説明を入れられる `button` ＋ ARIA の役割（role）で作る（標準の input では、見た目を作れない）
// 配分（合計を、項目に割り振る）。スライダーと数値の両方で入れられ、合計を超えない。
import type { AllocateQuestion } from '../../../shared';
import { Md } from '../../markdown/Md';
import { titleIdOf } from './anchors';
import { cellsOf } from './answer-values';
import type { QuestionViewProps } from './types';
import { useDraft } from './use-draft';

type Amounts = Readonly<Record<string, number>>;

const amountsOf = (value: QuestionViewProps<AllocateQuestion>['answer']): Amounts =>
  Object.fromEntries(
    Object.entries(cellsOf(value?.value)).flatMap(([id, n]) => (typeof n === 'number' ? [[id, n]] : [])),
  );

const sumOf = (amounts: Amounts): number => Object.values(amounts).reduce((total, n) => total + n, 0);

function AmountNumber({
  label,
  unit,
  amount,
  onAmount,
}: {
  readonly label: string;
  readonly unit: string;
  readonly amount: number;
  readonly onAmount: (raw: string) => void;
}) {
  // 0 は「空」と同じ扱い：消している途中の ''（空）を、0 に戻さない
  const [draft, setDraft] = useDraft(String(amount), (d) => String(d === '' ? 0 : Number(d)));
  return (
    <input
      type="number"
      className="txt al-num"
      min={0}
      step={1}
      inputMode="numeric"
      aria-label={`${label}の数値（${unit}）`}
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value);
        onAmount(e.target.value);
      }}
    />
  );
}

export function AllocateView({ question: q, answer, actions }: QuestionViewProps<AllocateQuestion>) {
  const amounts = amountsOf(answer);
  const sum = sumOf(amounts);
  const rest = q.total - sum;

  const setAmount = (id: string, raw: string) => {
    const others = sum - (amounts[id] ?? 0);
    let n = Math.round(Number(raw === '' ? 0 : raw));
    if (!Number.isFinite(n) || n < 0) n = 0;
    n = Math.min(n, Math.max(0, q.total - others));
    const next: Record<string, number> = { ...amounts };
    if (n > 0) next[id] = n;
    else delete next[id];
    actions.setValue(Object.keys(next).length > 0 ? next : undefined);
  };

  return (
    <div className="allocate" role="group" aria-labelledby={titleIdOf(q.id)}>
      {q.options.map((option) => {
        const n = amounts[option.id] ?? 0;
        return (
          <div key={option.id} className="al-row">
            <div className="al-label">
              {option.label}
              {option.description ? <Md inline src={option.description} className="opt-desc" /> : null}
            </div>
            <div className="al-ctl">
              <input
                type="range"
                className="al-range"
                min={0}
                max={q.total}
                step={q.step}
                value={n}
                aria-label={`${option.label}の配分`}
                style={{ ['--p' as string]: `${q.total ? (n / q.total) * 100 : 0}%` }}
                onChange={(e) => setAmount(option.id, e.target.value)}
              />
              <span className="al-val">
                <AmountNumber
                  label={option.label}
                  unit={q.unit}
                  amount={n}
                  onAmount={(raw) => setAmount(option.id, raw)}
                />
                <span className="unit">{q.unit}</span>
              </span>
            </div>
          </div>
        );
      })}
      <div className={`al-meter${rest === 0 ? ' ok' : ''}`} aria-hidden="true">
        <i style={{ transform: `scaleX(${q.total ? Math.min(1, sum / q.total) : 0})` }} />
      </div>
      <div className={`al-left${rest === 0 ? ' ok' : ''}`} aria-live="polite">
        {rest === 0 ? `合計 ${q.total}${q.unit} になりました ✓` : `残り ${rest} / ${q.total}${q.unit}`}
      </div>
    </div>
  );
}

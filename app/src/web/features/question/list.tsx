// biome-ignore-all lint/a11y/useSemanticElements: ラジオ・チェックの並びは、中に画像・説明を入れられる `button` ＋ ARIA の役割（role）で作る（標準の input では、見た目を作れない）
// 箇条書き（行を足していく）。Enter で次の行へ。外から回答が入れ替わったとき（読み込みなど）だけ、行を作り直す。
import { useEffect, useRef, useState } from 'react';
import type { AnswerValue, ListQuestion } from '../../../shared';
import { CloseIcon } from '../chrome/icons';
import { isComposing } from '../keys';
import { titleIdOf } from './anchors';
import { stringsOf } from './answer-values';
import type { QuestionViewProps } from './types';

const filled = (rows: readonly string[]): string[] => rows.filter((r) => r.trim() !== '');

function initialRows(q: ListQuestion, value: AnswerValue | undefined): string[] {
  const rows = [...stringsOf(value)];
  const want = Math.max(1, Math.min(q.max, Math.max(q.min ?? 0, rows.length || 1)));
  while (rows.length < want) rows.push('');
  return rows;
}

export function ListView({ question: q, answer, actions }: QuestionViewProps<ListQuestion>) {
  const external = stringsOf(answer?.value);
  const [rows, setRows] = useState(() => initialRows(q, answer?.value));
  const [seen, setSeen] = useState(JSON.stringify(external));
  const host = useRef<HTMLDivElement>(null);
  const focusAfter = useRef<number | null>(null);

  // 外から値が入れ替わったとき（自分の入力による変化は、無視）
  const externalKey = JSON.stringify(external);
  if (externalKey !== seen) {
    setSeen(externalKey);
    if (externalKey !== JSON.stringify(filled(rows)) && !host.current?.contains(document.activeElement))
      setRows(initialRows(q, answer?.value));
  }

  useEffect(() => {
    const at = focusAfter.current;
    focusAfter.current = null;
    if (at !== null) host.current?.querySelectorAll('input')[at]?.focus();
  });

  const update = (next: string[], focusRow?: number) => {
    if (focusRow !== undefined) focusAfter.current = focusRow;
    setRows(next);
    const values = filled(next);
    actions.setValue(values.length > 0 ? values : undefined);
  };
  const atMax = rows.length >= q.max;

  return (
    <div className="list">
      <div className="list-rows" role="group" aria-labelledby={titleIdOf(q.id)} ref={host}>
        {rows.map((text, i) => (
          // 行は、並び（位置）で区別する。入力中の行を、作り直さない
          // biome-ignore lint/suspicious/noArrayIndexKey: 行に、別の識別子がない
          <div className="list-row" key={i}>
            <span className="rl-n">{i + 1}</span>
            <input
              type="text"
              className="txt"
              placeholder={q.placeholder ?? ''}
              aria-label={`${i + 1} 行目`}
              autoComplete="off"
              value={text}
              onChange={(e) => update(rows.map((r, k) => (k === i ? e.target.value : r)))}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || isComposing(e.nativeEvent)) return;
                e.preventDefault();
                e.stopPropagation();
                if (i === rows.length - 1 && text.trim() && !atMax) update([...rows, ''], rows.length);
                else host.current?.querySelectorAll('input')[Math.min(i + 1, rows.length - 1)]?.focus();
              }}
            />
            <button
              type="button"
              className="icon-btn"
              aria-label={`${i + 1} 行目を消す`}
              title="消す"
              disabled={rows.length <= 1 && !text}
              onClick={() => {
                const next = rows.filter((_, k) => k !== i);
                update(next.length > 0 ? next : [''], Math.min(i, Math.max(next.length - 1, 0)));
              }}
            >
              <CloseIcon />
            </button>
          </div>
        ))}
      </div>
      <div className="list-foot">
        <button
          type="button"
          className="btn ghost sm"
          disabled={atMax}
          onClick={() => update([...rows, ''], rows.length)}
        >
          ＋ 行を足す
        </button>
        <div className="hint">
          {atMax ? `最大 ${q.max} 個です` : q.min ? `${q.min} 個以上、書いてください` : 'Enter で次の行を足せます'}
        </div>
      </div>
    </div>
  );
}

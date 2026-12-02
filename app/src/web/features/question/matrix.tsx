// biome-ignore-all lint/a11y/useSemanticElements: ラジオ・チェックの並びは、中に画像・説明を入れられる `button` ＋ ARIA の役割（role）で作る（標準の input では、見た目を作れない）
// biome-ignore-all lint/a11y/useAriaPropsSupportedByRole: role を、複数選択かどうかで決める（group／radiogroup・checkbox／radio）
// biome-ignore-all lint/a11y/noStaticElementInteractions: 同上（矢印キーで移る）
// 表（行ごとに、列の選択肢から選ぶ）。1 つだけ／複数を選べる。
import type { MatrixQuestion } from '../../../shared';
import { titleIdOf } from './anchors';
import { type Cells, cellsOf } from './answer-values';
import { arrowNavigation } from './arrow-nav';
import type { QuestionViewProps } from './types';

export function MatrixView({ question: q, answer, actions }: QuestionViewProps<MatrixQuestion>) {
  const cells: Cells = cellsOf(answer?.value);

  const toggle = (rowId: string, columnId: string) => {
    const next: Record<string, string | number | readonly string[]> = { ...cells };
    if (q.multiple) {
      const current = cells[rowId];
      const chosen = typeof current === 'object' ? current : [];
      const toggled = chosen.includes(columnId) ? chosen.filter((id) => id !== columnId) : [...chosen, columnId];
      const ordered = q.columns.map((c) => c.id).filter((id) => toggled.includes(id));
      if (ordered.length > 0) next[rowId] = ordered;
      else delete next[rowId];
    } else {
      if (cells[rowId] === columnId) return;
      next[rowId] = columnId;
    }
    actions.setValue(Object.keys(next).length > 0 ? next : undefined);
  };

  return (
    <div className="matrix" role="group" aria-labelledby={titleIdOf(q.id)}>
      {q.rows.map((row) => {
        const value = cells[row.id];
        const chosen = new Set<string | number>(typeof value === 'object' ? value : value === undefined ? [] : [value]);
        return (
          <div key={row.id} className={`mx-row${chosen.size > 0 ? ' answered' : ''}`}>
            <div className="mx-label">
              {row.label}
              <span className="mx-done" aria-hidden="true">
                {chosen.size > 0 ? '✓' : ''}
              </span>
            </div>
            <div
              className="mx-pills"
              role={q.multiple ? 'group' : 'radiogroup'}
              aria-label={row.label}
              onKeyDown={arrowNavigation('button.pill')}
            >
              {q.columns.map((column) => {
                const on = chosen.has(column.id);
                return (
                  <button
                    key={column.id}
                    type="button"
                    className={`pill${on ? ' on' : ''}`}
                    role={q.multiple ? 'checkbox' : 'radio'}
                    aria-checked={on}
                    data-cid={column.id}
                    onClick={() => toggle(row.id, column.id)}
                  >
                    <span className="mk" aria-hidden="true" />
                    {column.label}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

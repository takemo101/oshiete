// matrix：行 × 選んだ列の表（広い画面は 2 列の表・狭い画面は、行ごとに積む）。
import type { ViewOf } from './view-props';

export function TableView({ view }: ViewOf<'table'>) {
  return (
    <table className="av-table">
      <thead className="sr-only">
        <tr>
          <th scope="col">行</th>
          <th scope="col">選んだ列（{view.columns.join('・')} から）</th>
        </tr>
      </thead>
      <tbody>
        {view.rows.map((row) => (
          <tr key={row.label}>
            <th scope="row">{row.label}</th>
            <td>
              {row.cells.length > 0 ? (
                <ul className="av-chips">
                  {row.cells.map((cell) => (
                    <li key={cell} className="av-chip">
                      {cell}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="av-none">未回答</span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ストアの `overlay`（確認・お知らせ・書き出し）と、画像・図の拡大表示（`ZoomHost`）を出す。

import { Md } from '../../markdown/Md';
import { ZoomHost } from '../../markdown/ZoomViewer';
import { useApp, useAppStore } from '../../store/context';
import { ExportPanel } from '../export/ExportPanel';
import { formatTime } from '../session/format-time';
import { Dialog } from './Dialog';

export function OverlayHost() {
  const store = useAppStore();
  const overlay = useApp((s) => s.overlay);
  const messages = useApp((s) => s.messages);
  const settle = (ok: boolean) => store.getState().settleOverlay(ok);
  return (
    <>
      {overlay?.kind === 'confirm' ? (
        <Dialog labelledBy="dlg-t" onClose={() => settle(false)}>
          <h2 id="dlg-t">{overlay.title}</h2>
          {overlay.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
          <div className="dlg-actions">
            <button type="button" className="btn ghost" onClick={() => settle(false)}>
              やめる
            </button>
            <button
              type="button"
              className={`btn ${overlay.danger ? 'danger' : 'primary'}`}
              onClick={() => settle(true)}
            >
              {overlay.okLabel ?? 'OK'}
            </button>
          </div>
        </Dialog>
      ) : null}
      {overlay?.kind === 'alert' ? (
        <Dialog labelledBy="dlg-t" onClose={() => settle(false)}>
          <h2 id="dlg-t">{overlay.title}</h2>
          {overlay.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
          <div className="dlg-actions">
            <button type="button" className="btn primary" onClick={() => settle(false)}>
              閉じる
            </button>
          </div>
        </Dialog>
      ) : null}
      {overlay?.kind === 'export' ? (
        <Dialog className="dlg wide" label="回答を書き出す" onClose={() => settle(false)}>
          <ExportPanel />
          <div className="dlg-actions">
            <button type="button" className="btn ghost" onClick={() => settle(false)}>
              閉じる
            </button>
          </div>
        </Dialog>
      ) : null}
      {overlay?.kind === 'conversation' ? (
        <Dialog className="dlg wide" labelledBy="dlg-t" onClose={() => settle(false)}>
          <h2 id="dlg-t">AI からのメッセージ</h2>
          {messages.length === 0 ? (
            <p>まだ、AI からのメッセージはありません。</p>
          ) : (
            <ol className="convo">
              {messages.map((m) => (
                <li key={m.id} data-unread={overlay.unread.includes(m.id) ? '' : undefined}>
                  <div className="convo-meta">
                    {overlay.unread.includes(m.id) ? <span className="tag ai">新着</span> : null}
                    {formatTime(m.at)}
                    {m.round > 0 ? `　第 ${m.round} 回の返事` : ''}
                  </div>
                  <Md src={m.body} />
                </li>
              ))}
            </ol>
          )}
          <div className="dlg-actions">
            <button type="button" className="btn primary" onClick={() => settle(false)}>
              閉じる
            </button>
          </div>
        </Dialog>
      ) : null}
      <ZoomHost />
    </>
  );
}

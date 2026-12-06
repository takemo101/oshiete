// 常時の警告（Fault の縮退）：自動保存が使えない・AI（ホスト型はサーバー）につながっていない。
import { useApp } from '../../store/context';
import { isCollaborative, isHost } from '../../store/derive';

export function Banners() {
  const writable = useApp((s) => s.storageWritable);
  const link = useApp((s) => s.link);
  const reachable = link?.reachable === true;
  const host = useApp(isHost);
  const collaborative = useApp(isCollaborative);
  return (
    <div className="banners">
      {!writable && !reachable ? (
        <div className="banner warn" role="alert">
          このブラウザでは自動保存が使えません。ページを閉じると回答が消えます。こまめに「途中保存」してください
        </div>
      ) : null}
      {link && !link.reachable ? (
        <div className="banner warn" role="status">
          {collaborative
            ? 'サーバーにつながっていません。入力は、この画面に残ります。つながると、自動で送ります（ほかの人の変更も、取り込みます）'
            : host
              ? 'サーバーにつながっていません。回答は、この画面に残りますが、まだ保存されていません。つながると、自動で保存します'
              : 'AI につながっていません。回答は、この画面に残りますが、AI には届きません'}
        </div>
      ) : null}
    </div>
  );
}

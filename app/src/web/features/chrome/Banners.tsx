// 常時の警告（Fault の縮退）：自動保存が使えない・AI につながっていない。
import { useApp } from '../../store/context';

export function Banners() {
  const writable = useApp((s) => s.storageWritable);
  const link = useApp((s) => s.link);
  const reachable = link?.reachable === true;
  return (
    <div className="banners">
      {!writable && !reachable ? (
        <div className="banner warn" role="alert">
          このブラウザでは自動保存が使えません。ページを閉じると回答が消えます。こまめに「途中保存」してください
        </div>
      ) : null}
      {link && !link.reachable ? (
        <div className="banner warn" role="status">
          AI につながっていません。回答は、この画面に残りますが、AI には届きません
        </div>
      ) : null}
    </div>
  );
}

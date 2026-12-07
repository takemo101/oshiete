// 作った直後に、1 回だけ出す API キー（秘密）：モーダル（parts/secret-modal.ts）の中身。招待の URL の 1 回表示と、同じ流儀：
// 秘密は、この関数の変数（`secret`）にだけ持ち、閉じたら捨てる。DOM には、見せている間だけ置く（属性・data-*・ハッシュ・保存先には、置かない）。
import type { ApiKey } from '../api';
import type { AdminContext } from '../context';
import { el, on } from '../element';
import { icon } from '../icons';
import { connectionExamples } from './connection-examples';
import { openSecretModal } from './secret-modal';

export interface IssuedKeySpec {
  readonly key: ApiKey;
  readonly secret: string;
  /** ダイアログを置く先 */
  readonly host: HTMLElement;
  /** 閉じたあとに、フォーカスを戻す先（作成のボタン） */
  readonly opener: () => HTMLElement | null | undefined;
  readonly onClose?: () => void;
}

export function openIssuedKey(spec: IssuedKeySpec, ctx: AdminContext): void {
  openSecretModal({
    heading: `API キー「${spec.key.name}」を作りました`,
    host: spec.host,
    opener: spec.opener,
    confirmText:
      '閉じると、この API キーは、二度と表示されません。コピーか保存は、お済みですか？ 忘れたときは、キーを作り直します。',
    onClose: spec.onClose,
    build: (handle) => {
      let secret: string | undefined = spec.secret;
      const status = el('p', { class: 'copy-status', role: 'status' });
      const input = el('input', {
        type: 'text',
        readonly: true,
        class: 'input copy-input',
        'aria-label': 'API キー（この 1 回だけ表示）',
        autocomplete: 'off',
      });
      input.value = spec.secret;
      handle.onDispose(() => {
        secret = undefined;
        input.value = '';
      });
      return [
        el(
          'p',
          { class: 'banner banner-warn', role: 'note' },
          icon('alert', 18),
          el(
            'span',
            { class: 'banner-body' },
            el('strong', {}, 'この API キーは、いま 1 回しか表示されません。閉じると、二度と表示されません。'),
            el(
              'span',
              {},
              'キーを知っている人は、あなたと同じ権限で、アンケートを操作できます。他の人に見えない安全な場所で扱ってください。',
            ),
          ),
        ),
        el(
          'div',
          { class: 'copy-row' },
          el('span', { class: 'field-label' }, 'API キー'),
          el(
            'div',
            { class: 'copy-line' },
            input,
            on(
              el('button', { type: 'button', class: 'btn outline' }, icon('copy', 16), 'キーをコピー'),
              'click',
              () => {
                const value = secret;
                if (value === undefined) return;
                input.select();
                void ctx.copyText(value).then((copied) => {
                  if (copied) handle.markDone();
                  status.textContent = copied
                    ? 'キーをコピーしました'
                    : 'コピーできませんでした。欄を選んで、手でコピーしてください';
                });
              },
            ),
            on(
              el('button', { type: 'button', class: 'btn outline' }, icon('download', 16), 'ファイルとして保存'),
              'click',
              () => {
                if (secret === undefined) return;
                ctx.saveText(`${spec.key.prefix}-api-key.txt`, `${secret}\n`);
                handle.markDone();
                status.textContent = '保存しました。安全な場所で扱ってください';
              },
            ),
          ),
          status,
        ),
        el('h4', {}, '接続の設定（このキーの例）'),
        el(
          'p',
          { class: 'muted' },
          '使うエージェントを選んで、設定します。キー入りの例は、いまだけ表示します。キーを設定ファイルに直接書くときは、そのファイルをコミットしないでください。',
        ),
        connectionExamples(ctx.mcpUrl, spec.secret, ctx, 'agent-issued'),
      ];
    },
  });
}

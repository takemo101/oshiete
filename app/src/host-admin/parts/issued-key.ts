// 作った直後に、1 回だけ出す API キー（秘密）：モーダル（parts/secret-modal.ts）の中身。招待の URL の 1 回表示と、同じ流儀：
// 秘密は、この関数の変数（`secret`）にだけ持ち、閉じたら捨てる。DOM には、見せている間だけ置く（属性・data-*・ハッシュ・保存先には、置かない）。
import type { ApiKey } from '../api/keys';
import type { AdminContext } from '../context';
import { el, on } from '../element';
import { icon } from '../icons';
import { connectionExamples } from './connection-examples';
import { secretField } from './secret-field';
import type { SecretSpec } from './secret-modal';

export interface IssuedKeyInput {
  readonly key: ApiKey;
  readonly secret: string;
}

export function issuedKeySecret(spec: IssuedKeyInput, ctx: AdminContext): SecretSpec {
  return {
    heading: `API キー「${spec.key.name}」を作りました`,
    confirmText:
      '閉じると、この API キーは、二度と表示されません。コピーか保存は、お済みですか？ 忘れたときは、キーを作り直します。',
    build: (handle) => {
      const field = secretField(
        {
          secret: spec.secret,
          ariaLabel: 'API キー（この 1 回だけ表示）',
          copyLabel: 'キーをコピー',
          copiedText: 'キーをコピーしました',
        },
        ctx,
        handle,
      );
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
            field.input,
            field.copyButton,
            on(
              el('button', { type: 'button', class: 'btn outline' }, icon('download', 16), 'ファイルとして保存'),
              'click',
              () => {
                const value = field.current();
                if (value === undefined) return;
                ctx.saveText(`${spec.key.prefix}-api-key.txt`, `${value}\n`);
                handle.markDone();
                field.status.textContent = '保存しました。安全な場所で扱ってください';
              },
            ),
          ),
          field.status,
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
  };
}

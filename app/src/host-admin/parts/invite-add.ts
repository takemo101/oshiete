// 招待者を追加するモーダルのフォーム → そのまま、URL の 1 回だけの表示に切り替わる。
// 名前の検査（貼った中の重複・招待済み・上限）は、その場で見せる（最後の判断は、サーバー）。
import type { AdminContext } from '../context';
import { el, on } from '../element';
import { deadlineField } from './deadline-field';
import { failureWithNames } from './failure-banner';
import { openFormModal } from './form-modal';
import { checkNames } from './invite-names';
import { issuedUrlsSecret } from './issued-urls';
import { MAX_NAME_LENGTH, nameProblem } from './name-rule';
import { showSecret } from './secret-modal';

function statusMessages(check: ReturnType<typeof checkNames>): readonly string[] {
  const out: string[] = [];
  if (check.repeated.length > 0) out.push(`貼った中で、重なっています：${check.repeated.join('、')}`);
  if (check.existing.length > 0) out.push(`すでに招待済みです：${check.existing.join('、')}`);
  if (check.invalid.length > 0) {
    out.push(
      `使えない名前があります：${check.invalid.map((n) => `${n === '' ? '（空）' : n}（${nameProblem(n) ?? ''}）`).join('、')}`,
    );
  }
  if (check.limit !== undefined) out.push(check.limit);
  return out;
}

export interface AddInvitesDeps {
  readonly ctx: AdminContext;
  readonly host: HTMLElement;
  readonly surveyId: string;
  /** いま招待済みの名前（重複の検査に使う。開くたび、最新を読む） */
  readonly existingNames: () => readonly string[];
  /** 閉じたあとに、フォーカスを戻す先 */
  readonly opener: () => HTMLElement | null | undefined;
  /** 追加できた（一覧を読み直す） */
  readonly onAdded: () => void;
}

export function openAddInvites(deps: AddInvitesDeps): void {
  const { ctx, host, surveyId } = deps;
  const names = el('textarea', {
    class: 'input names-input',
    rows: '6',
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: '山田 太郎\n佐藤 花子',
  });
  const check = el('div', { class: 'names-check', role: 'status', 'aria-live': 'polite' });
  const expiry = deadlineField(null, false, {
    label: 'この招待の期限（任意）',
    hint: '空なら、アンケートの期限に従います。過ぎると、その人は読むだけになります',
  });
  const submit = el('button', { type: 'submit', class: 'btn primary', disabled: true }, '招待者を追加');
  const current = (): ReturnType<typeof checkNames> => checkNames(names.value, deps.existingNames());
  const refreshCheck = (): void => {
    const result = current();
    const problems = statusMessages(result);
    check.replaceChildren(
      ...(result.names.length === 0
        ? []
        : problems.length === 0
          ? [el('p', { class: 'num' }, `${result.names.length} 人を追加します`)]
          : problems.map((m) => el('p', { class: 'check-problem' }, m))),
    );
    submit.disabled = !result.ok;
    submit.textContent = result.names.length > 0 ? `招待者を追加（${result.names.length} 人）` : '招待者を追加';
  };
  on(names, 'input', refreshCheck);
  openFormModal({
    heading: '招待者を追加',
    size: 'md',
    host,
    opener: deps.opener,
    fields: [
      el(
        'p',
        { class: 'muted' },
        `名前を、1 行に 1 人で貼ってください（1 人 ${MAX_NAME_LENGTH} 文字まで）。追加すると、専用の URL を、1 回だけ表示します。`,
      ),
      el('label', { class: 'field-label-block' }, '招待する人の名前（1 行に 1 人）', names),
      check,
      expiry.node,
    ],
    submit,
    dirty: () => names.value.trim() !== '',
    run: () => {
      const limit = expiry.read();
      return ctx.client.addInvites(surveyId, {
        names: current().names,
        ...(typeof limit === 'string' ? { expiresAt: limit } : {}),
      });
    },
    failure: failureWithNames,
    onSuccess: (added, modal) => {
      showSecret(
        modal,
        issuedUrlsSecret(
          { heading: `${added.length} 人の招待 URL を作りました`, items: added, filename: `${surveyId}-invites.tsv` },
          ctx,
        ),
      );
      deps.onAdded();
    },
    firstField: () => names,
  });
}

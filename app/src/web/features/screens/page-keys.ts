// キーボード（質問のページ）：Enter で次へ・数字キー（1〜9）でその番号の選択肢を選ぶ。入力欄の中では、数字は、文字として入る。
import { useEffect } from 'react';
import { useAppStore } from '../../store/context';
import { firstAnswerableOnPage } from '../../store/navigation';
import { isComposing, isTextual } from '../keys';
import type { PickRegistry } from '../question/pick-shortcuts';

const ENTER_IGNORED = new Set(['TEXTAREA', 'BUTTON', 'A', 'SELECT', 'SUMMARY']);
const DIGIT = /^[1-9]$/;

export function usePageKeys(registry: PickRegistry): void {
  const store = useAppStore();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isComposing(e) || e.altKey || e.ctrlKey || e.metaKey) return;
      const s = store.getState();
      if (s.screen !== 'page' || document.querySelector('dialog[open], .menu:not([hidden])')) return;
      const target = e.target;
      if (e.key === 'Enter' && !e.shiftKey) {
        if (
          target instanceof HTMLElement &&
          (ENTER_IGNORED.has(target.tagName) ||
            target.isContentEditable ||
            (target instanceof HTMLInputElement && target.type === 'file'))
        )
          return;
        e.preventDefault();
        s.next();
        return;
      }
      if (!DIGIT.test(e.key) || isTextual(target)) return;
      const framed = target instanceof Element ? target.closest<HTMLElement>('.q[data-qid]')?.dataset.qid : undefined;
      const onlyQuestion = s.survey.layout === 'question' ? firstAnswerableOnPage(s) : undefined;
      const id = framed ?? onlyQuestion;
      if (!id || !s.visible[id]) return;
      const pick = registry.get(id);
      if (!pick) return;
      e.preventDefault();
      pick(Number(e.key) - 1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [store, registry]);
}

// 画面の割り方（ページ）と通し番号。
import { isAnswerable } from './kinds';
import type { Page, Question, Section, Survey } from './types';

type Visible = Readonly<Record<string, boolean>>;

const pageOf = (sectionId: Section['id'], questions: readonly Question[]): Page => {
  const ids = questions.map((q) => q.id);
  return { key: ids.join(','), sectionId, questionIds: ids };
};

/**
 * layout に従った、画面の割り方。
 * - `question`：表示中の質問ごと。info は、次の質問のページに添える（最後の info は、単独のページ）。
 * - `section` / `all`：節ごと／全部で 1 ページ。条件で隠れた質問も含める（画面が、答えに応じて隠す）。表示中の質問が 1 つもないページは作らない。
 */
export function pagesOf(s: Survey, visible: Visible): Page[] {
  const anyVisible = (qs: readonly Question[]) => qs.some((q) => visible[q.id]);
  if (s.layout === 'all') {
    const first = s.sections[0];
    return first && anyVisible(s.questions) ? [pageOf(first.id, s.questions)] : [];
  }
  if (s.layout === 'section') {
    return s.sections.filter((sec) => anyVisible(sec.questions)).map((sec) => pageOf(sec.id, sec.questions));
  }
  const pages: Page[] = [];
  let pending: Question[] = [];
  let pendingSection: Section['id'] | undefined;
  for (const sec of s.sections) {
    for (const q of sec.questions) {
      if (!visible[q.id]) continue;
      if (!isAnswerable(q)) {
        pending.push(q);
        pendingSection = sec.id;
        continue;
      }
      pages.push(pageOf(sec.id, [...pending, q]));
      pending = [];
    }
  }
  if (pending.length && pendingSection) pages.push(pageOf(pendingSection, pending));
  return pages;
}

/** 表示中の質問の通し番号（1 から。info は数えない） */
export function questionNumbers(s: Survey, visible: Visible): Readonly<Record<string, number>> {
  const out: Record<string, number> = {};
  let n = 0;
  for (const q of s.questions) if (visible[q.id] && isAnswerable(q)) out[q.id] = ++n;
  return out;
}

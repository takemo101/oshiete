// 画面の流れ（導入 → ページ → 確認 → 完了／待機）と、ページの位置の計算。純粋な関数だけ。
import { isAnswerable, type Page, type Question, type QuestionId, type Survey } from '../../shared';

export type Screen = 'intro' | 'page' | 'review' | 'done' | 'wait';

export type Visible = Readonly<Record<string, boolean>>;

/**
 * 質問 `id` を含むページの添字。
 * その質問が（条件で）隠れていれば、定義の順で次に表示される質問のページ。なければ最後のページ。ページが 1 つもなければ -1。
 */
export function locatePage(pages: readonly Page[], survey: Survey, visible: Visible, id: QuestionId | null): number {
  if (pages.length === 0) return -1;
  if (id === null) return 0;
  const direct = pages.findIndex((p) => p.questionIds.some((q) => q === id));
  if (direct >= 0) return direct;
  const at = survey.questions.findIndex((q) => q.id === id);
  if (at >= 0) {
    for (const later of survey.questions.slice(at + 1)) {
      if (!visible[later.id]) continue;
      const i = pages.findIndex((p) => p.questionIds.some((q) => q === later.id));
      if (i >= 0) return i;
    }
  }
  return pages.length - 1;
}

/** 「いまのページ」を決める、状態の一部 */
interface PageContext {
  readonly pages: readonly Page[];
  readonly survey: Survey;
  readonly visible: Visible;
  readonly cur: QuestionId | null;
}

/** いま見ているページの添字（ページが 1 つもなければ -1）。購読は `useApp(currentPageIndex)` */
export const currentPageIndex = (s: PageContext): number => locatePage(s.pages, s.survey, s.visible, s.cur);

export const currentPage = (s: PageContext): Page | undefined => s.pages[currentPageIndex(s)];

/** ページの、表示中の、答えられる質問（説明を除く）の id */
function answerableIds(
  page: Page,
  s: { readonly visible: Visible; readonly questions: ReadonlyMap<string, Question> },
) {
  return page.questionIds.filter((id) => {
    const q = s.questions.get(id);
    return s.visible[id] && q !== undefined && isAnswerable(q);
  });
}

type QuestionsContext = PageContext & { readonly questions: ReadonlyMap<string, Question> };

/** いまのページの、答えられる最初の質問 */
export function firstAnswerableOnPage(s: QuestionsContext): QuestionId | undefined {
  const page = currentPage(s);
  return page ? answerableIds(page, s)[0] : undefined;
}

/** 左の一覧の「いま」：触れた質問（飛んだ・答えた）。なければ、このページの最初の質問。質問のページでなければ null */
export function currentQuestion(
  s: QuestionsContext & { readonly screen: Screen; readonly active: QuestionId | null },
): QuestionId | null {
  if (s.screen !== 'page') return null;
  const page = currentPage(s);
  if (!page) return null;
  const answerable = answerableIds(page, s);
  return answerable.find((id) => id === s.active) ?? answerable[0] ?? null;
}

/** 比べる画面（compare）を含むページか（本文を広げる） */
export function pageHasCompare(s: QuestionsContext & { readonly screen: Screen }): boolean {
  if (s.screen !== 'page') return false;
  return currentPage(s)?.questionIds.some((id) => s.visible[id] && s.questions.get(id)?.type === 'compare') ?? false;
}

/** ある節の、表示中の質問（info を除く）。左の「質問の一覧」の 1 グループ */
export interface OutlineGroup {
  readonly sectionId: string;
  readonly title: string;
  /** AI モードで、あとから足された節（`round` が 2 以上） */
  readonly addedByAi: boolean;
  readonly questions: readonly Question[];
}

export function outlineGroups(survey: Survey, visible: Visible): OutlineGroup[] {
  const groups: OutlineGroup[] = [];
  for (const section of survey.sections) {
    const questions = section.questions.filter((q) => isAnswerable(q) && visible[q.id]);
    if (questions.length === 0) continue;
    groups.push({ sectionId: section.id, title: section.title, addedByAi: (section.round ?? 1) > 1, questions });
  }
  return groups;
}

/** 定義の中の、いちばん新しい往復（round）の番号 */
export const latestRound = (survey: Survey): number => Math.max(1, ...survey.sections.map((s) => s.round ?? 1));

/** AI が足した節（新しい質問を持つ節、または、新しい往復の節）の、最初に表示される質問 */
export function firstNewQuestion(before: Survey, after: Survey, visible: Visible): QuestionId | null {
  const known = new Set(before.questions.map((q) => q.id));
  const newest = latestRound(after);
  const grew = newest > latestRound(before);
  for (const section of after.sections) {
    const fresh = section.questions.some((q) => !known.has(q.id));
    if (!(fresh || (grew && (section.round ?? 1) === newest))) continue;
    const first = section.questions.find((q) => visible[q.id]);
    if (first) return first.id;
  }
  return null;
}

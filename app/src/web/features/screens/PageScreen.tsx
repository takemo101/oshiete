// 質問のページ（layout：question＝1 問ずつ・section＝節ごと・all＝全部）。節の見出し（AI が足した節は印つき）と、質問のカード。
import { useMemo } from 'react';
import type { Question, Section } from '../../../shared';
import { Md } from '../../markdown/Md';
import { useApp } from '../../store/context';
import { currentPage } from '../../store/navigation';
import { QuestionCard } from '../question/QuestionCard';

interface Group {
  readonly section: Section;
  readonly questions: readonly Question[];
}

function SectionHead({ section }: { readonly section: Section }) {
  if (!section.title && !section.description) return null;
  const added = (section.round ?? 1) > 1;
  return (
    <div className={`sec-head${added ? ' is-new' : ''}`}>
      {added ? <span className="tag ai">AI からの追加の質問</span> : null}
      {section.title ? (
        <h2 className="sec-title" tabIndex={-1} data-focus="">
          {section.title}
        </h2>
      ) : null}
      {section.description ? <Md src={section.description} className="sec-desc" /> : null}
    </div>
  );
}

export function PageScreen() {
  const survey = useApp((s) => s.survey);
  const page = useApp(currentPage);
  const visible = useApp((s) => s.visible);
  const questions = useApp((s) => s.questions);
  const layout = survey.layout;

  const groups = useMemo<readonly Group[]>(() => {
    if (!page) return [];
    const out: { section: Section; questions: Question[] }[] = [];
    for (const id of page.questionIds) {
      const q = questions.get(id);
      if (!q || !visible[id]) continue;
      const section = survey.sections.find((s) => s.id === q.sectionId);
      if (!section) continue;
      const last = out.at(-1);
      if (last && last.section === section) last.questions.push(q);
      else out.push({ section, questions: [q] });
    }
    return out;
  }, [page, survey, visible, questions]);

  return (
    <div className={`page layout-${layout}`}>
      {groups.map(({ section, questions: inGroup }) => {
        // 1 問ずつの画面では、節の見出しは、その節の最初の質問のページだけ。ほかは、節の名前の小さな表示
        const firstVisible = section.questions.find((q) => visible[q.id]);
        const showHead =
          layout !== 'question' || (firstVisible !== undefined && inGroup.some((q) => q.id === firstVisible.id));
        const hasHead = showHead && Boolean(section.title || section.description);
        return (
          <div className="sec" data-sec={section.id} key={section.id}>
            {showHead ? <SectionHead section={section} /> : null}
            {!hasHead && layout === 'question' && section.title && survey.sections.length > 1 ? (
              <div className="crumb">{section.title}</div>
            ) : null}
            {inGroup.map((q) => (
              <QuestionCard key={q.id} question={q} />
            ))}
          </div>
        );
      })}
    </div>
  );
}

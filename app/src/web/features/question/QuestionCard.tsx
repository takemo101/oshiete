// biome-ignore-all lint/a11y/useSemanticElements: ラジオ・チェックの並びは、中に画像・説明を入れられる `button` ＋ ARIA の役割（role）で作る（標準の input では、見た目を作れない）
// 質問 1 つの枠：番号・題・必須/任意・説明・（種類ごとの本体）・わからない/答えたくない・補足・必須の警告。
// 本体は、種類の登録簿（registry.tsx）が決める。ここは、種類を知らない。
import { useEffect, useMemo, useRef } from 'react';
import { invalidOf, isAnswerable, problemOf, type Question, statusOf } from '../../../shared';
import { Md } from '../../markdown/Md';
import { useApp, useAppStore } from '../../store/context';
import { isCollaborative, isCommentOpen } from '../../store/derive';
import { EditingChip } from '../room/EditingChip';
import { RemoteNote } from '../room/RemoteNote';
import { useRoomFocus } from '../room/use-room-focus';
import { useLiveContext } from '../session/live-context';
import { cardIdOf, titleIdOf } from './anchors';
import { QuestionView } from './registry';
import { useAutoGrow } from './text';
import type { AnswerActions } from './types';
import { blankIsEmpty, useDraft } from './use-draft';

const PASS_BUTTONS = [
  { kind: 'unknown', label: 'わからない' },
  { kind: 'declined', label: '答えたくない' },
] as const;

function CommentBox({ question }: { readonly question: Question }) {
  const store = useAppStore();
  const comment = useApp((s) => s.sheet.answers[question.id]?.comment ?? '');
  const open = useApp((s) => isCommentOpen(s, question.id));
  const [draft, setDraft] = useDraft(comment, blankIsEmpty);
  const grow = useAutoGrow(draft);
  const focusNext = useRef(false);

  useEffect(() => {
    if (open && focusNext.current) grow.current?.focus();
    focusNext.current = false;
  }, [open, grow]);

  return (
    <>
      <button
        type="button"
        className="text-btn"
        aria-expanded={open}
        onClick={() => {
          focusNext.current = !open;
          store.getState().toggleComment(question.id);
        }}
      >
        {open ? '－ 補足を閉じる' : '＋ 補足を書く'}
      </button>
      <div className="comment" hidden={!open}>
        <textarea
          ref={grow}
          className="txt comment-in"
          rows={2}
          placeholder="補足があれば、書いてください"
          aria-label="補足"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            store.getState().patchAnswer(question.id, { comment: e.target.value });
          }}
        />
      </div>
    </>
  );
}

export function QuestionCard({ question }: { readonly question: Question }) {
  const store = useAppStore();
  const answer = useApp((s) => s.sheet.answers[question.id]);
  const visible = useApp((s) => s.visible[question.id] === true);
  const number = useApp((s) => s.numbers[question.id] ?? null);
  const error = useApp((s) => s.errors[question.id]);
  const commentsEnabled = useApp((s) => s.survey.comments);
  const live = useLiveContext();
  const collaborative = useApp(isCollaborative);
  const roomFocus = useRoomFocus(question.id);

  const actions = useMemo<AnswerActions>(
    () => ({
      setValue: (value) => store.getState().setValue(question.id, value),
      setOther: (text) => store.getState().setOther(question.id, text),
      patch: (patch) => store.getState().patchAnswer(question.id, patch),
    }),
    [store, question.id],
  );

  if (!visible) return null;
  const view = <QuestionView question={question} answer={answer} actions={actions} live={live} number={number} />;
  if (!isAnswerable(question)) return view;

  const titleId = titleIdOf(question.id);
  const showComment = commentsEnabled && question.comment;
  const hasExtras = question.allowPass || showComment;
  // 入力の形の誤りは、入力欄の下に、種類の部品が出す（ここでは出さない）。途中（まだ残りがある）は、答えた直後から、やわらかく出す
  const invalid = invalidOf(question, answer);
  const partial =
    !error && invalid === null && statusOf(question, answer) === 'partial' ? problemOf(question, answer) : null;
  const cls = ['q', `q-${question.type}`, error ? 'has-error' : '', answer?.pass ? 'is-pass' : '']
    .filter(Boolean)
    .join(' ');
  return (
    <section
      className={cls}
      id={cardIdOf(question.id)}
      data-qid={question.id}
      aria-labelledby={titleId}
      onFocus={roomFocus.onFocus}
      onBlur={roomFocus.onBlur}
    >
      <div className="q-head">
        <span className="q-no" aria-hidden="true">
          {number === null ? '' : `Q${number}`}
        </span>
        <Md inline as="h2" className="q-title" id={titleId} tabIndex={-1} src={question.title} />
        {question.required ? (
          <span className="req-mark">
            <span aria-hidden="true">*</span>
            <span className="sr-only">必須</span>
          </span>
        ) : null}
        {collaborative ? <EditingChip qid={question.id} /> : null}
      </div>
      {question.description ? <Md src={question.description} className="q-desc" /> : null}
      <div className="q-body">{view}</div>
      {collaborative ? <RemoteNote qid={question.id} /> : null}
      {partial ? (
        <p className="q-partial" role="status">
          {partial}
        </p>
      ) : null}
      {hasExtras ? (
        <div className="q-extra">
          {question.allowPass ? (
            <div className="passes" role="group" aria-label="答えられないとき">
              {PASS_BUTTONS.map(({ kind, label }) => (
                <button
                  key={kind}
                  type="button"
                  className="text-btn"
                  aria-pressed={answer?.pass === kind}
                  data-pass={kind}
                  onClick={() => store.getState().togglePass(question.id, kind)}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
          {showComment ? <CommentBox question={question} /> : null}
        </div>
      ) : null}
      {error && invalid === null ? (
        <p className="q-err" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}

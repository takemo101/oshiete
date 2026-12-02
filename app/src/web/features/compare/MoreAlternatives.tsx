// 「別の案を見たい」（AI モードだけ）：指示（任意）と数（1〜3）を送ると、AI が案を足す。届くまでは、スケルトンのカードを出す。
// 5 分たっても返事がなければ、「返事がありません」と、再送のボタン。
import { useEffect, useState } from 'react';
import type { CompareQuestion } from '../../../shared';
import { COMPARE_MAX_OPTIONS, MORE_COUNT_MAX, MORE_PROMPT_MAX } from '../../../shared';
import type { LiveContext } from '../question/types';

const REPLY_TIMEOUT_MS = 5 * 60 * 1000;
const UNSENT = 'AI への依頼を送れませんでした。つながっているか確かめて、もう一度押してください。';

/** 返事を待ち始めてから、5 分たったか（待ちが変わると、数え直す） */
function useReplyTimeout(waiting: object | null): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    if (!waiting) return;
    const timer = setTimeout(() => setLate(true), REPLY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [waiting]);
  return late;
}

/** AI の返事を待っている間の、案のカードの形（中身は、まだない） */
export function SkeletonCard() {
  return (
    <div className="cmp-card cmp-skel" aria-hidden="true">
      <div className="cmp-skel-line short" />
      <div className="cmp-skel-box" />
      <div className="cmp-skel-line" />
      <div className="cmp-skel-line short" />
    </div>
  );
}

export function MoreAlternatives({
  question,
  live,
}: {
  readonly question: CompareQuestion;
  readonly live: LiveContext;
}) {
  const [prompt, setPrompt] = useState('');
  const [count, setCount] = useState(1);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const pending = live.pendingMore;
  const mine = pending?.question === question.id ? pending : null;
  const late = useReplyTimeout(mine);

  const room = COMPARE_MAX_OPTIONS - question.options.length;
  const most = Math.min(MORE_COUNT_MAX, room);
  const n = Math.min(count, most);
  const busy = sending || pending !== null;

  const request = async (howMany: number) => {
    setError('');
    setSending(true);
    const sent = await live.requestMore(question.id, howMany, prompt.trim());
    if (!sent.ok) setError(UNSENT);
    setSending(false);
  };

  const titleId = `cmp-more-${question.id}`;
  return (
    <section className="cmp-more" aria-labelledby={titleId}>
      <h3 className="cmp-sub" id={titleId}>
        別の案を見たい
      </h3>
      {room <= 0 ? (
        <p className="hint">案が、上限（{COMPARE_MAX_OPTIONS} 案）に達しています。</p>
      ) : (
        <>
          <label className="field">
            <span className="field-l">AI への指示（任意）</span>
            <textarea
              className="txt cmp-more-in"
              rows={2}
              maxLength={MORE_PROMPT_MAX}
              value={prompt}
              placeholder="例）もっとシンプルに"
              onChange={(e) => setPrompt(e.target.value)}
            />
            <span className="count">
              {prompt.length} / {MORE_PROMPT_MAX}
            </span>
          </label>
          <div className="cmp-more-row">
            <label className="cmp-more-count">
              <span className="field-l">案の数</span>
              <select className="sel" value={n} onChange={(e) => setCount(Number(e.target.value))}>
                {Array.from({ length: most }, (_, i) => i + 1).map((k) => (
                  <option key={k} value={k}>
                    {k} 案
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => void request(n)}>
              {mine ? 'AI が案を作っています…' : '別の案を作ってもらう'}
            </button>
          </div>
        </>
      )}
      {pending && !mine ? (
        <p className="hint">ほかの質問の案を、AI が作っています。届いてから、もう一度押してください。</p>
      ) : null}
      {mine && !late ? (
        <p className="cmp-more-wait" role="status">
          AI が、{mine.count} 案を作っています。届くと、ここに増えます（このまま、ほかの案を見比べていて大丈夫です）。
        </p>
      ) : null}
      {mine && late ? (
        <div className="cmp-more-late" role="alert">
          <span>AI から返事がありません。</span>
          <button type="button" className="btn ghost sm" disabled={sending} onClick={() => void request(mine.count)}>
            もう一度、依頼する
          </button>
        </div>
      ) : null}
      {error ? (
        <p className="q-err" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}

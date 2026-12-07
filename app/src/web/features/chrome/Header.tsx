// ヘッダ（高さ 52px）：「質問の一覧」のボタン・題（1 行）・進み具合の文字・保存の状態（小さな点）・メニュー。進み具合のバーは、下の縁に張りつける。
import { useLayoutEffect, useRef } from 'react';
import { useApp } from '../../store/context';
import { deadlineLabel, editable, inviteeName, isAi, isCollaborative, isHost } from '../../store/derive';
import { PresenceButton } from '../room/PresenceButton';
import { MessageBell } from '../session/MessageBell';
import { SendToAiButton } from '../session/SendToAiButton';
import { ListIcon } from './icons';
import { Menu } from './Menu';
import { ThemeButton } from './ThemeButton';

const pad = (n: number): string => String(n).padStart(2, '0');

interface SaveStatus {
  readonly text: string;
  /** 保存できていない（文字で警告する） */
  readonly warn: boolean;
}

function saveStatus(writable: boolean, live: boolean, reachable: boolean, savedAt: Date | null): SaveStatus {
  if (!writable && !live) return { text: '自動保存なし', warn: true };
  if (!savedAt) return { text: '', warn: false };
  const where = live && reachable ? '保存しました' : 'ブラウザに保存しました';
  return { text: `${where} ${pad(savedAt.getHours())}:${pad(savedAt.getMinutes())}`, warn: false };
}

interface HeaderProps {
  readonly outlineExpanded: boolean;
  readonly onToggleOutline: () => void;
}

export function Header({ outlineExpanded, onToggleOutline }: HeaderProps) {
  const title = useApp((s) => s.survey.title);
  const screen = useApp((s) => s.screen);
  const progress = useApp((s) => s.progress);
  const writable = useApp((s) => s.storageWritable);
  const savedAt = useApp((s) => s.savedAt);
  const link = useApp((s) => s.link);
  const canEdit = useApp(editable);
  const ai = useApp(isAi);
  const host = useApp(isHost);
  const collaborative = useApp(isCollaborative);
  const deadline = useApp(deadlineLabel);
  const invitee = useApp(inviteeName);
  const header = useRef<HTMLElement>(null);

  // ヘッダの高さを CSS 変数に出す（左の一覧の位置・飛んだ質問の上の余白が、これに合わせる）
  useLayoutEffect(() => {
    const el = header.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const publish = () => document.documentElement.style.setProperty('--hd-h', `${el.offsetHeight}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const showProgress = screen === 'page' || screen === 'review';
  const ratio = progress.total ? progress.answered / progress.total : 0;
  const status = saveStatus(writable, link !== null, link?.reachable === true, savedAt);

  return (
    <header className="hd" ref={header}>
      <div className="hd-row">
        <button
          type="button"
          className="icon-btn outline-btn"
          aria-label="質問の一覧"
          title="質問の一覧"
          aria-expanded={outlineExpanded}
          aria-controls="outline"
          onClick={onToggleOutline}
        >
          <ListIcon />
        </button>
        <div className="hd-title">{title}</div>
        <div className="hd-right">
          <span className="prog-n" hidden={!showProgress}>
            <span className="prog-lead">回答 </span>
            {progress.answered} / {progress.total}
            <span className="prog-lead"> 問</span>
            {progress.partial > 0 ? <span className="prog-part">・途中 {progress.partial} 問</span> : null}
          </span>
          <span className="hd-recon" role="status" hidden={!link?.reconnecting}>
            再接続中…
          </span>
          {/* 保存の状態：小さな点と、ツールチップ（ホバー・フォーカス）。保存できないときだけ、文字で警告する */}
          <span
            className="hd-save"
            data-state={status.warn ? 'warn' : 'saved'}
            hidden={status.text === ''}
            tabIndex={status.warn ? undefined : 0}
          >
            <span className="hd-save-dot" aria-hidden="true" />
            <span className="hd-save-text">{status.text}</span>
          </span>
          {host ? (
            <div className="hd-host" data-state={canEdit ? 'open' : 'closed'}>
              {canEdit && collaborative ? (
                <PresenceButton />
              ) : canEdit && invitee !== null ? (
                // 記名：名前は、文字として出す。長ければ、省略表示（全文は title）
                <span className="hd-host-who" title={`${invitee}さんとして回答中`}>
                  <span className="hd-host-name">{invitee}</span>
                  <span className="hd-host-suffix">さんとして回答中</span>
                </span>
              ) : (
                <span>{canEdit ? '匿名で回答中' : '参照のみ'}</span>
              )}
              {canEdit && deadline ? <span className="hd-host-deadline">{deadline}</span> : null}
            </div>
          ) : null}
          {ai ? <MessageBell /> : null}
          {ai && canEdit ? <SendToAiButton /> : null}
          <ThemeButton />
          <Menu />
        </div>
      </div>
      <div
        className="hd-prog"
        hidden={!showProgress}
        role="progressbar"
        aria-label="回答の進み具合"
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.answered}
        aria-valuetext={`${progress.total} 問中 ${progress.answered} 問、回答済み${
          progress.partial > 0 ? `、途中 ${progress.partial} 問` : ''
        }`}
      >
        <i style={{ transform: `scaleX(${ratio})` }} />
      </div>
    </header>
  );
}

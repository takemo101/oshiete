// ヘッダの「メニュー」：書き出し・読み込み・回答の確認・最初からやり直す。外側のクリック・Esc で閉じる。
import { useEffect, useRef, useState } from 'react';
import {
  browserTheme,
  THEME_LABELS,
  THEME_MENU_LABEL,
  THEME_SAVE_FAULT_MESSAGE,
  THEMES,
  type Theme,
} from '../../../shared';
import { useThemeSetting } from '../../appearance';
import { definitionFileName, definitionText } from '../../definition';
import { useApp, useAppStore } from '../../store/context';
import { editable, isAi, isCollaborative } from '../../store/derive';
import { downloadText } from '../export/files';
import { usePickAnswersFile } from '../export/import-file';
import { confirmReset } from '../screens/confirm-reset';
import { MoreIcon } from './icons';

export function Menu() {
  const store = useAppStore();
  const screen = useApp((s) => s.screen);
  const ai = useApp(isAi);
  const canEdit = useApp(editable);
  const collaborative = useApp(isCollaborative); // 共同回答は、1 つの回答を、みんなで持つ：読み込み・やり直しは、出さない
  const pickFile = usePickAnswersFile();
  const theme = useThemeSetting();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  // 画面が変わったら、閉じる
  // biome-ignore lint/correctness/useExhaustiveDependencies: 画面の移動を合図に、閉じる
  useEffect(() => setOpen(false), [screen]);

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector('button')?.focus();
    const onPointer = (e: MouseEvent) => {
      if (!(e.target instanceof Node) || !wrap.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('click', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const item = (label: string, run: () => void, cls = '') => (
    <button
      type="button"
      role="menuitem"
      className={`menu-item ${cls}`}
      onClick={() => {
        // 閉じる項目にフォーカスが残らないよう、先にボタンへ戻す（開いた確認・書き出しを閉じたとき、ここに戻る）
        trigger.current?.focus();
        setOpen(false);
        run();
      }}
    >
      {label}
    </button>
  );
  const chooseTheme = (next: Theme) => {
    trigger.current?.focus();
    setOpen(false);
    const saved = browserTheme().set(next); // 保存できなくても、この画面では切り替わっている
    if (!saved.ok) store.getState().notify(THEME_SAVE_FAULT_MESSAGE);
  };
  return (
    <div className="menu-wrap" ref={wrap}>
      <button
        ref={trigger}
        type="button"
        className="icon-btn menu-btn"
        aria-label="メニュー"
        title="メニュー"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <MoreIcon />
      </button>
      <div className="menu" role="menu" hidden={!open} ref={menu}>
        {item('途中保存して書き出す', () => store.getState().openExport())}
        {canEdit && !collaborative ? item('ファイルから読み込む', pickFile) : null}
        {ai ? item('AI からのメッセージ', () => store.getState().openConversation()) : null}
        {item('回答の確認', () => {
          if (screen !== 'review') store.getState().goToReview();
        })}
        {item('アンケートの定義（.json）を書き出す', () => {
          const { survey } = store.getState();
          downloadText(definitionFileName(survey), definitionText(survey), 'application/json;charset=utf-8');
        })}
        <hr />
        {/* biome-ignore lint/a11y/useSemanticElements: role="menu" の中の、項目の組（fieldset は、menu の子にできない） */}
        <div role="group" aria-label={THEME_MENU_LABEL}>
          <div className="menu-label" aria-hidden="true">
            {THEME_MENU_LABEL}
          </div>
          {THEMES.map((t) => (
            <button
              key={t}
              type="button"
              role="menuitemradio"
              aria-checked={theme === t}
              className="menu-item menu-radio"
              onClick={() => chooseTheme(t)}
            >
              <span className="menu-check" aria-hidden="true">
                {theme === t ? '✓' : ''}
              </span>
              {THEME_LABELS[t]}
            </button>
          ))}
        </div>
        {canEdit && !collaborative ? (
          <>
            <hr />
            {item('最初からやり直す', () => void confirmReset(store), 'danger')}
          </>
        ) : null}
      </div>
    </div>
  );
}

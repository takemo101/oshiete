// ピンの「板」：1 つの compare 質問のピン付きコメントの状態（コメントモード・いま書いている（直している）ピン・光らせているピン）と、操作。
// カード側の表示も、拡大ビューアも、同じ板を使う（ピンは、同じ回答の `pins` に入る）。
// 回答の書き換えは、`actions.patch({ pins })` だけ（回答の規則は、shared の `withAnswer`）。
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { type CompareQuestion, invariant, type Pin } from '../../../shared';
import type { AnswerActions } from '../question/types';
import { appended, isFull, moved, PINS_MAX, type Position, reworded, type Spot, without } from './pins';

/** ピンを書いている場所：カードの上か、拡大ビューアの中か */
export type Surface = 'card' | 'viewer';

export type Editing =
  | { readonly kind: 'new'; readonly spot: Spot; readonly at: Position; readonly surface: Surface }
  | { readonly kind: 'existing'; readonly index: number; readonly surface: Surface };

export interface PinBoard {
  readonly question: CompareQuestion;
  readonly pins: readonly Pin[];
  /** 「コメントを付ける」：プレビューを押すと、ピンを立てる */
  readonly mode: boolean;
  readonly editing: Editing | null;
  /** 一覧から選ばれて、光っているピン（0 始まり） */
  readonly hot: number | null;
  /** 上限などの、短い知らせ */
  readonly notice: string;
  setMode(on: boolean): void;
  /** その位置に、新しいピンを立てて、コメントを書き始める */
  place(spot: Spot, at: Position, surface: Surface): void;
  /** 立っているピンの、コメントを直し始める */
  open(index: number, surface: Surface): void;
  /** 書いている文字を、板に知らせる（別の操作に移るとき、書きかけを確定する・捨てるため） */
  track(text: string): void;
  /** 確定する。空のまま確定したら、ピンを捨てる */
  commit(text: string): void;
  /** 取り消す（書き始める前の状態に戻す） */
  cancel(): void;
  remove(index: number): void;
  move(index: number, to: Position): void;
  flash(index: number): void;
  /** 書きかけを、確定する（空なら捨てる） */
  settle(): void;
}

const FLASH_MS = 1800;

const Context = createContext<PinBoard | null>(null);

export const PinBoardProvider = ({ board, children }: { readonly board: PinBoard; readonly children: ReactNode }) => (
  <Context.Provider value={board}>{children}</Context.Provider>
);

export function usePinBoard(): PinBoard {
  const board = useContext(Context);
  invariant(board, 'PinBoardProvider の外で、ピンを使っています');
  return board;
}

export function useCreatePinBoard(
  question: CompareQuestion,
  pins: readonly Pin[],
  actions: Pick<AnswerActions, 'patch'>,
): PinBoard {
  const [mode, setMode] = useState(false);
  const [editing, setEditingState] = useState<Editing | null>(null);
  const [hot, setHot] = useState<number | null>(null);
  const [notice, setNotice] = useState('');

  // 操作は、同じ瞬間に続けて起きうる（書きかけを確定してから、次のピンを立てる）。最新の値は、ref で持つ
  const pinsRef = useRef(pins);
  pinsRef.current = pins;
  const editingRef = useRef<Editing | null>(null);
  const textRef = useRef('');
  const { patch } = actions;

  const ops = useMemo(() => {
    const setEditing = (next: Editing | null) => {
      editingRef.current = next;
      setEditingState(next);
    };
    const write = (next: readonly Pin[]) => {
      pinsRef.current = next;
      patch({ pins: next });
    };
    const finish = (editing: Editing, raw: string) => {
      const text = raw.trim();
      setEditing(null);
      if (editing.kind === 'new') {
        if (text)
          write(appended(pinsRef.current, { opt: editing.spot.opt, block: editing.spot.block, ...editing.at, text }));
      } else write(text ? reworded(pinsRef.current, editing.index, text) : without(pinsRef.current, editing.index));
    };
    const settle = () => {
      const editing = editingRef.current;
      if (editing) finish(editing, textRef.current);
    };
    return {
      setMode,
      settle,
      place(spot: Spot, at: Position, surface: Surface) {
        settle();
        if (isFull(pinsRef.current)) {
          setNotice(`ピンは ${PINS_MAX} 個までです。いらないピンを削除してください`);
          return;
        }
        setNotice('');
        textRef.current = '';
        setEditing({ kind: 'new', spot, at, surface });
      },
      open(index: number, surface: Surface) {
        const target = pinsRef.current[index];
        if (!target) return;
        settle();
        const at = pinsRef.current.indexOf(target); // 書きかけの確定で、番号がずれたかもしれない
        if (at < 0) return;
        setNotice('');
        textRef.current = target.text;
        setEditing({ kind: 'existing', index: at, surface });
      },
      track(text: string) {
        textRef.current = text;
      },
      commit(text: string) {
        const editing = editingRef.current;
        if (editing) finish(editing, text);
      },
      cancel() {
        setEditing(null);
      },
      remove(index: number) {
        setEditing(null);
        write(without(pinsRef.current, index));
      },
      move(index: number, to: Position) {
        write(moved(pinsRef.current, index, to));
      },
      flash: setHot,
    };
  }, [patch]);

  // 質問を離れるとき（次のページ・拡大ビューアを閉じる）、書きかけを失わない
  const settle = useRef(ops.settle);
  settle.current = ops.settle;
  useEffect(() => () => settle.current(), []);

  useEffect(() => {
    if (hot === null) return;
    const timer = setTimeout(() => setHot(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [hot]);

  return useMemo(
    () => ({ question, pins, mode, editing, hot, notice, ...ops }),
    [question, pins, mode, editing, hot, notice, ops],
  );
}

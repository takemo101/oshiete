// 入力の形の誤り（メールの形になっていない・範囲外など）を、入力欄の下に出す。
// 入力しながらは出さず、入力欄を離れたとき（blur）か、「次へ」で警告になったときから出す。直したら消える。
import { type ReactNode, useState } from 'react';
import { invalidOf, type Question } from '../../../shared';
import { useApp } from '../../store/context';
import { titleIdOf } from './anchors';
import type { QuestionViewProps } from './types';

export interface InvalidNote {
  /** 入力欄（`input`・`textarea`）に渡す */
  readonly inputProps: {
    readonly onBlur: () => void;
    readonly 'aria-invalid': true | undefined;
    readonly 'aria-describedby': string | undefined;
  };
  /** 入力欄の下に置く（誤りを出さないときは null） */
  readonly note: ReactNode;
}

export function useInvalidNote(question: Question, answer: QuestionViewProps['answer']): InvalidNote {
  const [left, setLeft] = useState(false);
  const warned = useApp((s) => s.errors[question.id] !== undefined);
  const reason = invalidOf(question, answer);
  const shown = reason !== null && (left || warned) ? reason : null;
  const id = `${titleIdOf(question.id)}-invalid`;
  return {
    inputProps: {
      onBlur: () => setLeft(true),
      'aria-invalid': shown === null ? undefined : true,
      'aria-describedby': shown === null ? undefined : id,
    },
    note:
      shown === null ? null : (
        <p id={id} className="q-err" role="alert">
          {shown}
        </p>
      ),
  };
}

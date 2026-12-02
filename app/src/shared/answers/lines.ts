// 回答ファイル（.md）の行を作る、小さな部品（種類ごとのファイルが共有する）。

import type { Option } from '../survey/types';
import type { AnswerEntry } from './types';

/** 表のセル用（`|` と改行をつぶす） */
export const mdCell = (s: string): string => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');

/** 引用の行 */
export const quote = (s: string): string[] => s.split('\n').map((x) => `> ${x}`);

/** 回答の文字（text）を、太字の行にする */
export const boldLines = (e: AnswerEntry): string[] => (e.text ?? '').split('\n').map((x) => `**${x}**`);

export const labelOf = (list: readonly Option[], id: string): string => list.find((o) => o.id === id)?.label ?? id;

/** 選択肢のチェックリスト行（選んだものは `- [x] **ラベル**`） */
export const checkLine = (on: boolean, label: string): string => `- [${on ? 'x' : ' '}] ${on ? `**${label}**` : label}`;

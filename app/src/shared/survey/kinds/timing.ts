// 質問文（description）を読む時間。答える質問の所要時間の見込みに足す。
import type { QuestionBase } from '../types';

export const readingSeconds = (q: QuestionBase): number => Math.min(60, Math.ceil(q.description.length / 20));

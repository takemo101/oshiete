import { quote } from '../../answers/lines';
import type { Answer } from '../../answers/types';
import { isString, pick } from '../../json';
import { IssueCollector } from '../issues';
import type { TextQuestion } from '../types';
import { integerField, stringField } from './fields';
import { hasValue, NO_EXTRAS, type QuestionKind } from './kind';
import { readingSeconds } from './timing';

const INPUT_TYPES = ['text', 'email', 'tel', 'url'] as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TEL_CHARS = /^[+\d\-()\s]+$/;
const TEL_MIN_DIGITS = 7;

/** 入力の形（`inputType`）ごとの、検査と、誤りのときの文 */
interface Format {
  fits(text: string): boolean;
  readonly message: string;
}

const isHttpUrl = (text: string): boolean => {
  if (!URL.canParse(text)) return false;
  const { protocol } = new URL(text);
  return protocol === 'http:' || protocol === 'https:';
};

const FORMATS: Readonly<Partial<Record<(typeof INPUT_TYPES)[number], Format>>> = {
  email: { fits: (t) => EMAIL.test(t), message: 'メールアドレスの形式（例：name@example.com）で入力してください' },
  tel: {
    fits: (t) => TEL_CHARS.test(t) && t.replace(/\D/g, '').length >= TEL_MIN_DIGITS,
    message: '電話番号の形式（数字 7 桁以上。例：03-1234-5678）で入力してください',
  },
  url: {
    fits: isHttpUrl,
    message: 'URL の形式（http:// または https:// で始まる。例：https://example.com）で入力してください',
  },
};

function invalidReason(q: TextQuestion, a: Answer | undefined): string | null {
  const v = a?.value;
  const format = q.inputType ? FORMATS[q.inputType] : undefined;
  if (!format || !isString(v)) return null;
  const text = v.trim();
  return text === '' || format.fits(text) ? null : format.message;
}

export const textKind: QuestionKind<TextQuestion> = {
  answerable: true,
  recommendable: false,
  commentByDefault: false,

  parse(raw, common, at, warnings) {
    const e = new IssueCollector(warnings);
    const maxLength = integerField(raw, 'maxLength', at, e);
    const minLength = integerField(raw, 'minLength', at, e);
    const inputType = pick(raw.inputType, INPUT_TYPES);
    if (raw.inputType !== undefined && raw.inputType !== null && inputType === undefined) {
      e.error(`${at}.inputType`, 'text / email / tel / url');
    }
    return e.finish<TextQuestion>(() => ({
      ...common,
      type: 'text',
      multiline: raw.multiline === true,
      maxLength,
      minLength,
      placeholder: stringField(raw.placeholder),
      inputType,
    }));
  },

  stateOf(q, a) {
    const v = a?.value;
    if (!isString(v) || !v.trim()) return 'empty';
    if (invalidReason(q, a) !== null) return 'partial';
    return q.minLength && v.trim().length < q.minLength ? 'partial' : 'complete';
  },
  invalidReason,
  reasonOf: (q, a) => invalidReason(q, a) ?? `${q.minLength} 字以上で書いてください`,
  textOf: (_q, a) => String(a?.value ?? '').trim(),
  clean: (_q, a) => String(a.value ?? '').trim(),
  fits: (_q, value) => isString(value),
  extras: () => NO_EXTRAS,
  markdown(q, e) {
    if (e.status !== 'answered' && e.status !== 'partial') return null;
    const text = e.text ?? '';
    return text.includes('\n') || q.multiline ? quote(text) : [`**${text}**`];
  },
  view: (_q, e) => (hasValue(e) && e.text ? { kind: 'quote', text: e.text } : null),
  seconds: (q) => (q.multiline ? 120 : 40) + readingSeconds(q),
};

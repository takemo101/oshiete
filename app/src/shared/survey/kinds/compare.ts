// compare（デザイン・案の比較）。single の分岐にはしない（プレビュー・ピン・案ごとの意見を持つ。docs/design-principles.md の 6）。

import { checkLine, labelOf } from '../../answers/lines';
import type { Answer, AnswerEntry, Pin } from '../../answers/types';
import { toPercent } from '../../ids';
import { asList, isString, pick } from '../../json';
import { IssueCollector } from '../issues';
import { parsePreview, pinWhere } from '../preview';
import type { CompareQuestion, Option } from '../types';
import { type EntryExtras, hasValue, type QuestionKind } from './kind';
import { optionIds, parseOptions, parseRecommendation } from './options';

/** 案の数（最小・最大） */
export const COMPARE_OPTIONS = [2, 8] as const;
export const COMPARE_MAX_OPTIONS = COMPARE_OPTIONS[1];
/** ピンの上限（1 つの質問あたり） */
export const PINS_MAX = 50;
const COLUMNS = [1, 2, 3, 4] as const;

const chosenOf = (q: CompareQuestion, v: unknown): readonly string[] => {
  const ids = optionIds(q.options);
  return (asList(v) ?? [v]).filter(isString).filter((x) => ids.has(x));
};

/** 位置と文を持つ、ピンの入力（画面から来た値も、回答ファイルから来た値も） */
interface PinInput {
  readonly opt: string;
  readonly block: number;
  readonly x: number;
  readonly y: number;
  readonly text: string;
}

/**
 * 案ごとの意見とピンを、定義に合うものだけにする（PUT state・回答ファイルの取り込み・書き出しが、すべてこれを通る）。
 * 意見：定義にある案だけ・前後の空白を除き、空は落とす。ピン：定義にある案の、ある画像（block）だけ・文は前後の空白を除き、空は落とす・50 個まで。
 * 残らないものは、キーごと省く。
 */
export function fitOpinions(
  q: CompareQuestion,
  notes: Readonly<Record<string, string>> | undefined,
  pins: readonly PinInput[] | undefined,
): Pick<Answer, 'notes' | 'pins'> {
  const kept: Record<string, string> = {};
  for (const o of q.options) {
    const text = notes !== undefined && Object.hasOwn(notes, o.id) ? notes[o.id]?.trim() : undefined;
    if (text) kept[o.id] = text;
  }
  const options = new Map(q.options.map((o): [string, Option] => [o.id, o]));
  const fitted: Pin[] = [];
  for (const p of pins ?? []) {
    if (fitted.length >= PINS_MAX) break;
    const option = options.get(p.opt);
    const text = p.text.trim();
    if (option === undefined || !text || p.block < 0 || p.block >= (option.preview?.length ?? 0)) continue;
    fitted.push({ opt: option.id, block: p.block, x: toPercent(p.x), y: toPercent(p.y), text });
  }
  return {
    ...(Object.keys(kept).length > 0 ? { notes: kept } : {}),
    ...(fitted.length > 0 ? { pins: fitted } : {}),
  };
}

/** 回答ファイルに書く、案ごとの意見とピン（`where` つき） */
const extrasOf = (q: CompareQuestion, a: Answer | undefined): EntryExtras => {
  if (!a) return {};
  const { notes, pins } = fitOpinions(q, a.notes, a.pins);
  return { notes, pins: pins?.map((p) => ({ ...p, where: pinWhere(q, p) })) };
};

export const compareKind: QuestionKind<CompareQuestion> = {
  answerable: true,
  recommendable: true,
  commentByDefault: false,

  parse(raw, common, at, warnings) {
    const e = new IssueCollector(warnings);
    const options = parseOptions(raw.options, at, 'options', COMPARE_OPTIONS, e, (o, p) => ({
      preview: parsePreview(o.preview, `${p}.preview`, e),
    }));
    const pickMode = pick(raw.pick, ['one', 'multi'] as const);
    if (raw.pick !== undefined && raw.pick !== null && !pickMode) e.error(`${at}.pick`, 'one / multi');
    const columns = pick(raw.columns, COLUMNS);
    if (raw.columns !== undefined && raw.columns !== null && columns === undefined)
      e.error(`${at}.columns`, '1〜4 の整数');
    const recommendation = parseRecommendation(raw, options, at, e);
    return e.finish<CompareQuestion>(() => ({
      ...common,
      type: 'compare',
      options,
      pick: pickMode ?? 'one',
      columns: columns ?? null,
      allowMore: raw.allowMore !== false,
      ...recommendation,
    }));
  },

  stateOf(q, a): 'empty' | 'complete' {
    const v = a?.value;
    if (q.pick === 'multi') return Array.isArray(v) && chosenOf(q, v).length ? 'complete' : 'empty';
    return isString(v) && optionIds(q.options).has(v) ? 'complete' : 'empty';
  },
  reasonOf: () => '入力が途中です',
  textOf: (q, a) =>
    chosenOf(q, a?.value)
      .map((x) => labelOf(q.options, x))
      .join('、'),
  clean: (q, a) => (q.pick === 'multi' ? chosenOf(q, a.value) : (a.value ?? '')),
  fits: (q, value) =>
    q.pick === 'multi'
      ? Array.isArray(value) && value.every((x) => optionIds(q.options).has(x))
      : isString(value) && optionIds(q.options).has(value),
  extras: extrasOf,
  markdown(q, e: AnswerEntry) {
    const isAnswered = e.status === 'answered' || e.status === 'partial';
    if (!isAnswered && !e.notes && !e.pins) return null;
    const chosen = new Set<unknown>(
      Array.isArray(e.value) ? e.value : e.value === undefined || e.value === null ? [] : [e.value],
    );
    const lines: string[] = [];
    for (const o of q.options) {
      lines.push(checkLine(chosen.has(o.id), o.label));
      const note = e.notes?.[o.id];
      if (note) lines.push(`  - 意見：${note.replace(/\n/g, ' ')}`);
    }
    if (e.pins?.length) {
      lines.push('', '**ピン付きコメント**（プレビューの位置は、左上を 0%・右下を 100% とした割合）', '');
      e.pins.forEach((p, i) => {
        lines.push(`${i + 1}. 【${pinWhere(q, p)}（左から ${p.x}%・上から ${p.y}%）】${p.text.replace(/\n/g, ' ')}`);
      });
    }
    return lines;
  },
  view(q, e) {
    const chosen = hasValue(e) ? chosenOf(q, e.value).map((id) => labelOf(q.options, id)) : [];
    const opinions = q.options.flatMap((o) =>
      e.notes?.[o.id] ? [{ option: o.label, text: e.notes[o.id] ?? '' }] : [],
    );
    const pins = (e.pins ?? []).map((p) => ({ where: pinWhere(q, p), text: p.text, x: p.x, y: p.y }));
    if (chosen.length === 0 && opinions.length === 0 && pins.length === 0) return null;
    return { kind: 'compare', chosen, opinions, pins };
  },
  seconds: (q) => 45 + Math.min(60, Math.ceil(q.description.length / 20)),
};

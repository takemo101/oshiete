// 定義の検査で見つけた問題。1 つの定義の、すべての問題を一度に返すために、集める（最初の 1 つで止めない）。
import { fail, ok, type Result } from '../result';
import type { SurveyIssue } from './types';

/** 警告の出し先（質問の検査が、全体の警告の一覧へ足す） */
export interface WarningSink {
  warn(path: string, message: string): void;
}

export class IssueCollector implements WarningSink {
  readonly errors: SurveyIssue[] = [];
  readonly warnings: SurveyIssue[] = [];
  private readonly outer: WarningSink | undefined;

  constructor(outer?: WarningSink) {
    this.outer = outer;
  }

  error(path: string, message: string): void {
    this.errors.push({ path, message });
  }

  warn(path: string, message: string): void {
    if (this.outer) this.outer.warn(path, message);
    else this.warnings.push({ path, message });
  }

  get failed(): boolean {
    return this.errors.length > 0;
  }

  /** 問題がなければ、値を作って返す。あれば、集めた問題をすべて返す */
  finish<T>(build: () => T): Result<T, SurveyIssue> {
    return this.errors.length > 0 ? fail(...this.errors) : ok(build());
  }
}

/** 画面・CLI に出す 1 行（`path: 内容`。path が空なら内容だけ） */
export const formatIssue = (i: SurveyIssue): string => (i.path ? `${i.path}: ${i.message}` : i.message);

// インメモリの `HostRepository`（テスト・`host dev` の試作）。
import type { SurveyId } from '../ids';
import type { Pid } from './ids';
import type { AttemptLog, HostRepository, RespondentCounts } from './ports';
import type { StoredResponse, StoredSurvey } from './types';

/** `putResponse` の規則（startedAt・提出済みの印を残す）。アダプタが、同じ規則で書く */
export function mergeResponse(existing: StoredResponse | undefined, next: StoredResponse): StoredResponse {
  return {
    ...next,
    startedAt: existing?.startedAt ?? next.startedAt,
    submittedAt: next.submittedAt ?? existing?.submittedAt ?? null,
  };
}

export const countOf = (responses: readonly StoredResponse[]): RespondentCounts => {
  const submitted = responses.filter((r) => r.submittedAt !== null).length;
  return { total: responses.length, submitted, partial: responses.length - submitted };
};

export class InMemoryAttemptLog implements AttemptLog {
  private readonly log = new Map<string, number[]>();

  async count(key: string, sinceMs: number): Promise<number> {
    return (this.log.get(key) ?? []).filter((at) => at > sinceMs).length;
  }

  async record(key: string, atMs: number): Promise<void> {
    this.log.set(key, [...(this.log.get(key) ?? []), atMs]);
  }
}

export class InMemoryHostRepository implements HostRepository {
  private readonly surveys = new Map<SurveyId, StoredSurvey>();
  private readonly responses = new Map<SurveyId, Map<Pid, StoredResponse>>();
  readonly attempts = new InMemoryAttemptLog();

  async getSurvey(id: SurveyId): Promise<StoredSurvey | undefined> {
    return this.surveys.get(id);
  }

  async listSurveys(): Promise<readonly StoredSurvey[]> {
    return [...this.surveys.values()].sort(
      (a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
    );
  }

  async putSurvey(s: StoredSurvey): Promise<void> {
    this.surveys.set(s.id, s);
  }

  async deleteSurvey(id: SurveyId): Promise<void> {
    this.surveys.delete(id);
    this.responses.delete(id);
  }

  async getResponse(id: SurveyId, pid: Pid): Promise<StoredResponse | undefined> {
    return this.responses.get(id)?.get(pid);
  }

  async putResponse(r: StoredResponse): Promise<void> {
    const of = this.responses.get(r.surveyId) ?? new Map<Pid, StoredResponse>();
    of.set(r.pid, mergeResponse(of.get(r.pid), r));
    this.responses.set(r.surveyId, of);
  }

  async listResponses(id: SurveyId): Promise<readonly StoredResponse[]> {
    return [...(this.responses.get(id)?.values() ?? [])].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  }

  async countResponses(id: SurveyId): Promise<RespondentCounts> {
    return countOf(await this.listResponses(id));
  }

  async deleteResponse(id: SurveyId, pid: Pid): Promise<void> {
    this.responses.get(id)?.delete(pid);
  }
}

// インメモリの `HostRepository`（テスト・`host dev` の試作）。
import type { SurveyId } from '../ids';
import type { ApiKeyId } from './ids';
import { type InviteId, type Pid, pidOfInvite } from './ids';
import type { AttemptLog, HostRepository, RespondentCounts } from './ports';
import type { ResponseMark, StoredApiKey, StoredInvite, StoredResponse, StoredSurvey } from './types';

/** `putResponse` の規則（startedAt・提出済みの印を残す）。アダプタが、同じ規則で書く */
export function mergeResponse(existing: StoredResponse | undefined, next: StoredResponse): StoredResponse {
  return {
    ...next,
    startedAt: existing?.startedAt ?? next.startedAt,
    submittedAt: next.submittedAt ?? existing?.submittedAt ?? null,
  };
}

/** 開いた記録（初めて・最後・回数）。アダプタが、同じ規則で書く */
export const openedAt = (invite: StoredInvite, at: string): StoredInvite => ({
  ...invite,
  firstOpenedAt: invite.firstOpenedAt ?? at,
  lastOpenedAt: at,
  openCount: invite.openCount + 1,
});

/** 招待者の追加・変更が、一意の制約（アンケートの中の名前・token のハッシュ）に触れるか */
export function inviteConflicts(all: readonly StoredInvite[], next: readonly StoredInvite[]): boolean {
  const names = new Set<string>();
  const hashes = new Set<string>();
  const skip = new Set(next.map((n) => n.id));
  for (const i of all) {
    if (skip.has(i.id)) continue;
    names.add(`${i.surveyId}\u0000${i.name}`);
    hashes.add(i.tokenHash);
  }
  for (const n of next) {
    const name = `${n.surveyId}\u0000${n.name}`;
    if (names.has(name) || hashes.has(n.tokenHash)) return true;
    names.add(name);
    hashes.add(n.tokenHash);
  }
  return false;
}

export const marksOf = (responses: readonly StoredResponse[]): readonly ResponseMark[] =>
  responses.map((r) => ({ pid: r.pid, startedAt: r.startedAt, submittedAt: r.submittedAt }));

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
  private readonly invites = new Map<InviteId, StoredInvite>();
  private readonly apiKeys = new Map<ApiKeyId, StoredApiKey>();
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
    for (const i of this.invites.values()) if (i.surveyId === id) this.invites.delete(i.id);
  }

  async getResponse(id: SurveyId, pid: Pid): Promise<StoredResponse | undefined> {
    return this.responses.get(id)?.get(pid);
  }

  async putResponse(r: StoredResponse): Promise<void> {
    const of = this.responses.get(r.surveyId) ?? new Map<Pid, StoredResponse>();
    of.set(r.pid, mergeResponse(of.get(r.pid), r));
    this.responses.set(r.surveyId, of);
  }

  async putResponses(list: readonly StoredResponse[]): Promise<void> {
    for (const r of list) await this.putResponse(r);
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

  async listResponseMarks(id: SurveyId): Promise<readonly ResponseMark[]> {
    return marksOf(await this.listResponses(id));
  }

  async listInvites(id: SurveyId): Promise<readonly StoredInvite[]> {
    return [...this.invites.values()]
      .filter((i) => i.surveyId === id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)); // 同時刻は、足した順（安定ソート）
  }

  async getInvite(id: SurveyId, invite: InviteId): Promise<StoredInvite | undefined> {
    const found = this.invites.get(invite);
    return found?.surveyId === id ? found : undefined;
  }

  async findInviteByTokenHash(tokenHash: string): Promise<StoredInvite | undefined> {
    return [...this.invites.values()].find((i) => i.tokenHash === tokenHash);
  }

  async addInvites(invites: readonly StoredInvite[]): Promise<boolean> {
    if (inviteConflicts([...this.invites.values()], invites)) return false;
    for (const i of invites) this.invites.set(i.id, i);
    return true;
  }

  async updateInvite(invite: StoredInvite): Promise<boolean> {
    if (inviteConflicts([...this.invites.values()], [invite])) return false;
    this.invites.set(invite.id, invite);
    return true;
  }

  async recordInviteOpen(id: SurveyId, invite: InviteId, at: string): Promise<void> {
    const found = await this.getInvite(id, invite);
    if (found !== undefined) this.invites.set(invite, openedAt(found, at));
  }

  async deleteInvite(id: SurveyId, invite: InviteId): Promise<void> {
    if ((await this.getInvite(id, invite)) === undefined) return;
    this.invites.delete(invite);
    this.responses.get(id)?.delete(pidOfInvite(invite));
  }

  async listApiKeys(): Promise<readonly StoredApiKey[]> {
    return [...this.apiKeys.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)); // 同時刻は、足した順
  }

  async findApiKeyByHash(keyHash: string): Promise<StoredApiKey | undefined> {
    return [...this.apiKeys.values()].find((k) => k.keyHash === keyHash);
  }

  async addApiKey(key: StoredApiKey): Promise<boolean> {
    if ([...this.apiKeys.values()].some((k) => k.keyHash === key.keyHash)) return false;
    this.apiKeys.set(key.id, key);
    return true;
  }

  async deleteApiKey(id: ApiKeyId): Promise<boolean> {
    return this.apiKeys.delete(id);
  }

  async touchApiKey(id: ApiKeyId, at: string): Promise<void> {
    const found = this.apiKeys.get(id);
    if (found !== undefined) this.apiKeys.set(id, { ...found, lastUsedAt: at });
  }
}

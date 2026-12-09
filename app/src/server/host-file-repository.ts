// ホスト型の保存先（Node の開発用）：ファイルに JSON で保存する `HostRepository`。`oshiete host dev` が使う。
//   <dir>/surveys/<id>.json                アンケートの行（shared/host/records.ts の形）
//   <dir>/responses/<id>/<pid>.json        回答の行（招待のアンケートでは、pid は招待者の ID）
//   <dir>/invites/<id>.json                招待者の行の配列（token は、ハッシュだけ）
//   <dir>/api-keys.json                    API キーの行の配列（秘密は、ハッシュだけ）
// 総当たり対策の記録は、メモリだけ（再起動で消える。開発用）。同期の I/O だが、読む → 書くが 1 回の同期の区間なので、重ならない。
import fs from 'node:fs';
import path from 'node:path';
import {
  type ApiKeyId,
  type AttemptLog,
  apiKeyFromRow,
  apiKeyToRow,
  countOf,
  type HostRepository,
  InMemoryAttemptLog,
  type InviteId,
  inviteConflicts,
  inviteFromRow,
  inviteToRow,
  marksOf,
  mergeResponse,
  openedAt,
  type Pid,
  pidOfInvite,
  type RespondentCounts,
  type ResponseMark,
  responseFromRow,
  responseToRow,
  type StoredApiKey,
  type StoredInvite,
  type StoredResponse,
  type StoredSurvey,
  type SurveyId,
  surveyFromRow,
  surveyToRow,
} from '../shared';
import { readJsonFile, writeJsonAtomic } from './files';

const jsonFiles = (dir: string): string[] => {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => path.join(dir, f));
};

export class FileHostRepository implements HostRepository {
  readonly attempts: AttemptLog = new InMemoryAttemptLog();

  constructor(private readonly dir: string) {
    fs.mkdirSync(path.join(dir, 'surveys'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'responses'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'invites'), { recursive: true });
  }

  // id・pid は、parse 済みの文字（英小文字・数字・ハイフン／16 進）だけ。パスの組み立てに使ってよい
  private surveyFile = (id: SurveyId): string => path.join(this.dir, 'surveys', `${id}.json`);
  private responsesDir = (id: SurveyId): string => path.join(this.dir, 'responses', id);
  private invitesFile = (id: SurveyId): string => path.join(this.dir, 'invites', `${id}.json`);
  private responseFile = (id: SurveyId, pid: Pid): string => path.join(this.responsesDir(id), `${pid}.json`);

  async getSurvey(id: SurveyId): Promise<StoredSurvey | undefined> {
    const row = readJsonFile(this.surveyFile(id));
    return row === undefined ? undefined : surveyFromRow(row);
  }

  async listSurveys(): Promise<readonly StoredSurvey[]> {
    return jsonFiles(path.join(this.dir, 'surveys'))
      .map((f) => surveyFromRow(readJsonFile(f)))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  }

  async putSurvey(s: StoredSurvey): Promise<void> {
    writeJsonAtomic(this.surveyFile(s.id), surveyToRow(s), 0o600);
  }

  async deleteSurvey(id: SurveyId): Promise<void> {
    fs.rmSync(this.responsesDir(id), { recursive: true, force: true });
    fs.rmSync(this.invitesFile(id), { force: true });
    fs.rmSync(this.surveyFile(id), { force: true });
  }

  async getResponse(id: SurveyId, pid: Pid): Promise<StoredResponse | undefined> {
    const row = readJsonFile(this.responseFile(id, pid));
    return row === undefined ? undefined : responseFromRow(row);
  }

  async putResponse(r: StoredResponse): Promise<void> {
    fs.mkdirSync(this.responsesDir(r.surveyId), { recursive: true });
    const file = this.responseFile(r.surveyId, r.pid);
    const before = readJsonFile(file);
    const merged = mergeResponse(before === undefined ? undefined : responseFromRow(before), r);
    writeJsonAtomic(file, responseToRow(merged), 0o600);
  }

  async putResponses(list: readonly StoredResponse[]): Promise<void> {
    for (const r of list) await this.putResponse(r);
  }

  async listResponses(id: SurveyId): Promise<readonly StoredResponse[]> {
    return jsonFiles(this.responsesDir(id))
      .map((f) => responseFromRow(readJsonFile(f)))
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.pid.localeCompare(b.pid));
  }

  async countResponses(id: SurveyId): Promise<RespondentCounts> {
    return countOf(await this.listResponses(id));
  }

  async deleteResponse(id: SurveyId, pid: Pid): Promise<void> {
    fs.rmSync(this.responseFile(id, pid), { force: true });
  }

  async listResponseMarks(id: SurveyId): Promise<readonly ResponseMark[]> {
    return marksOf(await this.listResponses(id));
  }

  /* ---- 招待者（アンケートごとに、1 つのファイル。読む → 書くが 1 回の同期の区間） ---- */

  private readInvites(id: SurveyId): StoredInvite[] {
    const rows = readJsonFile(this.invitesFile(id));
    return Array.isArray(rows) ? rows.map(inviteFromRow) : [];
  }

  private writeInvites(id: SurveyId, invites: readonly StoredInvite[]): void {
    writeJsonAtomic(this.invitesFile(id), invites.map(inviteToRow), 0o600);
  }

  private allInvites(): StoredInvite[] {
    return jsonFiles(path.join(this.dir, 'invites')).flatMap((f) => {
      const rows = readJsonFile(f);
      return Array.isArray(rows) ? rows.map(inviteFromRow) : [];
    });
  }

  async listInvites(id: SurveyId): Promise<readonly StoredInvite[]> {
    return this.readInvites(id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)); // 同時刻は、足した順（安定ソート）
  }

  async getInvite(id: SurveyId, invite: InviteId): Promise<StoredInvite | undefined> {
    return this.readInvites(id).find((i) => i.id === invite);
  }

  async findInviteByTokenHash(tokenHash: string): Promise<StoredInvite | undefined> {
    return this.allInvites().find((i) => i.tokenHash === tokenHash);
  }

  async addInvites(invites: readonly StoredInvite[]): Promise<boolean> {
    if (inviteConflicts(this.allInvites(), invites)) return false;
    for (const surveyId of new Set(invites.map((i) => i.surveyId))) {
      this.writeInvites(surveyId, [...this.readInvites(surveyId), ...invites.filter((i) => i.surveyId === surveyId)]);
    }
    return true;
  }

  async updateInvite(invite: StoredInvite): Promise<boolean> {
    if (inviteConflicts(this.allInvites(), [invite])) return false;
    this.writeInvites(
      invite.surveyId,
      this.readInvites(invite.surveyId).map((i) => (i.id === invite.id ? invite : i)),
    );
    return true;
  }

  async recordInviteOpen(id: SurveyId, invite: InviteId, at: string): Promise<void> {
    this.writeInvites(
      id,
      this.readInvites(id).map((i) => (i.id === invite ? openedAt(i, at) : i)),
    );
  }

  async deleteInvite(id: SurveyId, invite: InviteId): Promise<void> {
    this.writeInvites(
      id,
      this.readInvites(id).filter((i) => i.id !== invite),
    );
    fs.rmSync(this.responseFile(id, pidOfInvite(invite)), { force: true });
  }

  /* ---- API キー（1 つのファイル） ---- */

  private readApiKeys(): StoredApiKey[] {
    const rows = readJsonFile(path.join(this.dir, 'api-keys.json'));
    return Array.isArray(rows) ? rows.map(apiKeyFromRow) : [];
  }

  private writeApiKeys(keys: readonly StoredApiKey[]): void {
    writeJsonAtomic(path.join(this.dir, 'api-keys.json'), keys.map(apiKeyToRow), 0o600);
  }

  async listApiKeys(): Promise<readonly StoredApiKey[]> {
    return this.readApiKeys().sort((a, b) => a.createdAt.localeCompare(b.createdAt)); // 同時刻は、足した順
  }

  async findApiKeyByHash(keyHash: string): Promise<StoredApiKey | undefined> {
    return this.readApiKeys().find((k) => k.keyHash === keyHash);
  }

  async addApiKey(key: StoredApiKey): Promise<boolean> {
    const keys = this.readApiKeys();
    if (keys.some((k) => k.keyHash === key.keyHash)) return false;
    this.writeApiKeys([...keys, key]);
    return true;
  }

  async deleteApiKey(id: ApiKeyId): Promise<boolean> {
    const keys = this.readApiKeys();
    if (!keys.some((k) => k.id === id)) return false;
    this.writeApiKeys(keys.filter((k) => k.id !== id));
    return true;
  }

  async touchApiKey(id: ApiKeyId, at: string): Promise<void> {
    this.writeApiKeys(this.readApiKeys().map((k) => (k.id === id ? { ...k, lastUsedAt: at } : k)));
  }
}

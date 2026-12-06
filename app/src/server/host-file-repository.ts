// ホスト型の保存先（Node の開発用）：ファイルに JSON で保存する `HostRepository`。`oshiete host dev` が使う。
//   <dir>/surveys/<id>.json                アンケートの行（shared/host/records.ts の形）
//   <dir>/responses/<id>/<pid>.json        回答の行
// 総当たり対策の記録は、メモリだけ（再起動で消える。開発用）。同期の I/O だが、読む → 書くが 1 回の同期の区間なので、重ならない。
import fs from 'node:fs';
import path from 'node:path';
import {
  type AttemptLog,
  countOf,
  type HostRepository,
  InMemoryAttemptLog,
  mergeResponse,
  type Pid,
  type RespondentCounts,
  responseFromRow,
  responseToRow,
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
  }

  // id・pid は、parse 済みの文字（英小文字・数字・ハイフン／16 進）だけ。パスの組み立てに使ってよい
  private surveyFile = (id: SurveyId): string => path.join(this.dir, 'surveys', `${id}.json`);
  private responsesDir = (id: SurveyId): string => path.join(this.dir, 'responses', id);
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
}

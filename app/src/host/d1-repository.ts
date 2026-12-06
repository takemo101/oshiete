// `HostRepository` の D1 アダプタ。行の形は shared/host/records.ts（保存の境界）。スキーマは schema.sql。
// D1 の型（`@cloudflare/workers-types`）は、依存に足さない：使う部分だけを、構造で書く。
import {
  type AttemptLog,
  type HostRepository,
  invariant,
  type Pid,
  type RespondentCounts,
  type ResponseRow,
  responseFromRow,
  responseToRow,
  type StoredResponse,
  type StoredSurvey,
  type SurveyId,
  surveyFromRow,
  surveyToRow,
} from '../shared';

export interface D1Statement {
  bind(...values: readonly unknown[]): D1Statement;
  first(): Promise<unknown>;
  all(): Promise<{ readonly results: readonly unknown[] }>;
  run(): Promise<unknown>;
}

export interface D1Like {
  prepare(sql: string): D1Statement;
  batch(statements: readonly D1Statement[]): Promise<unknown>;
}

/** 古い試行の記録を残す期間（ms）。`record` のたびに、これより古いものを消す */
const ATTEMPTS_KEEP_MS = 24 * 60 * 60 * 1000;

class D1AttemptLog implements AttemptLog {
  constructor(private readonly db: D1Like) {}

  async count(key: string, sinceMs: number): Promise<number> {
    const row = await this.db
      .prepare('SELECT COUNT(*) AS n FROM attempts WHERE key = ? AND at_ms > ?')
      .bind(key, sinceMs)
      .first();
    const n = typeof row === 'object' && row !== null && 'n' in row ? row.n : undefined;
    invariant(typeof n === 'number', 'attempts の COUNT が、数ではありません');
    return n;
  }

  async record(key: string, atMs: number): Promise<void> {
    await this.db.batch([
      this.db.prepare('INSERT INTO attempts (key, at_ms) VALUES (?, ?)').bind(key, atMs),
      this.db.prepare('DELETE FROM attempts WHERE at_ms < ?').bind(atMs - ATTEMPTS_KEEP_MS),
    ]);
  }
}

export class D1HostRepository implements HostRepository {
  readonly attempts: AttemptLog;

  constructor(private readonly db: D1Like) {
    this.attempts = new D1AttemptLog(db);
  }

  async getSurvey(id: SurveyId): Promise<StoredSurvey | undefined> {
    const row = await this.db.prepare('SELECT * FROM surveys WHERE id = ?').bind(id).first();
    return row === null || row === undefined ? undefined : surveyFromRow(row);
  }

  async listSurveys(): Promise<readonly StoredSurvey[]> {
    const { results } = await this.db.prepare('SELECT * FROM surveys ORDER BY created_at DESC, id ASC').all();
    return results.map(surveyFromRow);
  }

  async putSurvey(s: StoredSurvey): Promise<void> {
    const r = surveyToRow(s);
    await this.db
      .prepare(
        `INSERT INTO surveys (id, title, share, definition, hash, status, close_message, deadline, password_hash, password_version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET
           title = excluded.title, share = excluded.share, definition = excluded.definition, hash = excluded.hash,
           status = excluded.status, close_message = excluded.close_message, deadline = excluded.deadline,
           password_hash = excluded.password_hash, password_version = excluded.password_version,
           created_at = excluded.created_at, updated_at = excluded.updated_at`,
      )
      .bind(
        r.id,
        r.title,
        r.share,
        r.definition,
        r.hash,
        r.status,
        r.close_message,
        r.deadline,
        r.password_hash,
        r.password_version,
        r.created_at,
        r.updated_at,
      )
      .run();
  }

  async deleteSurvey(id: SurveyId): Promise<void> {
    await this.db.batch([
      this.db.prepare('DELETE FROM responses WHERE survey_id = ?').bind(id),
      this.db.prepare('DELETE FROM surveys WHERE id = ?').bind(id),
    ]);
  }

  async getResponse(id: SurveyId, pid: Pid): Promise<StoredResponse | undefined> {
    const row = await this.db.prepare('SELECT * FROM responses WHERE survey_id = ? AND pid = ?').bind(id, pid).first();
    return row === null || row === undefined ? undefined : responseFromRow(row);
  }

  /** `startedAt`・提出済みの印は、すでにあるものを残す（`HostRepository` の規則） */
  async putResponse(r: StoredResponse): Promise<void> {
    const row: ResponseRow = responseToRow(r);
    await this.db
      .prepare(
        `INSERT INTO responses (survey_id, pid, sheet, started_at, updated_at, submitted_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (survey_id, pid) DO UPDATE SET
           sheet = excluded.sheet, updated_at = excluded.updated_at,
           submitted_at = COALESCE(excluded.submitted_at, responses.submitted_at)`,
      )
      .bind(row.survey_id, row.pid, row.sheet, row.started_at, row.updated_at, row.submitted_at)
      .run();
  }

  async listResponses(id: SurveyId): Promise<readonly StoredResponse[]> {
    const { results } = await this.db
      .prepare('SELECT * FROM responses WHERE survey_id = ? ORDER BY started_at ASC, pid ASC')
      .bind(id)
      .all();
    return results.map(responseFromRow);
  }

  async countResponses(id: SurveyId): Promise<RespondentCounts> {
    const row = await this.db
      .prepare('SELECT COUNT(*) AS total, COUNT(submitted_at) AS submitted FROM responses WHERE survey_id = ?')
      .bind(id)
      .first();
    const total = typeof row === 'object' && row !== null && 'total' in row ? row.total : undefined;
    const submitted = typeof row === 'object' && row !== null && 'submitted' in row ? row.submitted : undefined;
    invariant(typeof total === 'number' && typeof submitted === 'number', 'responses の COUNT が、数ではありません');
    return { total, submitted, partial: total - submitted };
  }

  async deleteResponse(id: SurveyId, pid: Pid): Promise<void> {
    await this.db.prepare('DELETE FROM responses WHERE survey_id = ? AND pid = ?').bind(id, pid).run();
  }
}

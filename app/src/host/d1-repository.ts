// `HostRepository` の D1 アダプタ。行の形は shared/host/records.ts（保存の境界）。スキーマは schema.sql。
// D1 の型（`@cloudflare/workers-types`）は、依存に足さない：使う部分だけを、構造で書く。
import {
  type ApiKeyId,
  type AttemptLog,
  apiKeyFromRow,
  apiKeyToRow,
  type HostRepository,
  type InviteId,
  invariant,
  inviteFromRow,
  inviteToRow,
  type Pid,
  type RespondentCounts,
  type ResponseMark,
  type ResponseRow,
  responseFromRow,
  responseMarkFromRow,
  responseToRow,
  type StoredApiKey,
  type StoredInvite,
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

/** アンケートの行に、`survey_access`（あれば invite）を足して読む（既存の表は、変えない） */
const SURVEY_SELECT = `SELECT s.*, a.access AS access FROM surveys s LEFT JOIN survey_access a ON a.survey_id = s.id`;

/** 一意の制約（名前・token のハッシュ）に触れた失敗か */
const isUniqueViolation = (fault: unknown): boolean =>
  fault instanceof Error && /UNIQUE constraint failed/i.test(`${fault.message} ${String(fault.cause ?? '')}`);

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
    const row = await this.db.prepare(`${SURVEY_SELECT} WHERE s.id = ?`).bind(id).first();
    return row === null || row === undefined ? undefined : surveyFromRow(row);
  }

  async listSurveys(): Promise<readonly StoredSurvey[]> {
    const { results } = await this.db.prepare(`${SURVEY_SELECT} ORDER BY s.created_at DESC, s.id ASC`).all();
    return results.map(surveyFromRow);
  }

  async putSurvey(s: StoredSurvey): Promise<void> {
    const r = surveyToRow(s);
    const upsert = this.db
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
      );
    const access =
      r.access === 'invite'
        ? this.db.prepare(`INSERT OR REPLACE INTO survey_access (survey_id, access) VALUES (?, 'invite')`).bind(r.id)
        : this.db.prepare('DELETE FROM survey_access WHERE survey_id = ?').bind(r.id);
    await this.db.batch([upsert, access]);
  }

  async deleteSurvey(id: SurveyId): Promise<void> {
    await this.db.batch([
      this.db.prepare('DELETE FROM responses WHERE survey_id = ?').bind(id),
      this.db.prepare('DELETE FROM invites WHERE survey_id = ?').bind(id),
      this.db.prepare('DELETE FROM survey_access WHERE survey_id = ?').bind(id),
      this.db.prepare('DELETE FROM surveys WHERE id = ?').bind(id),
    ]);
  }

  async getResponse(id: SurveyId, pid: Pid): Promise<StoredResponse | undefined> {
    const row = await this.db.prepare('SELECT * FROM responses WHERE survey_id = ? AND pid = ?').bind(id, pid).first();
    return row === null || row === undefined ? undefined : responseFromRow(row);
  }

  private upsertResponse(r: StoredResponse): D1Statement {
    const row: ResponseRow = responseToRow(r);
    return this.db
      .prepare(
        `INSERT INTO responses (survey_id, pid, sheet, started_at, updated_at, submitted_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (survey_id, pid) DO UPDATE SET
           sheet = excluded.sheet, updated_at = excluded.updated_at,
           submitted_at = COALESCE(excluded.submitted_at, responses.submitted_at)`,
      )
      .bind(row.survey_id, row.pid, row.sheet, row.started_at, row.updated_at, row.submitted_at);
  }

  /** `startedAt`・提出済みの印は、すでにあるものを残す（`HostRepository` の規則） */
  async putResponse(r: StoredResponse): Promise<void> {
    await this.upsertResponse(r).run();
  }

  /** 1 回の `batch`（1 つのトランザクション・1 回の呼び出し） */
  async putResponses(list: readonly StoredResponse[]): Promise<void> {
    if (list.length > 0) await this.db.batch(list.map((r) => this.upsertResponse(r)));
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

  async listResponseMarks(id: SurveyId): Promise<readonly ResponseMark[]> {
    const { results } = await this.db
      .prepare(
        'SELECT pid, started_at, submitted_at FROM responses WHERE survey_id = ? ORDER BY started_at ASC, pid ASC',
      )
      .bind(id)
      .all();
    return results.map(responseMarkFromRow);
  }

  /* ---- 招待者 ---- */

  async listInvites(id: SurveyId): Promise<readonly StoredInvite[]> {
    const { results } = await this.db
      .prepare('SELECT * FROM invites WHERE survey_id = ? ORDER BY created_at ASC, rowid ASC')
      .bind(id)
      .all();
    return results.map(inviteFromRow);
  }

  async getInvite(id: SurveyId, invite: InviteId): Promise<StoredInvite | undefined> {
    const row = await this.db.prepare('SELECT * FROM invites WHERE survey_id = ? AND id = ?').bind(id, invite).first();
    return row === null || row === undefined ? undefined : inviteFromRow(row);
  }

  async findInviteByTokenHash(tokenHash: string): Promise<StoredInvite | undefined> {
    const row = await this.db.prepare('SELECT * FROM invites WHERE token_hash = ?').bind(tokenHash).first();
    return row === null || row === undefined ? undefined : inviteFromRow(row);
  }

  /** 1 つの batch（トランザクション）：どれかが一意の制約に触れたら、全部、取り消される */
  async addInvites(invites: readonly StoredInvite[]): Promise<boolean> {
    const statements = invites.map((i) => {
      const r = inviteToRow(i);
      return this.db
        .prepare(
          `INSERT INTO invites (id, survey_id, name, token_hash, token_version, created_at, expires_at, first_opened_at, last_opened_at, open_count, revoked_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          r.id,
          r.survey_id,
          r.name,
          r.token_hash,
          r.token_version,
          r.created_at,
          r.expires_at,
          r.first_opened_at,
          r.last_opened_at,
          r.open_count,
          r.revoked_at,
        );
    });
    try {
      await this.db.batch(statements);
      return true;
    } catch (fault) {
      if (isUniqueViolation(fault)) return false;
      throw fault;
    }
  }

  async updateInvite(invite: StoredInvite): Promise<boolean> {
    const r = inviteToRow(invite);
    try {
      await this.db
        .prepare(
          `UPDATE invites SET name = ?, token_hash = ?, token_version = ?, expires_at = ?, first_opened_at = ?,
             last_opened_at = ?, open_count = ?, revoked_at = ? WHERE survey_id = ? AND id = ?`,
        )
        .bind(
          r.name,
          r.token_hash,
          r.token_version,
          r.expires_at,
          r.first_opened_at,
          r.last_opened_at,
          r.open_count,
          r.revoked_at,
          r.survey_id,
          r.id,
        )
        .run();
      return true;
    } catch (fault) {
      if (isUniqueViolation(fault)) return false;
      throw fault;
    }
  }

  async recordInviteOpen(id: SurveyId, invite: InviteId, at: string): Promise<void> {
    await this.db
      .prepare(
        `UPDATE invites SET first_opened_at = COALESCE(first_opened_at, ?), last_opened_at = ?, open_count = open_count + 1
         WHERE survey_id = ? AND id = ?`,
      )
      .bind(at, at, id, invite)
      .run();
  }

  async deleteInvite(id: SurveyId, invite: InviteId): Promise<void> {
    // 招待者の回答の `pid` は、招待者の ID
    await this.db.batch([
      this.db.prepare('DELETE FROM responses WHERE survey_id = ? AND pid = ?').bind(id, invite),
      this.db.prepare('DELETE FROM invites WHERE survey_id = ? AND id = ?').bind(id, invite),
    ]);
  }

  /* ---- API キー ---- */

  async listApiKeys(): Promise<readonly StoredApiKey[]> {
    const { results } = await this.db.prepare('SELECT * FROM api_keys ORDER BY created_at ASC, rowid ASC').all();
    return results.map(apiKeyFromRow);
  }

  async findApiKeyByHash(keyHash: string): Promise<StoredApiKey | undefined> {
    const row = await this.db.prepare('SELECT * FROM api_keys WHERE key_hash = ?').bind(keyHash).first();
    return row === null || row === undefined ? undefined : apiKeyFromRow(row);
  }

  async addApiKey(key: StoredApiKey): Promise<boolean> {
    const r = apiKeyToRow(key);
    try {
      await this.db
        .prepare(
          `INSERT INTO api_keys (id, name, key_hash, prefix, scope, created_at, expires_at, last_used_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(r.id, r.name, r.key_hash, r.prefix, r.scope, r.created_at, r.expires_at, r.last_used_at)
        .run();
      return true;
    } catch (fault) {
      if (isUniqueViolation(fault)) return false;
      throw fault;
    }
  }

  async deleteApiKey(id: ApiKeyId): Promise<boolean> {
    const found = await this.db.prepare('SELECT id FROM api_keys WHERE id = ?').bind(id).first();
    if (found === null || found === undefined) return false;
    await this.db.prepare('DELETE FROM api_keys WHERE id = ?').bind(id).run();
    return true;
  }

  async touchApiKey(id: ApiKeyId, at: string): Promise<void> {
    await this.db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').bind(at, id).run();
  }
}

// 回答ファイルの取り込みを、手元の `host dev`（Node の本物の HTTP・ファイルの保存先）で。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startHostDev } from '../../src/server/host-dev';
import { buildAnswersDoc, emptySheet, hashSurvey, parseSurvey, toAnswersFile } from '../../src/shared';
import { demoSurvey } from '../support/demo-survey';
import { makePublicDir } from '../support/public-dir';
import { rmTmp, tmpDir } from '../support/tmp';

const AUTH = `Basic ${Buffer.from('admin:dev-pass').toString('base64')}`;
const dirs: string[] = [];
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
  for (const d of dirs.splice(0)) rmTmp(d);
});

const admin = (base: string, p: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') =>
  fetch(base + p, {
    method,
    headers: { 'content-type': 'application/json', 'x-requested-with': 'oshiete', authorization: AUTH },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe('host dev：回答ファイルの取り込み', () => {
  it('取り込み → 再取り込みは増えない → 一覧・集計に出る → 再起動しても残る', async () => {
    const root = tmpDir('oshiete-host-import-');
    dirs.push(root);
    const publicDir = makePublicDir(path.join(root, 'public'));
    for (const f of ['admin.html', 'admin.js', 'admin.css']) fs.writeFileSync(path.join(publicDir, f), '/* x */');
    const opts = { port: 0, dir: path.join(root, 'data'), admins: 'admin:dev-pass', publicDir };
    const first = await startHostDev(opts);
    closers.push(first.close);
    const def = { ...demoSurvey(), id: 'ops' };
    await admin(first.url, '/api/admin/surveys/ops', { survey: def, share: 'distribute', password: 'pw' }, 'PUT');

    const parsed = parseSurvey(def);
    if (!parsed.ok) throw new Error('定義が通りません');
    const doc = buildAnswersDoc(
      parsed.value.survey,
      { ...emptySheet(), answers: { tool: { value: 'excel' } }, respondent: '田中', finished: true },
      { hash: hashSurvey(def) },
    );
    const files = [
      { name: 'a.md', text: toAnswersFile(parsed.value.survey, doc) },
      { name: 'bad.md', text: 'x' },
    ];

    const dry = (await (await admin(first.url, '/api/admin/surveys/ops/import', { files, dryRun: true })).json()) as {
      imported: number;
    };
    expect(dry.imported).toBe(1);
    expect(fs.existsSync(path.join(root, 'data', 'responses', 'ops'))).toBe(false);
    const done = (await (await admin(first.url, '/api/admin/surveys/ops/import', { files })).json()) as {
      imported: number;
      skipped: unknown[];
    };
    expect(done).toMatchObject({ imported: 1 });
    expect(done.skipped).toHaveLength(1);
    await first.close();

    const second = await startHostDev(opts);
    closers.push(second.close);
    const again = (await (await admin(second.url, '/api/admin/surveys/ops/import', { files })).json()) as {
      imported: number;
      duplicates: number;
    };
    expect(again).toMatchObject({ imported: 0, duplicates: 1 });
    const agg = (await (await admin(second.url, '/api/admin/surveys/ops/aggregate')).json()) as {
      respondents: { total: number; submitted: number };
    };
    expect(agg.respondents).toMatchObject({ total: 1, submitted: 1 });
  });
});

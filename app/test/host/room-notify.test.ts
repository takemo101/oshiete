// 共同回答の部屋への知らせ：管理 API と MCP の、どちらの入口でも、同じ操作のあとに知らせる（取りこぼしを見つける）。
import { describe, expect, it, vi } from 'vitest';
import { demoSurvey } from '../support/demo-survey';
import { type Harness, makeHarness, seededRandom } from './harness';

const definition = (id: string) => ({ ...demoSurvey(), id });

async function setup() {
  const h = makeHarness({ random: seededRandom(5) });
  const made = await h.admin('/api/admin/keys', { json: { name: 'k' } });
  const { secret } = (await made.json()) as { secret: string };
  const surveyChanged = vi.spyOn(h.rooms, 'surveyChanged');
  return { h, secret, surveyChanged };
}

const tool = async (h: Harness, secret: string, name: string, args: Record<string, unknown>): Promise<void> => {
  const res = await h.call('/mcp', {
    json: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    authorization: `Bearer ${secret}`,
  });
  const body = (await res.json()) as { result: { isError?: boolean } };
  expect(body.result.isError, name).not.toBe(true);
};

const put = (h: Harness, id: string, share: 'distribute' | 'collaborate') =>
  h.admin(`/api/admin/surveys/${id}`, { method: 'PUT', json: { survey: definition(id), share, noPassword: true } });

describe('共同回答への知らせ', () => {
  it('管理 API：公開・参照のみ・閲覧禁止・再開・削除のたびに、部屋へ知らせる（削除は、消す前の share で）', async () => {
    const { h, surveyChanged } = await setup();
    await put(h, 'team', 'collaborate');
    expect(surveyChanged).toHaveBeenCalledTimes(1);
    for (const [i, op] of ['close', 'hide', 'open'].entries()) {
      expect((await h.admin(`/api/admin/surveys/team/${op}`, { json: {} })).status).toBe(200);
      expect(surveyChanged, op).toHaveBeenCalledTimes(2 + i);
    }
    expect((await h.admin('/api/admin/surveys/team?confirm=team', { method: 'DELETE' })).status).toBe(200);
    expect(surveyChanged).toHaveBeenCalledTimes(5);
    expect(surveyChanged).toHaveBeenLastCalledWith('team');
    // 削除に失敗（確認なし・ないもの）したときは、知らせない
    await put(h, 'again', 'collaborate');
    surveyChanged.mockClear();
    expect((await h.admin('/api/admin/surveys/again', { method: 'DELETE' })).status).toBe(400);
    expect((await h.admin('/api/admin/surveys/none?confirm=none', { method: 'DELETE' })).status).toBe(404);
    expect(surveyChanged).not.toHaveBeenCalled();
  });

  it('管理 API：配布のアンケートには、知らせない', async () => {
    const { h, surveyChanged } = await setup();
    await put(h, 'plain', 'distribute');
    for (const op of ['close', 'hide', 'open']) await h.admin(`/api/admin/surveys/plain/${op}`, { json: {} });
    await h.admin('/api/admin/surveys/plain?confirm=plain', { method: 'DELETE' });
    expect(surveyChanged).not.toHaveBeenCalled();
  });

  it('MCP：公開・差し替え・状態・期限・削除のたびに、同じく知らせる。配布には、知らせない', async () => {
    const { h, secret, surveyChanged } = await setup();
    await tool(h, secret, 'oshiete_publish_survey', {
      definition: definition('team'),
      share: 'collaborate',
      password: { mode: 'none' },
    });
    expect(surveyChanged).toHaveBeenCalledTimes(1);
    await tool(h, secret, 'oshiete_update_survey', {
      id: 'team',
      definition: { ...definition('team'), title: '改題' },
    });
    await tool(h, secret, 'oshiete_set_status', { id: 'team', status: 'closed' });
    await tool(h, secret, 'oshiete_set_status', { id: 'team', status: 'hidden' });
    await tool(h, secret, 'oshiete_set_status', { id: 'team', status: 'open' });
    await tool(h, secret, 'oshiete_set_deadline', { id: 'team', deadline: null });
    expect(surveyChanged).toHaveBeenCalledTimes(6);
    await tool(h, secret, 'oshiete_delete_survey', { id: 'team', confirmId: 'team' });
    expect(surveyChanged).toHaveBeenCalledTimes(7);
    expect(surveyChanged).toHaveBeenLastCalledWith('team');

    surveyChanged.mockClear();
    await tool(h, secret, 'oshiete_publish_survey', { definition: definition('plain'), password: { mode: 'none' } });
    await tool(h, secret, 'oshiete_set_status', { id: 'plain', status: 'closed' });
    await tool(h, secret, 'oshiete_delete_survey', { id: 'plain', confirmId: 'plain' });
    expect(surveyChanged).not.toHaveBeenCalled();
  });
});

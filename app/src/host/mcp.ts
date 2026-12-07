// MCP サーバー（`POST /mcp`）：Streamable HTTP の、ステートレス・JSON 返し（SSE は使わない）。自前の JSON-RPC 2.0（依存を足さない）。
// 認証（API キー）・Origin・回数の制限は、app.ts の入り口。ここは、本文（JSON-RPC）を受けて、応答を返す。
// プロトコルの誤りは JSON-RPC の error。業務の失敗（見つからない・回答がある・権限がない）は、ツールの結果（isError）。
import * as z from 'zod/mini';
import type { Guides } from './embedded';
import { RESULT_MAX_BYTES, TOOLS, type ToolContext, type ToolOutcome } from './mcp-tools';

export const SUPPORTED_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const;
const LATEST_VERSION = SUPPORTED_VERSIONS[0];

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;
const RESOURCE_NOT_FOUND = -32002;

const INSTRUCTIONS =
  'oshiete のホスト（Cloudflare Workers）のアンケートを、管理するツールです。まず oshiete_get_authoring_guide（または resources）で、定義の書き方を読み、oshiete_validate_survey で検査してから、公開してください。回答の中身・招待者の名前は、個人情報です。書き込みと削除は、利用者の依頼があるときだけ行ってください。';

export interface McpDeps {
  readonly tool: ToolContext;
  readonly version: string;
}

interface Reply {
  readonly status: number;
  readonly body?: unknown;
}

const rpcError = (id: unknown, code: number, message: string, status = 200): Reply => ({
  status,
  body: { jsonrpc: '2.0', id: id ?? null, error: { code, message } },
});
const rpcResult = (id: unknown, result: unknown): Reply => ({ status: 200, body: { jsonrpc: '2.0', id, result } });

const byteLength = (text: string): number => new TextEncoder().encode(text).length;

/** 結果の文字列を、200KB に収める。入りきらなければ、先頭だけ残して、切り詰めたことと続きの取り方を書く */
function capText(text: string): string {
  if (byteLength(text) <= RESULT_MAX_BYTES) return text;
  const head = (n: number): string => {
    let cut = text.slice(0, n);
    while (cut.length > 0 && byteLength(cut) > n) cut = cut.slice(0, -64);
    return cut;
  };
  const wrap = (partial: string): string =>
    JSON.stringify({
      truncated: true,
      note: `結果が ${RESULT_MAX_BYTES / 1024}KB を超えたので、先頭だけです。回答は oshiete_get_responses の limit・cursor で、少しずつ取ってください（定義は、管理画面の書き出しでも取れます）`,
      partial,
    });
  let body = head(RESULT_MAX_BYTES - 1024);
  while (byteLength(wrap(body)) > RESULT_MAX_BYTES) body = body.slice(0, -256);
  return wrap(body);
}

function toolResult(outcome: ToolOutcome): unknown {
  if (outcome.ok) return { content: [{ type: 'text', text: capText(JSON.stringify(outcome.value ?? null)) }] };
  return {
    content: [{ type: 'text', text: JSON.stringify({ ok: false, kind: outcome.kind, message: outcome.message }) }],
    isError: true,
  };
}

const READ_ONLY_KEY = 'この API キーは、読み取り専用です';

const CallParams = z.object({ name: z.string(), arguments: z.optional(z.unknown()) });
const InitializeParams = z.object({ protocolVersion: z.string() });
const ReadParams = z.object({ uri: z.string() });

const GUIDE_URIS = {
  'oshiete://guide/schema': {
    name: '定義の書き方（schema）',
    description: '定義（oshiete.survey/1）のスキーマと、質問の種類',
    pick: (g: Guides) => g.schema,
  },
  'oshiete://guide/design': {
    name: '質問の作り方（design）',
    description: '質問・選択肢の作り方の指針',
    pick: (g: Guides) => g.design,
  },
} as const;

function toolListEntry(t: (typeof TOOLS)[number]) {
  return {
    name: t.name,
    description: t.description,
    inputSchema: t.inputSchema,
    annotations: { readOnlyHint: !t.write, destructiveHint: t.destructive },
  };
}

async function dispatch(deps: McpDeps, id: unknown, method: string, params: unknown): Promise<Reply> {
  switch (method) {
    case 'initialize': {
      const p = z.safeParse(InitializeParams, params);
      if (!p.success) return rpcError(id, INVALID_PARAMS, 'protocolVersion が必要です');
      const requested = SUPPORTED_VERSIONS.find((v) => v === p.data.protocolVersion);
      return rpcResult(id, {
        protocolVersion: requested ?? LATEST_VERSION,
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: 'oshiete', version: deps.version },
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return rpcResult(id, {});
    case 'tools/list':
      return rpcResult(id, { tools: TOOLS.map(toolListEntry) });
    case 'tools/call': {
      const p = z.safeParse(CallParams, params);
      if (!p.success) return rpcError(id, INVALID_PARAMS, 'name（ツール名）が必要です');
      const tool = TOOLS.find((t) => t.name === p.data.name);
      if (tool === undefined) return rpcError(id, INVALID_PARAMS, `ツール ${p.data.name} は、ありません`);
      if (tool.write && deps.tool.scope === 'read') {
        return rpcResult(id, toolResult({ ok: false, kind: 'read-only-key', message: READ_ONLY_KEY }));
      }
      return rpcResult(id, toolResult(await tool.call(deps.tool, p.data.arguments)));
    }
    case 'resources/list': {
      const guides = deps.tool.guides;
      return rpcResult(id, {
        resources:
          guides === undefined
            ? []
            : Object.entries(GUIDE_URIS).map(([uri, r]) => ({
                uri,
                name: r.name,
                description: r.description,
                mimeType: 'text/markdown',
              })),
      });
    }
    case 'resources/read': {
      const p = z.safeParse(ReadParams, params);
      if (!p.success) return rpcError(id, INVALID_PARAMS, 'uri が必要です');
      const entry = Object.entries(GUIDE_URIS).find(([uri]) => uri === p.data.uri)?.[1];
      const guides = deps.tool.guides;
      if (entry === undefined || guides === undefined)
        return rpcError(id, RESOURCE_NOT_FOUND, 'そのリソースは、ありません');
      return rpcResult(id, { contents: [{ uri: p.data.uri, mimeType: 'text/markdown', text: entry.pick(guides) }] });
    }
    default:
      return rpcError(id, METHOD_NOT_FOUND, `メソッド ${method} は、使えません`);
  }
}

const Envelope = z.object({
  jsonrpc: z.literal('2.0'),
  method: z.optional(z.string()),
  id: z.optional(z.union([z.string(), z.number(), z.null()])),
  params: z.optional(z.unknown()),
});

/** 受けた JSON（本文）を、JSON-RPC として処理する。通知（id なし）・クライアントからの応答は、202（本文なし） */
export async function handleRpc(deps: McpDeps, body: unknown): Promise<Reply> {
  if (Array.isArray(body)) return rpcError(null, INVALID_REQUEST, 'バッチは、受けません', 400);
  const message = z.safeParse(Envelope, body);
  if (!message.success) return rpcError(null, INVALID_REQUEST, 'JSON-RPC 2.0 の要求ではありません', 400);
  const { method, id, params } = message.data;
  // クライアントからの応答（method がなく result・error がある）は、受けるだけ
  if (method === undefined) {
    return typeof body === 'object' && body !== null && ('result' in body || 'error' in body)
      ? { status: 202 }
      : rpcError(id, INVALID_REQUEST, 'method が必要です', 400);
  }
  if (id === undefined) return { status: 202 };
  try {
    return await dispatch(deps, id, method, params);
  } catch (fault) {
    // 想定外（Defect・Fault）。詳細は、応答に出さない（ログへ。秘密は、含まれない）
    console.error('oshiete mcp:', fault);
    return rpcError(id, INTERNAL_ERROR, 'サーバーの内部エラーです');
  }
}

export const mcpParseError = (): Reply => rpcError(null, PARSE_ERROR, '本文が、JSON として読めません', 400);

export type { Reply as McpReply };

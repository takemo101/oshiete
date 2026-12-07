// Cloudflare Access のアプリケーション（管理者の経路だけ）の作り方。`host init`・`host deploy` の出力の `next` に出す。
// ダッシュボードの表記は、変わることがある（ここは、書いた時点の名前）。

/** 作り方の手順。`host` は、`https://` を除いた、ホスト名（わからなければ undefined：`<ホスト>` と出す） */
export function accessGuide(host: string | undefined): readonly string[] {
  const h = host ?? '<ホスト>';
  return [
    'Cloudflare Access のアプリケーションを作る（管理者の経路だけを守る。ダッシュボードの表記は、変わることがあります）:',
    '  1. Cloudflare ダッシュボード → Zero Trust → Access controls → Applications → Add an application → Self-hosted',
    `  2. Destinations（公開ホスト名とパス）に、${h}/admin* と ${h}/api/admin/* の 2 つだけを入れる。回答者の /s/… は、Access の外のままにする（ホスト全体は入れない）`,
    '  3. Policies：人（メールアドレス）用の Allow ポリシーと、CLI 用の、Action が Service Auth のポリシーを作る',
    '  4. Zero Trust → Access controls → Service credentials → Service Tokens → Create Service Token で、CLI 用のトークンを作る（Client Secret は、作ったときだけ表示される）。手順 3 の Service Auth ポリシーの Include に、このトークンを選ぶ',
    '  5. アプリケーションの Overview の Application Audience (AUD) Tag を、--access-aud に渡して、もう一度 oshiete host deploy --auth access する',
    '  6. 管理者の一覧に、人はメールアドレス、CLI は token:<Client ID> を、1 行ずつ書く。CLI には、環境変数 OSHIETE_HOST_ACCESS_CLIENT_ID・OSHIETE_HOST_ACCESS_CLIENT_SECRET を渡す',
    `  7. MCP（${h}/mcp）を使うなら、/mcp は Access の対象外（バイパス）にする（手順 2 のとおり、/admin* と /api/admin/* だけを入れていれば、対象外です）。/mcp は、Worker の API キー（oshiete host key add）で認証します`,
  ];
}

/** 出力の URL（`https://x.workers.dev`）から、ホスト名を取り出す（読めなければ undefined） */
export function hostOf(url: string | undefined): string | undefined {
  if (url === undefined) return undefined;
  try {
    return new URL(url).host;
  } catch {
    return undefined;
  }
}

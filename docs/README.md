# docs の案内

| 文書 | 読む場面 |
|---|---|
| [../SPEC.md](../SPEC.md) | **要件の入口**：位置づけ・用語・機能要件（F-ID・状態）・非機能要件・対象外・未決事項・利用者の判断 |
| [development.md](development.md) | **開発手順**：実行・検証の入口・変更の進め方・mikan の Issue 進行・Git・GitButler・PR・リリース |
| [deploy.md](deploy.md) | **ホスト型のデプロイ手順**（人間向け）：手元で試す・初回のデプロイ・公開・回収・Cloudflare Access・更新・片づける・困ったとき・安全のチェックリスト |
| [mcp.md](mcp.md) | **MCP と API キー**（人間向け）：AI エージェント（oh-my-pi・Claude Code・pi・agy・Codex・opencode・grok）から、ホストのアンケートを扱う。キーの作り方・エージェントごとの接続・ツール一覧・使い方・安全・Access のとき・困ったとき |
| [design.md](design.md) | **技術の契約**（要件は SPEC.md）：3 つのモード・ファイル構成・shared の公開 API・定義と回答ファイルの形式・AI モードの HTTP/CLI・compare・ホスト型（Cloudflare Workers）の認証・経路・CLI |
| [design-principles.md](design-principles.md) | **設計原則**（okite-ai を参考に選んだもの）と用語。設計・実装の PR で、該当の節を見る |
| [decisions.md](decisions.md) | 判断の記録。なぜそうしたか・採らなかった案 |
| [verification.md](verification.md) | 検証の記録（実際に確認した範囲・未確認・人間の確認待ち）。追記専用 |

スキル本体（エージェントが `/oshiete` で読む）は [../skills/oshiete/SKILL.md](../skills/oshiete/SKILL.md) と `references/`。開発の規約は [../AGENTS.md](../AGENTS.md)。

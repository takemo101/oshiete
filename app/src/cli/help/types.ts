// ヘルプの説明の型（データは、ドメインごとのモジュール。描画は render.ts）。

export interface Opt {
  readonly flag: string;
  readonly text: string;
}

export interface Example {
  readonly note: string;
  readonly cmd: readonly string[];
}

export type CommandGroup = 'offline' | 'ai' | 'host' | 'internal';

export interface CommandDoc {
  /** 呼び名（`host init` のように、サブコマンドは、空白を含む） */
  readonly name: string;
  readonly group: CommandGroup;
  readonly synopsis: string;
  readonly summary: string;
  readonly usage: string;
  readonly detail: readonly string[];
  readonly options: readonly Opt[];
  readonly input?: readonly string[];
  readonly output: readonly string[];
  readonly examples: readonly Example[];
  readonly see?: string;
}

/** 名前と、グループを除いた説明（グループは、ドメインのモジュールが決める） */
export type DocBody = Omit<CommandDoc, 'name'>;

/** `host <サブコマンド>` の説明（グループは、host で決まっている） */
export type SubDocBody = Omit<CommandDoc, 'name' | 'group'>;

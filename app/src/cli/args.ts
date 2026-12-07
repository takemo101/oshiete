// 引数の解析（自前の小さなもの）。`unknown` は、ここで型つきの `Args` にする。
import { fail, ok, type Result } from '../shared';

export interface Flags {
  readonly root?: string;
  readonly out?: string;
  readonly prefill?: string;
  readonly survey?: string;
  readonly csv?: string;
  readonly format?: string;
  readonly timeout?: string;
  // ホスト型（`host <サブコマンド>`）
  readonly dir?: string;
  readonly name?: string;
  readonly adminsFile?: string;
  readonly auth?: string;
  readonly accessTeam?: string;
  readonly accessAud?: string;
  readonly port?: string;
  readonly url?: string;
  readonly user?: string;
  readonly share?: string;
  readonly password?: string;
  readonly deadline?: string;
  readonly message?: string;
  readonly backup?: string;
  readonly confirm?: string;
  readonly noOpen: boolean;
  readonly html: boolean;
  readonly reset: boolean;
  readonly force: boolean;
  readonly dryRun: boolean;
  readonly noPassword: boolean;
  readonly noBackup: boolean;
  readonly keepData: boolean;
  readonly help: boolean;
  readonly version: boolean;
}

export interface Args {
  readonly pos: readonly string[];
  readonly flags: Flags;
}

type ValueFlag =
  | 'root'
  | 'out'
  | 'prefill'
  | 'survey'
  | 'csv'
  | 'format'
  | 'timeout'
  | 'dir'
  | 'name'
  | 'adminsFile'
  | 'auth'
  | 'accessTeam'
  | 'accessAud'
  | 'port'
  | 'url'
  | 'user'
  | 'share'
  | 'password'
  | 'deadline'
  | 'message'
  | 'backup'
  | 'confirm';
type BooleanFlag =
  | 'noOpen'
  | 'html'
  | 'reset'
  | 'force'
  | 'dryRun'
  | 'noPassword'
  | 'noBackup'
  | 'keepData'
  | 'help'
  | 'version';

/** 値を取らないオプション（`--名前`） */
const BOOLEAN_FLAGS: Readonly<Record<string, BooleanFlag>> = {
  'no-open': 'noOpen',
  html: 'html',
  reset: 'reset',
  force: 'force',
  'dry-run': 'dryRun',
  'no-password': 'noPassword',
  'no-backup': 'noBackup',
  'keep-data': 'keepData',
  help: 'help',
  version: 'version',
};
/** 値を取るオプション（`--名前 値` でも `--名前=値` でも） */
const VALUE_FLAGS: Readonly<Record<string, ValueFlag>> = {
  root: 'root',
  out: 'out',
  prefill: 'prefill',
  survey: 'survey',
  csv: 'csv',
  format: 'format',
  timeout: 'timeout',
  dir: 'dir',
  name: 'name',
  'admins-file': 'adminsFile',
  auth: 'auth',
  'access-team': 'accessTeam',
  'access-aud': 'accessAud',
  port: 'port',
  url: 'url',
  user: 'user',
  share: 'share',
  password: 'password',
  deadline: 'deadline',
  message: 'message',
  backup: 'backup',
  confirm: 'confirm',
};
/** 短い形：`-h` ＝ `--help`、`-v` ＝ `--version`、`-o 値` ＝ `--out 値` */
const SHORT_FLAGS: Readonly<Record<string, string>> = { '-h': 'help', '-v': 'version', '-o': 'out' };

export function parseArgs(argv: readonly string[]): Result<Args, string> {
  const pos: string[] = [];
  const booleans: Record<BooleanFlag, boolean> = {
    noOpen: false,
    html: false,
    reset: false,
    force: false,
    dryRun: false,
    noPassword: false,
    noBackup: false,
    keepData: false,
    help: false,
    version: false,
  };
  const values: Partial<Record<ValueFlag, string>> = {};
  for (let i = 0; i < argv.length; i++) {
    const given = argv[i] ?? '';
    if (given === '--') {
      pos.push(...argv.slice(i + 1));
      break;
    }
    const a = SHORT_FLAGS[given] ? `--${SHORT_FLAGS[given]}` : given;
    if (!a.startsWith('--')) {
      pos.push(a);
      continue;
    }
    const eq = a.indexOf('=');
    const name = eq < 0 ? a.slice(2) : a.slice(2, eq);
    const boolean = BOOLEAN_FLAGS[name];
    const valued = VALUE_FLAGS[name];
    if (boolean) {
      if (eq >= 0) return fail(`--${name} は、値を取りません`);
      booleans[boolean] = true;
    } else if (valued) {
      const value = eq >= 0 ? a.slice(eq + 1) : argv[++i];
      if (value === undefined) return fail(`--${name} には、値が必要です`);
      values[valued] = value;
    } else {
      return fail(`未知のオプションです: --${name}（--help で、使えるオプションを確かめてください）`);
    }
  }
  return ok({ pos, flags: { ...values, ...booleans } });
}

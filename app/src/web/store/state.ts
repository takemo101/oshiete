// 画面の状態の型：状態（AppState）・操作（AppActions）・依存（AppDeps）。値は持たない。
import type { StoreApi } from 'zustand/vanilla';
import type {
  Answer,
  AnswerNotes,
  AnswerSheet,
  AnswerValue,
  Page,
  PassKind,
  Progress,
  Question,
  QuestionId,
  Result,
  Survey,
  SurveyHash,
} from '../../shared';
import type {
  AiMessage,
  ApiFailure,
  PendingMore,
  Respondent,
  ServerSnapshot,
  SessionApi,
  SurveyUpdate,
} from '../features/session/api';
import type {
  OpsAck,
  RoomApi,
  RoomChange,
  RoomParticipant,
  RoomSnapshot,
  RoomSubmitted,
  RoomView,
} from '../features/session/room-api';
import type { NameStore } from '../persistence/participant-name';
import type { SavedProgress } from '../persistence/progress-store';
import type { PreferenceStore } from '../persistence/ui-preferences';
import type { OutlineGroup, Screen, Visible } from './navigation';

export type { Screen } from './navigation';

/** 画面に出す短い通知（トースト） */
export interface Toast {
  readonly id: number;
  readonly message: string;
  readonly ms: number;
}

export interface ConfirmSpec {
  readonly title: string;
  readonly lines: readonly string[];
  readonly okLabel?: string;
  readonly danger?: boolean;
}

/** いま開いている、重なりの画面（ダイアログ） */
export type Overlay =
  | ({ readonly kind: 'confirm'; readonly resolve: (ok: boolean) => void } & ConfirmSpec)
  | { readonly kind: 'alert'; readonly title: string; readonly lines: readonly string[]; readonly resolve: () => void }
  | { readonly kind: 'export' }
  /** AI からのメッセージ（ベルから開く。履歴つき）。`unread`：開く前に、読んでいなかったメッセージの id */
  | { readonly kind: 'conversation'; readonly unread: readonly string[] };

/** ほかの人の更新で、まだ、この画面に取り込んでいないもの（自分が触っている質問の更新） */
export interface PendingRemote {
  readonly by: string;
  /** 部屋の `rev`（自分の変更が、これより後に受け付けられたら、自分の勝ち） */
  readonly rev: number;
  /** 取り込むと、こうなる。`undefined`＝回答が消える */
  readonly answer: Answer | undefined;
}

/** 共同回答のときだけ持つ、部屋との関係 */
export interface RoomLink {
  /** 決めた表示名（送れる形。まだ決めていなければ null） */
  readonly name: string | null;
  /** 自分の `pid`（先頭 8 文字）。サーバーから教わるまで null */
  readonly you: string | null;
  readonly participants: readonly RoomParticipant[];
  /** 自分が触っている質問（カードにフォーカスがある） */
  readonly focus: QuestionId | null;
  /** `focus` の質問で、テキスト欄に入力中 */
  readonly typing: boolean;
  /** 自分の変更で、サーバーが受けたと分かっていないもの（直した順） */
  readonly unsent: ReadonlySet<string>;
  /** 質問ごとに、取り込んだ部屋の `rev`（同じ更新を、2 度、取り込まない） */
  readonly seen: Readonly<Record<string, number>>;
  /** 質問 id → 取り込んでいない更新 */
  readonly pending: Readonly<Record<string, PendingRemote>>;
  readonly rev: number;
}

/** ホスト型のときだけ持つ、サーバーとの関係 */
export interface HostLink {
  /** 回答者：招待された人（記名）か、匿名 */
  readonly respondent: Respondent;
  /** 締め切り（ISO 8601）。なければ null */
  readonly deadline: string | null;
  /** 提出した（締め切りまでは、直して、出し直せる） */
  readonly submitted: boolean;
  /** 締め切りを過ぎて、受け付けが終わった（管理者の一言がなく、期限で終わった） */
  readonly expired: boolean;
}

/** サーバーとの関係（AI モード・ホスト型）。オフラインでは持たない */
export interface LinkState {
  /** サーバーに届いている（直近の通信が成功した） */
  readonly reachable: boolean;
  /** SSE が、切れて、つなぎ直している */
  readonly reconnecting: boolean;
  /** 「AI に送る」のあと、AI の返事を待っている */
  readonly waiting: boolean;
  readonly closed: boolean;
  readonly closeMessage: string;
  readonly submitting: boolean;
  readonly submitError: string;
  /** compare の「別の案を見たい」の返事待ち */
  readonly pendingMore: PendingMore | null;
  /** ホスト型のときだけ（AI モードは null） */
  readonly host: HostLink | null;
}

/** どこへ、スクロール・フォーカスするか */
export type FocusTarget =
  /** 画面の先頭へ戻し、ページの見出し（最初の質問の題）へ */
  | { readonly kind: 'top' }
  /** その質問の題へ（section・all の画面で、同じページの中を飛ぶ） */
  | { readonly kind: 'question'; readonly id: QuestionId }
  /** その質問の、最初の入力部品へ（必須の警告のとき） */
  | { readonly kind: 'control'; readonly id: QuestionId };

/** ページを移ったあとの、スクロール・フォーカスの合図（seq が変わるたびに、1 回、行う） */
export interface FocusRequest {
  readonly seq: number;
  readonly target: FocusTarget;
}

/** 回答シートと定義から、決まる値（操作のたびに、作り直す） */
export interface Derived {
  readonly visible: Visible;
  readonly pages: readonly Page[];
  readonly numbers: Readonly<Record<string, number>>;
  readonly questions: ReadonlyMap<string, Question>;
  readonly progress: Progress;
  /** 必須なのに、まだ満たされていない質問 */
  readonly missing: readonly Question[];
  /** 入力の形が誤っている質問（必須でなくても。直すまで「完了」を押せない） */
  readonly invalid: readonly Question[];
  readonly outline: readonly OutlineGroup[];
  /** AI モード：最後に送った回答から、変わった質問（「未送信 n 問」） */
  readonly unsent: readonly Question[];
}

export interface AppState extends Derived {
  readonly survey: Survey;
  readonly hash: SurveyHash;
  readonly sheet: AnswerSheet;
  /** AI モード：最後に「AI に送った」ときの回答 */
  readonly sent: Readonly<Record<string, Answer>>;

  readonly screen: Screen;
  /** いま見ているページの、最初の質問（section/all でも、ページを特定する） */
  readonly cur: QuestionId | null;
  /** 最後に触れた（飛んだ・答えた）質問。左の一覧の「いま」の印 */
  readonly active: QuestionId | null;
  readonly started: boolean;
  /** 確認画面から、質問を直しに来ている（「確認に戻る」を出す） */
  readonly fromReview: boolean;
  /** 「次へ」で出す、必須の警告（質問 id → 理由） */
  readonly errors: Readonly<Record<string, string>>;
  /** 補足欄を、開いているか（なければ、補足があるかで決める） */
  readonly commentOpen: Readonly<Record<string, boolean>>;
  readonly focus: FocusRequest;

  /** 回答をブラウザに保存できるか（false なら、メモリだけ。警告を出す） */
  readonly storageWritable: boolean;
  readonly savedAt: Date | null;
  /** 書き出し・読み込みのあとに、まだ変えている */
  readonly dirty: boolean;
  readonly link: LinkState | null;
  /** 共同回答のときだけ（それ以外は null） */
  readonly room: RoomLink | null;
  /** AI モード：あとから届いて、まだ開いていない質問（左の一覧に「新着」の印） */
  readonly fresh: ReadonlySet<QuestionId>;
  /** AI からのメッセージ（新しい順） */
  readonly messages: readonly AiMessage[];
  /** 閉じた「AI からのメッセージ」の id（同じメッセージを、もう出さない） */
  readonly dismissedMessage: string | null;

  readonly toast: Toast | null;
  readonly overlay: Overlay | null;
  readonly outlineOpen: boolean;
  readonly drawerOpen: boolean;
}

export interface AppActions {
  /* 回答（質問のコンポーネントが、命じる） */
  setValue(qid: QuestionId, value: AnswerValue | undefined): void;
  setOther(qid: QuestionId, text: string): void;
  /** 補足・案ごとの意見・ピンなど、値以外を直す */
  patchAnswer(qid: QuestionId, patch: AnswerNotes): void;
  /** 「わからない」「答えたくない」：同じものをもう一度押すと外れる */
  togglePass(qid: QuestionId, kind: PassKind): void;
  setRespondent(name: string): void;
  toggleComment(qid: QuestionId): void;

  /* 流れ */
  start(): void;
  back(): void;
  /** 必須が満たされていない・入力の形が誤っているときは、警告を出して進まない（false） */
  next(): boolean;
  goToReview(): void;
  /** 確認画面から、その質問を直しに行く */
  editQuestion(qid: QuestionId): void;
  /** 左の一覧から、その質問へ飛ぶ（前へも後ろへも自由。必須の検査はしない） */
  jumpTo(qid: QuestionId): void;
  goToIntro(): void;
  showWait(): void;
  finish(): void;
  /** 「回答を見直す」：完了を取り消して、確認画面へ */
  reopen(): void;
  reset(): void;
  importSheet(sheet: AnswerSheet): void;
  /** 保存した回答に、ブラウザが書き出した・読み込んだ、を知らせる */
  markExported(): void;

  /* 保存・通信の結果（autosave・live-sync が知らせる） */
  recordSaved(at: Date): void;
  recordStorageFault(): void;
  /** AI モード：「AI に送る」 */
  submit(): Promise<void>;
  /** ホスト型：「完了」。提出して、完了の画面へ（締め切りまでは、直して、出し直せる） */
  submitAnswers(): Promise<void>;
  /** サーバーが、書き込みを `409 closed` で断った：状態を取り直して（管理者の一言を知る）、読み取り専用にする */
  learnClosed(): Promise<void>;
  /** compare の「別の案を見たい」：依頼を送る。送れなければ、返事待ちを外して、失敗を返す（知らせるのは、呼び出し側） */
  requestMore(question: QuestionId, count: number, prompt: string): Promise<Result<true, ApiFailure>>;
  /** サーバーの状態を、取り込む。`keptLocal`：サーバーが空で、この画面の回答を残した（サーバーへ送り直す必要がある） */
  adoptServerSnapshot(snapshot: ServerSnapshot): { readonly keptLocal: boolean };
  receiveSurvey(update: SurveyUpdate): void;
  receiveClosed(message: string): void;
  setReachable(reachable: boolean): void;
  setReconnecting(reconnecting: boolean): void;
  /** 切れていたあとの、取りこぼし（新しい質問・終了）を取り込む */
  resync(snapshot: ServerSnapshot): void;

  /* 共同回答（`room` があるときだけ）。通信（room-sync）が、サーバーから届いたものを知らせる */
  /** 自分の表示名を決める（空なら「匿名」）。ブラウザに覚える */
  joinRoom(name: string): void;
  /** 部屋の全体（`GET room`）を、取り込む。画面は、導入（締め切り後は、完了）へ */
  adoptRoom(view: RoomView): void;
  /** SSE `snapshot`：切れていたあとの、取りこぼしを取り込む */
  receiveRoomSnapshot(snapshot: RoomSnapshot): void;
  /** SSE `change`：ほかの人の変更。自分が触っている質問は、上書きせず、知らせる */
  receiveRoomChange(change: RoomChange): void;
  receiveRoomPresence(participants: readonly RoomParticipant[]): void;
  receiveRoomSubmitted(submitted: RoomSubmitted): void;
  /** この質問に、自分が触れている（カードにフォーカスがある）。`typing`＝テキスト欄に入力中 */
  focusQuestion(qid: QuestionId, typing: boolean): void;
  blurQuestion(qid: QuestionId): void;
  /** 「反映する」：ほかの人の更新を、この質問に取り込む */
  acceptRemote(qid: QuestionId): void;
  /** 回答ファイルの読み込み：ファイルにある質問だけを、共有の回答に上書きする（ない質問は、そのまま）。送るのは、room-sync（質問ごとの後勝ち） */
  importIntoRoom(answers: ReadonlyMap<string, Answer>): void;
  /** サーバーが、自分の変更（`sent`：送った回答）を受けた。それ以降に、直していなければ、「未送信」を外す */
  settleOps(sent: ReadonlyMap<QuestionId, Answer | undefined>, ack: OpsAck): void;

  /* 画面の部品 */
  notify(message: string, ms?: number): void;
  dismissToast(id: number): void;
  confirm(spec: ConfirmSpec): Promise<boolean>;
  alert(title: string, lines: readonly string[]): Promise<void>;
  openExport(): void;
  /** AI からのメッセージのパネルを開く（いちばん新しいメッセージは、既読にする） */
  openConversation(): void;
  settleOverlay(ok?: boolean): void;
  toggleSidebar(): void;
  openDrawer(): void;
  closeDrawer(): void;
}

export type AppStoreState = AppState & AppActions;
export type AppStore = StoreApi<AppStoreState>;

export interface AppDeps {
  readonly survey: Survey;
  readonly hash: SurveyHash;
  /** 前回の続き（localStorage）。なければ null */
  readonly saved: SavedProgress | null;
  /** 回答を最初から入れておく（HTML を作るときの --prefill）。保存した回答がないときだけ使う */
  readonly prefill: AnswerSheet | null;
  readonly storageWritable: boolean;
  readonly preferences: PreferenceStore;
  /** サーバーとつなぐとき（AI モード・ホスト型の配布）だけ。共同回答は `collab` */
  readonly api: SessionApi | null;
  /** ホスト型のとき（`api` か `collab` と一緒に）：`#oshiete-live` の締め切り */
  readonly host: { readonly deadline: string | null; readonly respondent?: Respondent } | null;
  /** 共同回答（`share:"collaborate"`）のとき：部屋との通信と、自分の名前の置き場 */
  readonly collab?: { readonly api: RoomApi; readonly names: NameStore } | null;
  readonly now?: () => Date;
}

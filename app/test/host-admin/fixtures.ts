// 管理 API の応答の見本（契約：docs/design.md「ホスト型」）。
export const survey = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'cafe',
  title: 'カフェの感想',
  share: 'distribute',
  status: 'open',
  effectiveStatus: 'open',
  expired: false,
  deadline: null,
  hash: 'h1',
  hasPassword: true,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-02T00:00:00.000Z',
  respondents: { total: 3, submitted: 2, partial: 1 },
  ...overrides,
});

export const XSS_TITLE = '<img src=x onerror=alert(1)>';

export const aggregate = {
  respondents: { total: 3, submitted: 2, partial: 1 },
  questions: [
    {
      id: 'q1',
      type: 'single',
      question: 'よく飲むのは？',
      n: 3,
      statuses: { answered: 3, unknown: 0, declined: 0, partial: 0, unanswered: 0, skipped: 0 },
      options: [
        { id: 'a', label: 'コーヒー', count: 2, percent: 66.7 },
        { id: 'b', label: '紅茶', count: 1, percent: 33.3 },
        { id: 'c', label: '水', count: 0, percent: 0 },
      ],
      texts: [{ respondent: 'ab12cd34', kind: 'other', text: '<b onclick=alert(1)>豆乳</b>' }],
    },
    {
      id: 'q2',
      type: 'scale',
      question: '満足度',
      n: 3,
      statuses: { answered: 2, unknown: 1, declined: 0, partial: 0, unanswered: 0, skipped: 0 },
      distribution: { '1': 0, '2': 0, '3': 1, '4': 2, '5': 0, '10': 1 },
      average: 4.5,
      median: 4,
      min: 3,
      max: 10,
      texts: [],
    },
    {
      id: 'q3',
      type: 'matrix',
      question: '表の質問',
      n: 1,
      statuses: {},
      rows: [
        {
          id: 'r1',
          label: '朝',
          columns: [
            { id: 'c1', label: '多い', count: 1 },
            { id: 'c2', label: '少ない', count: 0 },
          ],
        },
      ],
      texts: [],
    },
    { id: 'q4', type: 'text', question: 'ご意見', n: 0, statuses: {}, texts: [] },
    {
      id: 'q5',
      type: 'text',
      question: '自由記述',
      n: 1,
      statuses: {},
      texts: [{ respondent: 'ab12cd34', kind: 'answer', text: '1 行目\n<script>alert(1)</script>' }],
    },
  ],
};

/** 回答ファイル（AnswersDoc）の形で、1 件分を作る（サーバーが返す `doc` と同じ） */
export const answersDoc = (
  answers: readonly Record<string, unknown>[],
  extra: Record<string, unknown> = {},
): Record<string, unknown> => ({
  format: 'oshiete.answers/1',
  survey: { id: 'cafe', title: 'カフェの感想', round: 1, hash: 'h1' },
  status: 'complete',
  progress: {
    total: answers.length,
    requiredMissing: 0,
    answered: answers.length,
    unknown: 0,
    declined: 0,
    partial: 0,
    unanswered: 0,
    skipped: 0,
  },
  exportedAt: '2026-12-03T10:00:00.000Z',
  answers,
  ...extra,
});

/** 管理者の定義（`/responses` の応答に入っている） */
export const cafeDefinition = {
  id: 'cafe',
  title: 'カフェの感想',
  sections: [
    {
      id: 'main',
      title: '基本',
      questions: [
        { id: 'q1', type: 'single', title: 'よく飲むのは？', options: ['コーヒー', '紅茶'] },
        { id: 'q5', type: 'text', title: '自由記述' },
        { id: 'q6', type: 'text', title: '未回答の質問' },
      ],
    },
  ],
};

export const responses = {
  survey: cafeDefinition,
  hash: 'h1',
  share: 'distribute',
  responses: [
    {
      rid: 'ab12cd34',
      status: 'submitted',
      updatedAt: '2026-12-03T10:00:00.000Z',
      submittedAt: '2026-12-03T10:00:00.000Z',
      doc: answersDoc(
        [
          {
            id: 'q1',
            section: '基本',
            type: 'single',
            question: 'よく飲むのは？',
            status: 'answered',
            value: 'o1',
            text: 'コーヒー',
          },
          {
            id: 'q5',
            section: '基本',
            type: 'text',
            question: '自由記述',
            status: 'answered',
            value: '<img src=x onerror=alert(1)>',
            text: '<img src=x onerror=alert(1)>',
            comment: '<u>補足</u>',
          },
          { id: 'q6', section: '基本', type: 'text', question: '未回答の質問', status: 'unanswered' },
        ],
        { respondent: { name: '<i>匿名</i>' } },
      ),
    },
    {
      rid: 'ef56ab78',
      status: 'partial',
      updatedAt: '2026-12-03T11:00:00.000Z',
      submittedAt: null,
      doc: answersDoc([], { status: 'partial' }),
    },
  ],
};

/** 招待のアンケート（access:'invite'・パスワードなし・人数は invites に持つ） */
export const inviteSurvey = (overrides: Record<string, unknown> = {}): Record<string, unknown> =>
  survey({
    id: 'voice',
    title: '顧客の声',
    access: 'invite',
    hasPassword: false,
    respondents: { total: 1, submitted: 1, partial: 0 },
    invites: { total: 4, unopened: 1, opened: 1, answering: 1, submitted: 1, revoked: 0, expired: 0 },
    ...overrides,
  });

export const invitee = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'inv_a',
  name: '山田 太郎',
  status: 'unopened',
  createdAt: '2026-12-01T00:00:00.000Z',
  expiresAt: null,
  firstOpenedAt: null,
  lastOpenedAt: null,
  openCount: 0,
  submittedAt: null,
  revokedAt: null,
  ...overrides,
});

export const INVITEES = [
  invitee(),
  invitee({
    id: 'inv_b',
    name: '佐藤 花子',
    status: 'opened',
    firstOpenedAt: '2026-12-02T00:00:00.000Z',
    lastOpenedAt: '2026-12-02T00:00:00.000Z',
    openCount: 2,
  }),
  invitee({
    id: 'inv_c',
    name: '鈴木 一郎',
    status: 'answering',
    lastOpenedAt: '2026-12-03T00:00:00.000Z',
    openCount: 5,
  }),
  invitee({
    id: 'inv_d',
    name: '高橋 美咲',
    status: 'submitted',
    lastOpenedAt: '2026-12-04T00:00:00.000Z',
    openCount: 7,
    submittedAt: '2026-12-04T01:00:00.000Z',
    expiresAt: '2027-01-31T00:00:00.000Z',
  }),
];

/** URL（秘密）。テストは、これが、閉じたあとに、どこにも残らないことを確かめる */
export const URL_A = 'https://x.example/s/voice/i/SECRET_TOKEN_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
export const URL_B = 'https://x.example/s/voice/i/SECRET_TOKEN_BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

export const SECRET = 'osk_SECRETKEY_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

export const apiKey = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'key_a',
  name: 'Claude Code（自分の PC）',
  prefix: 'osk_Abc123',
  scope: 'full',
  createdAt: '2026-12-01T00:00:00.000Z',
  expiresAt: null,
  lastUsedAt: null,
  status: 'active',
  ...overrides,
});

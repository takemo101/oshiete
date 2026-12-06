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

export const responses = {
  survey: 'cafe',
  hash: 'h1',
  share: 'distribute',
  responses: [
    {
      rid: 'ab12cd34',
      status: 'submitted',
      updatedAt: '2026-12-03T10:00:00.000Z',
      submittedAt: '2026-12-03T10:00:00.000Z',
      doc: {
        format: 'oshiete.answers/1',
        respondent: { name: '<i>匿名</i>' },
        answers: [
          { id: 'q1', type: 'single', question: 'よく飲むのは？', status: 'answered', text: 'コーヒー' },
          {
            id: 'q5',
            type: 'text',
            question: '自由記述',
            status: 'answered',
            text: '<img src=x onerror=alert(1)>',
            comment: '<u>補足</u>',
          },
          { id: 'q6', type: 'text', question: '未回答の質問', status: 'unanswered' },
        ],
      },
    },
    {
      rid: 'ef56ab78',
      status: 'partial',
      updatedAt: '2026-12-03T11:00:00.000Z',
      submittedAt: null,
      doc: { answers: [] },
    },
  ],
};

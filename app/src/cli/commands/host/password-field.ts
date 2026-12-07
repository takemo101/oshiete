// 作ったパスワードを、出力に 1 回だけ出す欄（`host publish`・`host password`）。作らなかった（指定した・なし）ときは、何も足さない。

export const shownOnce = (password: string | undefined): Readonly<Record<string, string>> =>
  password === undefined
    ? {}
    : { password, passwordNote: 'このパスワードは、今回だけ表示します。回答者に伝えてください' };

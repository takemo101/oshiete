// 質問の DOM の id。題へのフォーカス・スクロールと、`aria-labelledby` が、同じ形を指すように、ここで 1 つだけ作る。
export const cardIdOf = (id: string): string => `q-${id}`;
export const titleIdOf = (id: string): string => `t-${id}`;

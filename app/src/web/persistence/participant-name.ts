// 共同回答の、自分の表示名を、このブラウザに覚える（キー `oshiete:name:v1`）。名前は、表示用で、識別ではない。
// 書けなくても、困らない（その場の画面では、そのまま使える）。localStorage は、オリジン（＝ホスト）ごとなので、「ホストごと」に覚えることになる。
const KEY = 'oshiete:name:v1';

export interface NameStore {
  /** 覚えた名前。一度も決めていなければ null（空の名前〔匿名〕を決めた場合は ''） */
  load(): string | null;
  save(name: string): void;
}

export function createBrowserNameStore(storage: Storage | null): NameStore {
  return {
    load() {
      if (!storage) return null;
      try {
        return storage.getItem(KEY);
      } catch (fault) {
        console.warn('oshiete: 名前を読めません', fault);
        return null;
      }
    },
    save(name) {
      if (!storage) return;
      try {
        storage.setItem(KEY, name);
      } catch (fault) {
        console.warn('oshiete: 名前を保存できません', fault);
      }
    },
  };
}

export function createMemoryNameStore(initial: string | null = null): NameStore {
  let current = initial;
  return {
    load: () => current,
    save: (name) => {
      current = name;
    },
  };
}

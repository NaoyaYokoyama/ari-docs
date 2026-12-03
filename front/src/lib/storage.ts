// この PC（ブラウザの localStorage）に覚える値の読み書き。
// 使えない環境（保存を止めたブラウザ・容量の超過など）でも画面は止めない: 読めなければ null、残せなければ何もしない。
// 個人の設定（FN0701-BR15）に入るものは、書いたあとに personalSettingsChanged() も呼ぶ（ここでは呼ばない）

export function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

// null なら消す
export function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, value);
    }
  } catch {
    // 残せなくても、開いている間は使える
  }
}

// JSON で残したもの。無い・読めない・壊れているなら null。中身の形は使う側で確かめる
export function readStorageJson(key: string): unknown {
  const text = readStorage(key);
  if (text === null) {
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export function writeStorageJson(key: string, value: unknown) {
  writeStorage(key, JSON.stringify(value));
}

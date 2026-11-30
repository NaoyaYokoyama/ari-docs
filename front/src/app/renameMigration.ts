// MIGRATION-0.6.0: 名前を ari-docs から ari-works に変えたとき（2026-11-30）、この PC のブラウザ・画面に保存した値
// （ログイン・管理者の PC の鍵・今の場所・運んでいる行など）のキーの「ari-docs」を「ari-works」に写す。
// ほかのモジュールが値を読む前に動くよう、main.tsx の一番先に読み込む。v0.6.0 の正式版で消す
const OLD = "ari-docs";
const NEW = "ari-works";

try {
  const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).filter(
    (key): key is string => key !== null && key.includes(OLD),
  );
  for (const key of keys) {
    const renamed = key.replace(OLD, NEW);
    const value = localStorage.getItem(key);
    if (value !== null && localStorage.getItem(renamed) === null) {
      localStorage.setItem(renamed, value);
    }
    localStorage.removeItem(key);
  }
} catch {
  // 保存を使えないときは何もしない（ログインし直せば使える）
}

export {};

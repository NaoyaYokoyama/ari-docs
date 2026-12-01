import "@/styles/global.css";

import { restorePersonalSettings } from "@/app/personalSettings";

// 個人の設定を戻している間も、前に選んだ配色で下地を描く（ダークのときに白く光らせない。正式には theme.ts が決める）
try {
  const theme = localStorage.getItem("theme");
  const dark = theme === "dark" || (theme !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
} catch {
  // 読めなければ theme.ts に任せる
}

// 個人の設定（この PC の ari-works に保存したもの。FN0701-BR15）を戻してから、画面を読み込んで描く
void restorePersonalSettings().finally(() => import("./start"));

import "@/styles/global.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { setBaseUrl } from "@/api/client";
import MobileApp from "@/mobile/MobileApp";

// スマホ用の画面（FN1201）。共有サーバーが /m/ で出すので、API は同じ場所に送る。
// 開発のとき（npm run dev の http://localhost:5173/m/）は、開発用のサーバーに送る
setBaseUrl(import.meta.env.DEV ? "http://localhost:8080" : "");

// 配色はスマホの設定に合わせる
const dark = window.matchMedia("(prefers-color-scheme: dark)");
const applyTheme = () => document.documentElement.classList.toggle("dark", dark.matches);
applyTheme();
dark.addEventListener("change", applyTheme);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MobileApp />
  </StrictMode>,
);

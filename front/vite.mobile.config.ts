import { defineConfig, mergeConfig } from "vite";

import base from "./vite.config.ts";

// スマホ用の画面（FN1201）。共有サーバーが /m/ で出す（back/src/api/mobile.rs が dist-mobile/ を埋め込む）。
// 開発のときは、ふつうの npm run dev のまま http://localhost:5173/m/ で開ける
export default mergeConfig(
  base,
  defineConfig({
    base: "/m/",
    build: {
      outDir: "dist-mobile",
      emptyOutDir: true,
      rollupOptions: { input: "m/index.html" },
    },
  }),
);

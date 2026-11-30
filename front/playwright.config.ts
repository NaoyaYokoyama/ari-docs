import { defineConfig } from "@playwright/test";

// 画面の自動のテスト（e2e/）。使い捨ての作業フォルダで個人用のサーバーを起動し（e2e/start-back.mjs）、
// 開発用の画面（Vite）を PC に入っている Chrome で操作する。`npm run e2e`
// 画面は 5173 番・サーバーは 8080 番（開発用のサーバーが受ける画面の場所と、画面がつなぐ先が決まっているため）。
// 手元で開発用のサーバー（cargo run）が動いていれば止めてから流す。開発用の画面（Docker）が動いていればそれを使う
export default defineConfig({
  testDir: "./e2e",
  // サーバーの DB を全部のテストで使うので、1 つずつ順に流す
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:5173",
    channel: "chrome",
    locale: "ja-JP",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "node e2e/start-back.mjs",
      url: "http://127.0.0.1:8080/api/server-info",
      // 初めは Rust のビルドから始まるので長く待つ
      timeout: 15 * 60_000,
      reuseExistingServer: false,
      stdout: "ignore",
      stderr: "pipe",
    },
    {
      command: "npm run dev -- --port 5173 --strictPort",
      url: "http://localhost:5173",
      timeout: 120_000,
      reuseExistingServer: !process.env.CI,
    },
  ],
});

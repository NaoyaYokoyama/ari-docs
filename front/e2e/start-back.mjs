// 画面のテストのためのサーバー（個人用）を、使い捨ての作業フォルダで起動する（playwright.config.ts から呼ぶ）。
// 作業フォルダは OS の一時フォルダに毎回作り直すので、開発用の DB（back/data/ari.db）・folder/ には触れない
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const back = resolve(here, "../../back");
const work = mkdtempSync(join(tmpdir(), "ari-works-e2e-"));
mkdirSync(join(work, "folder"));
mkdirSync(join(work, "data"));
// TOML の文字列に入れるので、Windows の \ は / にする
const slash = (path) => path.replaceAll("\\", "/");
writeFileSync(
  join(work, "config.toml"),
  [
    'mode = "local"',
    `folder_root = "${slash(join(work, "folder"))}"`,
    `database_path = "${slash(join(work, "data", "ari.db"))}"`,
    "port = 8080",
    // 文字認識のモデル（back/models）があれば使う（文字を読み取る道具 FN1008 の e2e）
    ...(existsSync(join(back, "models")) ? [`ocr_models_dir = "${slash(join(back, "models"))}"`] : []),
    "",
  ].join("\n"),
);
console.log(`e2e の作業フォルダ: ${work}`);

const child = spawn(
  "cargo",
  ["run", "--quiet", "--manifest-path", join(back, "Cargo.toml"), "--", join(work, "config.toml")],
  { stdio: "inherit", cwd: back },
);
const stop = () => child.kill("SIGINT");
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
child.on("exit", (code) => process.exit(code ?? 0));

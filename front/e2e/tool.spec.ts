import fs from "node:fs";

import { expect, test } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

// 時報（FN1003）: 時刻を足すと一覧に出て、画面を開き直しても残る
test("時報の時刻を足す", async ({ page }) => {
  await page.goto("/tool?tool=chime");
  await page.getByRole("button", { name: "時刻を足す" }).click();
  const list = page.getByRole("list", { name: "時報の一覧" });
  await list.getByRole("textbox", { name: "一言" }).fill("昼休み");
  await list.getByRole("textbox", { name: "時刻" }).fill("12:00");
  await page.reload();
  await expect(page.getByRole("list", { name: "時報の一覧" }).getByRole("textbox", { name: "一言" })).toHaveValue("昼休み");
});

// ポモドーロタイマー（FN1004）: 始めるとヘッダーに残りが出て、飛ばすと休憩になる
test("ポモドーロタイマーを始めて飛ばす", async ({ page }) => {
  await page.goto("/tool?tool=pomodoro");
  await expect(page.getByRole("timer")).toHaveText("25:00");
  await page.getByRole("button", { name: "始める" }).click();
  await expect(page.getByRole("button", { name: /^ポモドーロタイマー 集中 2[45]:/ })).toBeVisible();
  await page.getByRole("button", { name: "止める" }).click();
  await page.getByRole("button", { name: "飛ばす" }).click();
  await expect(page.getByRole("timer")).toHaveText("05:00");
  await expect(page.getByRole("button", { name: "休憩", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "集中", exact: true }).click();
  await expect(page.getByRole("timer")).toHaveText("25:00");
});

// PDF をまとめる（FN1005）: 2 つの PDF の一部のページをつなぎ、回して保存する
test("PDF をまとめる", async ({ page }) => {
  const make = async (pages: number) => {
    const document = await PDFDocument.create();
    for (let index = 0; index < pages; index += 1) {
      document.addPage([200, 300]);
    }
    return Buffer.from(await document.save());
  };
  await page.goto("/tool?tool=pdf");
  await page.locator("input[type=file]").setInputFiles([
    { name: "見積.pdf", mimeType: "application/pdf", buffer: await make(3) },
    { name: "請求.pdf", mimeType: "application/pdf", buffer: await make(2) },
  ]);
  await expect(page.getByRole("list", { name: "まとめる PDF" }).getByRole("listitem")).toHaveCount(2);
  await page.getByRole("textbox", { name: "「見積.pdf」の使うページ（例: 1-3,5）" }).fill("2-3");
  await page.getByRole("combobox", { name: "「請求.pdf」を回す" }).selectOption("90");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "PC に保存" }).click(),
  ]);
  const saved = await PDFDocument.load(fs.readFileSync(await download.path()));
  expect(saved.getPageCount()).toBe(4);
  expect(saved.getPage(3).getRotation().angle).toBe(90);
});

// スマホで開く（QR。FN1007）: 個人用（ローカルモード）ではスマホ用の画面は出ないので案内が出る。好きな文字は QR になる
test("QR コードを作る", async ({ page }) => {
  await page.goto("/tool?tool=qr");
  await expect(page.getByText(/スマホ用の画面は、共有サーバーで使っているときに出ます/)).toBeVisible();
  await page.getByRole("radio", { name: "好きな文字・URL" }).click();
  await page.getByRole("textbox", { name: "QR にする文字・URL" }).fill("https://example.com/会議室");
  await expect(page.getByRole("img", { name: "QR コード: https://example.com/会議室" })).toBeVisible();
});

// 文字を読み取る（FN1008）: 文字を描いた画像を選ぶと、読み取った文字が出る（モデルが無い環境では、その旨が出る）
test("画像の文字を読み取る", async ({ page }) => {
  await page.goto("/tool?tool=scan");
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 160;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, 640, 160);
    context.fillStyle = "#000";
    context.font = "48px sans-serif";
    context.fillText("請求書 2026", 40, 100);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.locator('input[type="file"]').setInputFiles({ name: "請求書.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  const result = page.getByRole("textbox", { name: "読み取った文字" }).or(page.getByText(/文字認識のモデルが見つかりません/));
  await expect(result).toBeVisible({ timeout: 60_000 });
  if (await page.getByRole("textbox", { name: "読み取った文字" }).isVisible()) {
    await expect(page.getByRole("textbox", { name: "読み取った文字" })).toHaveValue(/2026/);
  }
});

// 文字コードを調べる（FN1009）: Shift_JIS と UTF-8 のファイルを判定し、選んだものの中身を出す
test("文字コードを調べる", async ({ page }) => {
  await page.goto("/tool?tool=encoding");
  // 「日本語テスト」の Shift_JIS と、UTF-8（CRLF）
  const sjis = Buffer.from([0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea, 0x83, 0x65, 0x83, 0x58, 0x83, 0x67]);
  await page.locator('input[type="file"]').setInputFiles([
    { name: "古い.csv", mimeType: "text/csv", buffer: sjis },
    { name: "新しい.csv", mimeType: "text/csv", buffer: Buffer.from("名前,数\r\nりんご,3\r\n", "utf-8") },
  ]);
  const list = page.getByRole("list", { name: "調べたファイル" });
  await expect(list.getByRole("button", { name: /古い\.csv.*Shift_JIS/ })).toBeVisible();
  await expect(list.getByRole("button", { name: /新しい\.csv.*UTF-8（BOM なし）.*改行 CRLF/ })).toBeVisible();
  await expect(page.getByLabel("中身")).toHaveText("日本語テスト");
  await list.getByRole("button", { name: /新しい\.csv/ }).click();
  await expect(page.getByLabel("中身")).toContainText("りんご,3");
});

// Tool のファイルは、はじめは ari-works の Folder から選ぶ（FN1001-BR04）
test("Folder のファイルの文字コードを調べる", async ({ page }) => {
  await page.goto("/folder");
  const sjis = Buffer.from([0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea, 0x83, 0x65, 0x83, 0x58, 0x83, 0x67]);
  await page.locator("input[type=file]").first().setInputFiles({ name: "取引先一覧.csv", mimeType: "text/csv", buffer: sjis });
  await expect(page.getByRole("row", { name: /取引先一覧\.csv/ })).toBeVisible();

  await page.goto("/tool?tool=encoding");
  await page.getByRole("button", { name: "調べるファイルを選ぶ" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /取引先一覧\.csv/ }).click();
  await dialog.getByRole("button", { name: "1 件を使う" }).click();
  await expect(dialog).toHaveCount(0);
  const list = page.getByRole("list", { name: "調べたファイル" });
  await expect(list.getByRole("button", { name: /取引先一覧\.csv.*Shift_JIS/ })).toBeVisible();
  await expect(page.getByLabel("中身")).toHaveText("日本語テスト");

  // 作ったものは、はじめは Folder に保存する。同じ名前があれば「両方残す」で (2) を付ける
  for (const name of ["取引先一覧（UTF-8）.csv", "取引先一覧（UTF-8） (2).csv"]) {
    await page.getByRole("button", { name: "UTF-8（BOM 付き）で Folder に保存" }).click();
    const saveDialog = page.getByRole("dialog").filter({ hasText: "ここに保存" });
    await saveDialog.getByRole("button", { name: "ここに保存" }).click();
    if (name.includes("(2)")) {
      await page.getByRole("dialog").filter({ hasText: "同じ名前の項目があります" }).getByRole("button", { name: "両方残す" }).click();
    }
    await expect(page.getByText(`folder/${name} に保存しました`).first()).toBeVisible();
  }
  await page.getByRole("button", { name: "Folder で開く" }).click();
  await expect(page.getByRole("row", { name: /取引先一覧（UTF-8） \(2\)\.csv/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /取引先一覧（UTF-8）\.csv/ })).toBeVisible();
});

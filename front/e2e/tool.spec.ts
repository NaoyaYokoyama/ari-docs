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
    page.getByRole("button", { name: "1 つの PDF にして保存" }).click(),
  ]);
  const saved = await PDFDocument.load(fs.readFileSync(await download.path()));
  expect(saved.getPageCount()).toBe(4);
  expect(saved.getPage(3).getRotation().angle).toBe(90);
});

// 議事録（FN1006）: Wiki に残し、やることが自分のタスクになる
test("議事録を Wiki に残してタスクにする", async ({ page }) => {
  await page.goto("/tool?tool=minutes");
  await page.getByRole("textbox", { name: "会議の名前" }).fill("定例会議");
  await page.getByRole("textbox", { name: "決まったこと 1" }).fill("来月から週 1 回にする");
  await page.getByRole("textbox", { name: "やること 1", exact: true }).fill("議題の案をまとめる");
  await page.getByRole("textbox", { name: "やること 1 の期限" }).fill("2030-01-10");
  await page.getByRole("button", { name: "Wikiに残す" }).click();
  await expect(page.getByRole("status")).toContainText("タスクを 1 件作りました");
  await expect(page.getByRole("main")).toContainText("来月から週 1 回にする");
  await page.goto("/task");
  await expect(page.getByText("議題の案をまとめる")).toBeVisible();
});

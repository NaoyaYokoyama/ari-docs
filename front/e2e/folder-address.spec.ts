import { expect, test } from "@playwright/test";

// 場所の入力（FN0301-BR40）。ファイルのパスを入れると入っているフォルダを開いて選び、フォルダのパスなら中を開く
test("場所を入れて、フォルダの中のファイルを選ぶ", async ({ page }) => {
  await page.goto("/folder");
  await page.getByRole("button", { name: "新しいフォルダ" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "名前" }).fill("場所の試し");
  await dialog.getByRole("button", { name: "作成" }).click();
  await page.getByRole("row", { name: /場所の試し/ }).dblclick();
  await page.locator("input[type=file]").first().setInputFiles({
    name: "手順.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("手順の中身"),
  });
  await expect(page.getByRole("row", { name: /手順\.txt/ })).toBeVisible();
  await page.getByRole("complementary").getByRole("button", { name: "folder", exact: true }).click();
  await expect(page.getByRole("row", { name: /場所の試し/ })).toBeVisible();

  // ファイルのパス: 入っているフォルダを開いて選ぶ
  await page.keyboard.press("Control+l");
  await page.getByRole("textbox", { name: "場所" }).fill("folder/場所の試し/手順.txt");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("row", { name: /手順\.txt/ })).toHaveAttribute("aria-selected", "true");

  // フォルダのパス: 一番上から入れると、そのフォルダの中を開く
  await page.getByRole("complementary").getByRole("button", { name: "folder", exact: true }).click();
  await expect(page.getByRole("row", { name: /場所の試し/ })).toBeVisible();
  await page.keyboard.press("Control+l");
  await page.getByRole("textbox", { name: "場所" }).fill("場所の試し");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("row", { name: /手順\.txt/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /場所の試し/ })).toHaveCount(0);
});

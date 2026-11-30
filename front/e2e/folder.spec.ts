import { expect, test } from "@playwright/test";

// フォルダを作り、ファイルを上げ、削除してゴミ箱から戻し、ホームの名前の検索で見つける
test("フォルダを作り、ファイルを削除してゴミ箱から戻す", async ({ page }) => {
  await page.goto("/folder");
  await page.getByRole("button", { name: "新しいフォルダ" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "名前" }).fill("議事録");
  await dialog.getByRole("button", { name: "作成" }).click();
  await expect(page.getByRole("row", { name: /議事録/ })).toBeVisible();

  await page.locator("input[type=file]").first().setInputFiles({
    name: "見積.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("見積りの中身"),
  });
  const row = page.getByRole("row", { name: /見積\.txt/ });
  await expect(row).toBeVisible();

  await row.click();
  await page.keyboard.press("Delete");
  await expect(row).toHaveCount(0);

  await page.getByRole("button", { name: "ゴミ箱", exact: true }).click();
  const trash = page.getByRole("grid", { name: "ゴミ箱の中のもの" });
  await trash.getByRole("checkbox", { name: "「見積.txt」を選ぶ" }).check();
  await page.getByRole("button", { name: "元に戻す" }).click();
  await expect(trash.getByRole("row", { name: /見積\.txt/ })).toHaveCount(0);

  await page.getByRole("complementary").getByRole("button", { name: "folder", exact: true }).click();
  await expect(page.getByRole("row", { name: /見積\.txt/ })).toBeVisible();

  // 戻したファイルは、ファイルの見張りが数秒で登録する（FN0301）。登録されるまで探し直す
  await page.goto("/");
  const search = page.getByPlaceholder(/を検索/);
  const found = page.getByRole("main").getByText("見積.txt").first();
  await expect(async () => {
    await search.fill("見積");
    await search.press("Enter");
    await expect(found).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
});

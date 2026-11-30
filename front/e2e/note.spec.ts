import { expect, test } from "@playwright/test";

// Note を作って本文を保存し、読み込み直しても残っていて、ホームの検索で見つかる
test("Note を作って保存し、検索で見つける", async ({ page }) => {
  await page.goto("/note");
  await page.getByRole("button", { name: "新しいNote", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "タイトル" }).fill("週の予定");
  await dialog.getByRole("button", { name: "作成" }).click();
  await expect(page.getByRole("status")).toContainText("Noteを作成しました");

  const body = page.getByRole("main").getByRole("textbox").last();
  await body.click();
  await body.fill("月曜は見積りの見直し");
  await page.getByRole("button", { name: /^保存/ }).click();
  await expect(page.getByRole("main")).toContainText("保存済");

  await page.reload();
  await page.getByRole("button", { name: /^週の予定/ }).click();
  await expect(page.getByRole("main")).toContainText("月曜は見積りの見直し");

  await page.goto("/");
  const search = page.getByPlaceholder(/を検索/);
  await search.fill("週の予定");
  await search.press("Enter");
  await expect(page.getByRole("main").getByText("週の予定").first()).toBeVisible();
});

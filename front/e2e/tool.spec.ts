import { expect, test } from "@playwright/test";

// Tool のマインドマップ（FN1002）: 作って開き、キーで子と隣を足し、保存した本文が箇条書きになる
test("マインドマップで組み立てると本文が箇条書きになる", async ({ page }) => {
  await page.goto("/tool");
  await page.getByRole("textbox", { name: "テーマ" }).fill("新しい企画");
  await page.getByRole("button", { name: "作って開く" }).click();

  const tree = page.getByRole("tree", { name: "マインドマップ" });
  await expect(tree.getByRole("treeitem", { name: "新しい企画" })).toBeVisible();

  await tree.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.type("目的");
  await page.keyboard.press("Enter");
  await expect(tree.getByRole("treeitem", { name: "目的" })).toBeVisible();

  await page.keyboard.press("Enter");
  await page.keyboard.type("予算");
  await page.keyboard.press("Enter");

  await tree.getByRole("treeitem", { name: "目的" }).click();
  await page.keyboard.press("Tab");
  await page.keyboard.type("売上を増やす");
  await page.keyboard.press("Enter");
  await expect(tree.getByRole("treeitem", { name: "売上を増やす" })).toBeVisible();
  await page.screenshot({ path: "test-results/mindmap.png" });

  await page.keyboard.press("Control+s");
  await expect(page.getByText("保存済")).toBeVisible();

  await page.getByRole("button", { name: "編集", exact: true }).click();
  await expect(page.locator("textarea").first()).toHaveValue("- 目的\n  - 売上を増やす\n- 予算\n");
});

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

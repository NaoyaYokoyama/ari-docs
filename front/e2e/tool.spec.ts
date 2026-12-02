import { expect, test } from "@playwright/test";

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

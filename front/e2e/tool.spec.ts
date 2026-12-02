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

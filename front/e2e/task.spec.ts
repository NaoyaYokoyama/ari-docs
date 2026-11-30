import { expect, test } from "@playwright/test";

// タスクを足すと未着手に並び、読み込み直しても残っている
test("タスクを足す", async ({ page }) => {
  await page.goto("/task");
  const input = page.getByPlaceholder(/新しいタスク/);
  await input.fill("請求書を送る");
  await input.press("Enter");
  await expect(page.getByText("請求書を送る")).toBeVisible();
  await expect(page.getByText(/未着手 1/)).toBeVisible();

  await page.reload();
  await expect(page.getByText("請求書を送る")).toBeVisible();
});

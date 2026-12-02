import { expect, test } from "@playwright/test";

// 表のページ（FN1101）: 作って列を決め、表で値を入れ、ボードで状態を移し、カレンダーで期限の日に出る
test("表のページで行を足し、ボードとカレンダーで見る", async ({ page }) => {
  await page.goto("/table");
  await page.getByRole("button", { name: "新しい表のページ" }).first().click();
  const title = page.getByRole("textbox", { name: "表の名前" });
  await title.fill("案件");
  await title.press("Enter");
  await expect(page.getByRole("complementary").getByRole("button", { name: "案件" })).toBeVisible();

  // 列を足す（金額・数）
  await page.getByRole("button", { name: "列", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "列を足す" }).click();
  await dialog.getByRole("textbox", { name: "列 3 の名前" }).fill("金額");
  await dialog.getByRole("combobox", { name: "列 3 の種類" }).selectOption("number");
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(page.getByRole("columnheader", { name: "金額" })).toBeVisible();

  // 行を足して値を入れる
  await page.getByRole("button", { name: "行を足す" }).click();
  const row = page.getByRole("row").nth(1);
  await row.getByRole("textbox", { name: "名前" }).fill("A 社の見積り");
  await row.getByRole("textbox", { name: "金額" }).fill("120000");
  await row.getByRole("textbox", { name: "金額" }).press("Enter");
  await row.getByRole("combobox", { name: "状態" }).selectOption("進行中");
  const now = new Date();
  const due = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-15`;
  await row.getByRole("textbox", { name: "期限" }).fill(due);

  // 読み込み直しても残る
  await page.reload();
  await expect(page.getByRole("row").nth(1).getByRole("textbox", { name: "金額" })).toHaveValue("120000");

  // ボード: 進行中の列にあり、完了へ移せる
  await page.getByRole("group", { name: "見方" }).getByRole("button", { name: "ボード" }).click();
  await expect(page.getByRole("region", { name: "進行中" })).toContainText("A 社の見積り");
  await page.getByRole("region", { name: "進行中" }).getByRole("button", { name: /A 社の見積り/ }).dragTo(page.getByRole("region", { name: "完了" }));
  await expect(page.getByRole("region", { name: "完了" })).toContainText("A 社の見積り");

  // カレンダー: 期限の日に出る。押すと行が開き、本文を書ける
  await page.getByRole("group", { name: "見方" }).getByRole("button", { name: "カレンダー" }).click();
  await page.getByRole("button", { name: "A 社の見積り" }).click();
  await page.getByRole("textbox", { name: "本文" }).click();
  await page.keyboard.type("先方の担当は山田さん");
  await page.getByRole("dialog").getByRole("button", { name: "閉じる", exact: true }).click();
  await page.getByRole("button", { name: "A 社の見積り" }).click();
  await expect(page.getByRole("dialog")).toContainText("先方の担当は山田さん");
  await page.getByRole("dialog").getByRole("button", { name: "閉じる", exact: true }).click();
  const sheetId = new URL(page.url()).searchParams.get("sheet");

  // ホームの検索で、行の本文から見つかり、押すと行が開く（FN1101-BR10）
  await page.goto("/");
  const search = page.getByPlaceholder(/を検索/);
  await search.fill("山田さん");
  await search.press("Enter");
  await page.getByRole("main").getByRole("button", { name: /案件 \/ A 社の見積り/ }).click();
  await expect(page.getByRole("dialog")).toContainText("先方の担当は山田さん");

  // ari:// のリンクを探して開く（Ctrl+P）に貼ると、表のページが開く
  await page.goto("/");
  await page.getByRole("button", { name: /探して開く/ }).click();
  await page.keyboard.insertText(`ari://table/${sheetId}`);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/table\\?sheet=${sheetId}`));
  await expect(page.getByRole("textbox", { name: "表の名前" })).toHaveValue("案件");
});

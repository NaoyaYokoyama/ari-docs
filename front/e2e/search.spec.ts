import { expect, type Page, test } from "@playwright/test";

async function create(page: Page, kind: "Note" | "Wiki", title: string) {
  await page.goto(kind === "Note" ? "/note" : "/wiki");
  await page.getByRole("button", { name: `新しい${kind}`, exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "タイトル" }).fill(title);
  await dialog.getByRole("button", { name: "作成" }).click();
  await expect(page.getByText(`${kind}を作成しました`)).toBeVisible();
}

// 探す場所（FN0201-BR09）: すべてなら Note も Wiki も出て、場所ごとの件数が出る。Wiki にすると Wiki だけになり、次に開いても覚えている
test("探す場所を Wiki にすると Wiki だけが出る", async ({ page }) => {
  await create(page, "Note", "春の合宿メモ");
  await create(page, "Wiki", "春の合宿しおり");

  await page.goto("/");
  const areas = page.getByRole("group", { name: "探す場所" });
  await expect(areas.getByRole("button", { name: "すべて" })).toHaveAttribute("aria-pressed", "true");
  const search = page.getByPlaceholder(/を検索/);
  await search.fill("春の合宿");
  await search.press("Enter");
  const main = page.getByRole("main");
  await expect(main.getByText("春の合宿メモ")).toBeVisible();
  await expect(main.getByText("春の合宿しおり")).toBeVisible();
  await expect(page.getByRole("group", { name: "場所ごとの件数" }).getByRole("button", { name: "Wiki 1 件" })).toBeVisible();

  await areas.getByRole("button", { name: "Wiki" }).click();
  await expect(areas.getByRole("button", { name: "Wiki" })).toHaveAttribute("aria-pressed", "true");
  await expect(main.getByText("春の合宿しおり")).toBeVisible();
  await expect(main.getByText("春の合宿メモ")).toHaveCount(0);
  // Wiki のときはファイルの種類の絞り込みは出さない
  await expect(page.getByRole("button", { name: /種類: すべて/ })).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole("group", { name: "探す場所" }).getByRole("button", { name: "Wiki" })).toHaveAttribute("aria-pressed", "true");
});

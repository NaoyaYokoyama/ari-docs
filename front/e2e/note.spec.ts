import { expect, test } from "@playwright/test";

// Note を作って本文を保存し、読み込み直しても残っていて、ホームの検索で見つかる
test("Note を作って保存し、検索で見つける", async ({ page }) => {
  await page.goto("/note");
  await page.getByRole("button", { name: "新しいNote", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "タイトル" }).fill("週の予定");
  await dialog.getByRole("button", { name: "作成" }).click();
  await expect(page.getByText("Noteを作成しました")).toBeVisible();

  const body = page.getByRole("textbox", { name: "本文" });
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

// 見たまま書ける編集（FN0404-BR11）: 記号を隠して仕上がりの見た目で出し、/ のメニューで部品を入れ、
// チェックボックスを押して付けられる。中身は Markdown のまま残る
test("見たまま書いて、Markdown で残る", async ({ page }) => {
  await page.goto("/note");
  await page.getByRole("button", { name: "新しいNote", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "タイトル" }).fill("見たままの練習");
  await dialog.getByRole("button", { name: "作成" }).click();
  await page.getByRole("group", { name: "表示" }).getByRole("button", { name: "編集" }).click();
  // 見たままのときは分割が無い
  await expect(page.getByRole("group", { name: "表示" }).getByRole("button", { name: "分割" })).toHaveCount(0);

  const body = page.getByRole("textbox", { name: "本文" });
  await body.click();
  await page.keyboard.type("# 買い物\n");
  await page.keyboard.type("- [ ] 牛乳\n");
  // 空の項目で Enter を押すと箇条書きが終わる
  await page.keyboard.press("Enter");
  await page.keyboard.type("/hyou");
  await expect(page.getByRole("option", { name: /^表/ })).toHaveAttribute("aria-selected", "true");
  // メニューが出た直後の Enter は受けない（打ち続けたときに誤って選ばないため。CodeMirror の決まり）
  await page.waitForTimeout(150);
  await page.keyboard.press("Enter");
  // 表の外へ出ると、表が描かれる
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\n\n**大事**な話\n\n> [!WARNING]\n気をつける\n");

  const editor = page.locator(".cm-content");
  // 見出しの # と太字の ** は、カーソルの無い行では隠れる
  await expect(editor.locator(".cm-v-h1")).toHaveText("買い物");
  await expect(editor.locator(".cm-v-rendered table")).toBeVisible();
  await page.getByRole("checkbox", { name: /未済/ }).click();
  await expect(page.getByRole("checkbox", { name: /済み/ })).toBeChecked();
  await page.screenshot({ path: "test-results/visual-editor.png" });

  await page.getByRole("button", { name: /^保存/ }).click();
  await expect(page.getByRole("main")).toContainText("保存済");
  // 中身は Markdown（プレビューで同じものが出る）
  await page.getByRole("group", { name: "表示" }).getByRole("button", { name: "プレビュー" }).click();
  await expect(page.getByRole("main").getByRole("heading", { name: "買い物" })).toBeVisible();
  await expect(page.getByRole("main").locator(".wmde-markdown input[type=checkbox]")).toBeChecked();
  await expect(page.getByRole("main").locator(".wmde-markdown table")).toBeVisible();
  await expect(page.getByRole("main").locator(".wmde-markdown strong")).toHaveText("大事");
  // 注意書きの見出しは日本語で出る
  await expect(page.getByRole("main").locator(".markdown-alert-title")).toHaveText("注意");
});

// テンプレート（FN0401-BR16）: はじめのものが「テンプレート」フォルダに入っていて、作るときに選ぶとその形で作る
test("テンプレートから Note を作る", async ({ page }) => {
  await page.goto("/note");
  await page.getByRole("button", { name: "新しいNote", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const templates = dialog.getByRole("radiogroup", { name: "テンプレート" });
  await templates.getByRole("radio", { name: "調査メモ" }).click();
  await dialog.getByRole("textbox", { name: "タイトル" }).fill("回線が遅い件");
  await dialog.getByRole("button", { name: "作成" }).click();
  await expect(page.getByText("Noteを作成しました")).toBeVisible();
  await expect(page.getByRole("main")).toContainText("わかったこと");
});

// 図の書き方の手引き（FN0404-BR12）: 書式の「図」から開き、種類を選んで例を本文に入れる
test("図の書き方を見て、例を入れる", async ({ page }) => {
  await page.goto("/note");
  await page.getByRole("button", { name: "新しいNote", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "タイトル" }).fill("図の練習");
  await dialog.getByRole("button", { name: "作成" }).click();
  await expect(page.getByText("Noteを作成しました")).toBeVisible();

  await page.getByRole("textbox", { name: "本文" }).click();
  await page.getByRole("button", { name: "図", exact: true }).click();
  await page.getByRole("menuitem", { name: "図の書き方を見る" }).click();
  const guide = page.getByRole("dialog");
  await guide.getByRole("button", { name: /^シーケンス図/ }).click();
  await expect(guide.getByRole("table", { name: "よく使う書き方" })).toContainText("participant");
  await expect(guide.getByLabel("図の見本").locator("svg")).toBeVisible();
  await guide.getByRole("button", { name: "この例を入れる" }).click();
  await expect(guide).toHaveCount(0);
  // 見たまま書くエディタでは図として描かれるので、図の中の文字で確かめる
  await expect(page.getByRole("textbox", { name: "本文" })).toContainText("請求書の発行を頼む");
});

// 作る場所（FN0401-BR19）: 作成のダイアログで場所を選ぶと、そのフォルダに入る
test("作る場所を選んで Note を作る", async ({ page }) => {
  await page.goto("/note");
  await page.getByRole("button", { name: /^新しいフォルダ/ }).first().click();
  const folderDialog = page.getByRole("dialog");
  await folderDialog.getByLabel("フォルダの名前").fill("会議メモ");
  await folderDialog.getByRole("button", { name: "作成" }).click();
  await expect(folderDialog).toHaveCount(0);

  await page.getByRole("button", { name: "新しいNote", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "変更" }).click();
  await dialog.getByRole("navigation", { name: "選んでいる場所" }).getByRole("button", { name: "一番上" }).click();
  await dialog.getByRole("list", { name: "中のフォルダ" }).getByRole("button", { name: /会議メモ/ }).click();
  await dialog.getByRole("button", { name: "ここに作る" }).click();
  await expect(dialog.getByText("一番上 › 会議メモ")).toBeVisible();
  await dialog.getByRole("textbox", { name: "タイトル" }).fill("定例の振り返り");
  await dialog.getByRole("button", { name: "作成" }).click();
  await expect(page.getByText("Noteを作成しました")).toBeVisible();

  // 左の一覧で、そのフォルダが開いて 1 件入っている
  await expect(page.getByRole("button", { name: /会議メモ\s*1/ })).toHaveAttribute("aria-expanded", "true");
});

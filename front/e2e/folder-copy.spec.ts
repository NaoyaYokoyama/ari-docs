/// <reference lib="dom" />
// ↑ page.evaluate の中は画面（ブラウザ）で動くため
import { expect, type Page, test } from "@playwright/test";

// 行を同じフォルダ（一覧の空いているところ）へ落とす。Ctrl ならコピー、Ctrl なし（移す）は何もしない（FN0301-BR20）。
// ほかのタブ・ウィンドウの同じフォルダへ Ctrl で落としても何も起きなかった（2026-12-02）。
// 行のドラッグはマウスでは再現しにくいので、画面の部品にドラッグの知らせを直に送る
async function dropOnSameFolder(page: Page, name: string, ctrlKey: boolean) {
  await page.evaluate(
    ({ name, ctrlKey }) => {
      const source = Array.from(document.querySelectorAll<HTMLElement>('[draggable="true"]')).find((element) =>
        element.textContent?.includes(name),
      );
      const list = source?.closest<HTMLElement>("[data-node-list]");
      if (!source || !list) {
        throw new Error("行か一覧が見つかりません");
      }
      const dataTransfer = new DataTransfer();
      const init = { bubbles: true, cancelable: true, dataTransfer, ctrlKey };
      source.dispatchEvent(new DragEvent("dragstart", init));
      list.dispatchEvent(new DragEvent("dragover", init));
      list.dispatchEvent(new DragEvent("drop", init));
      source.dispatchEvent(new DragEvent("dragend", init));
    },
    { name, ctrlKey },
  );
}

test("同じフォルダへ Ctrl を押して落とすとコピーができる", async ({ page }) => {
  await page.goto("/folder");
  await page.locator("input[type=file]").first().setInputFiles({
    name: "複写.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("複写の中身"),
  });
  await expect(page.getByRole("row", { name: /複写\.txt/ })).toBeVisible();
  const copied = page.getByRole("row", { name: /複写 - コピー\.txt/ });

  await dropOnSameFolder(page, "複写.txt", false);
  await page.waitForTimeout(1_000);
  await expect(copied).toHaveCount(0);

  await dropOnSameFolder(page, "複写.txt", true);
  await expect(copied).toBeVisible();
});

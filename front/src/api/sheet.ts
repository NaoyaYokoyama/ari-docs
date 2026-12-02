import { get, post } from "@/api/client";
import type { Sheet, SheetColumn, SheetRow, SheetSummary } from "@/types/sheet";

// 表のページ（軽いデータベース。FN1101）。全員が見る・変える
export function getSheets() {
  return get<SheetSummary[]>("/api/sheets");
}

export function getSheet(sheetId: string) {
  return get<Sheet>(`/api/sheet/${sheetId}`);
}

export function createSheet(title: string) {
  return post<Sheet>("/api/sheets/create", { title });
}

// 変えるものだけ送る
export function updateSheet(sheetId: string, changes: { title?: string; columns?: SheetColumn[] }) {
  return post<Sheet>("/api/sheets/update", { sheetId, ...changes });
}

export function deleteSheet(sheetId: string) {
  return post("/api/sheets/delete", { sheetId });
}

type RowChanges = { title?: string; values?: Record<string, string | number | boolean | null>; body?: string };

export function createSheetRow(sheetId: string, changes: RowChanges = {}) {
  return post<SheetRow>("/api/sheets/rows/create", { sheetId, ...changes });
}

// values は送った列だけを変える（null・空の文字はその列を空にする）
export function updateSheetRow(rowId: string, changes: RowChanges) {
  return post<SheetRow>("/api/sheets/rows/update", { rowId, ...changes });
}

export function deleteSheetRow(rowId: string) {
  return post("/api/sheets/rows/delete", { rowId });
}

export function reorderSheetRows(sheetId: string, rowIds: string[]) {
  return post("/api/sheets/rows/order", { sheetId, rowIds });
}

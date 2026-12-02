// 表のページ（軽いデータベース。FN1101）。サーバーの service/sheet.rs と同じ形

// 列の種類。文字・数・日付・選択・チェック・人
export type ColumnType = "text" | "number" | "date" | "select" | "check" | "person";

export type SheetColumn = {
  id: string;
  name: string;
  type: ColumnType;
  // 選択の列の選択肢（並びのとおりにボードの列になる）
  options: string[];
};

// 列 ID → 値（文字・数・日付 YYYY-MM-DD・選択肢の名前・true/false・人の名前）。空の列は入っていない
export type SheetValues = Record<string, string | number | boolean>;

export type SheetRow = {
  rowId: string;
  title: string;
  values: SheetValues;
  body: string;
  sortOrder: number;
  updatedAt: string;
  updatedBy: string;
};

export type SheetSummary = {
  sheetId: string;
  title: string;
  rowCount: number;
  updatedAt: string;
  updatedBy: string;
};

export type Sheet = {
  sheetId: string;
  title: string;
  columns: SheetColumn[];
  rows: SheetRow[];
  updatedAt: string;
  updatedBy: string;
};

import type { ColumnType, SheetColumn, SheetRow } from "@/types/sheet";

// 表のページ（FN1101）の値の扱い

export const COLUMN_TYPES: { value: ColumnType; label: string; hint: string }[] = [
  { value: "text", label: "文字", hint: "メモ・URL など" },
  { value: "number", label: "数", hint: "金額・個数など" },
  { value: "date", label: "日付", hint: "カレンダーで見られます" },
  { value: "select", label: "選択", hint: "決めた選択肢から選びます。ボードで見られます" },
  { value: "check", label: "チェック", hint: "済み・未済など" },
  { value: "person", label: "人", hint: "担当の人の名前" },
];

export const columnTypeLabel = (type: ColumnType) => COLUMN_TYPES.find((item) => item.value === type)?.label ?? type;

export function newColumnId() {
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// 一覧・カードに出す文字
export function formatValue(column: SheetColumn, row: SheetRow) {
  const value = row.values[column.id];
  if (value === undefined || value === "") {
    return "";
  }
  if (column.type === "check") {
    return value === true ? "✓" : "";
  }
  if (column.type === "number" && typeof value === "number") {
    return value.toLocaleString("ja-JP");
  }
  if (column.type === "date" && typeof value === "string") {
    return value.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$1/$2/$3");
  }
  return String(value);
}

// 選択肢の色（並びの順に回す）。ボードの列・表の中の選択肢に使う
const OPTION_COLORS = [
  "bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200",
  "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200",
  "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200",
  "bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200",
  "bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-200",
  "bg-slate-200 text-slate-800 dark:bg-slate-700/60 dark:text-slate-200",
];

export function optionColor(column: SheetColumn, option: string) {
  const index = column.options.indexOf(option);
  return OPTION_COLORS[(index < 0 ? 0 : index) % OPTION_COLORS.length];
}

// 並べ替え（表の見出しを押す）。空は後ろ
export function compareRows(column: SheetColumn | "title", direction: 1 | -1) {
  return (a: SheetRow, b: SheetRow) => {
    const left = column === "title" ? a.title : a.values[column.id];
    const right = column === "title" ? b.title : b.values[column.id];
    const emptyLeft = left === undefined || left === "";
    const emptyRight = right === undefined || right === "";
    if (emptyLeft || emptyRight) {
      return emptyLeft === emptyRight ? 0 : emptyLeft ? 1 : -1;
    }
    if (column !== "title" && column.type === "select") {
      return (column.options.indexOf(String(left)) - column.options.indexOf(String(right))) * direction;
    }
    if (typeof left === "number" && typeof right === "number") {
      return (left - right) * direction;
    }
    if (typeof left === "boolean" && typeof right === "boolean") {
      return (Number(left) - Number(right)) * direction;
    }
    return String(left).localeCompare(String(right), "ja") * direction;
  };
}

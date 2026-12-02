import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Maximize2, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { twMerge } from "tailwind-merge";

import Button from "@/components/common/Button";
import IconButton from "@/components/common/IconButton";
import CellEditor from "@/pages/table/CellEditor";
import { compareRows, formatValue, optionColor } from "@/pages/table/sheetValues";
import type { Sheet, SheetColumn, SheetRow } from "@/types/sheet";

// 表のページ（FN1101）の見方。表・ボード・カレンダー

type Values = Record<string, string | number | boolean | null>;

type ViewProps = {
  sheet: Sheet;
  onOpen: (row: SheetRow) => void;
  onChange: (rowId: string, changes: { title?: string; values?: Values }) => Promise<void>;
  onCreate: (values?: Values) => void;
  onDelete: (row: SheetRow) => void;
};

const TITLE_COLUMN: SheetColumn = { id: "title", name: "名前", type: "text", options: [] };

// ---- 表 ----

export function TableView({ sheet, onOpen, onChange, onCreate, onDelete }: ViewProps) {
  // 見出しを押すと並べ替える（もう一度で逆、3 回目で元の並び）。この画面の中だけ
  const [sort, setSort] = useState<{ id: string; direction: 1 | -1 } | null>(null);
  const sortColumn = sort && (sort.id === "title" ? "title" : sheet.columns.find((column) => column.id === sort.id));
  const rows = sort && sortColumn ? [...sheet.rows].sort(compareRows(sortColumn, sort.direction)) : sheet.rows;

  const toggleSort = (id: string) =>
    setSort((current) =>
      current?.id !== id ? { id, direction: 1 } : current.direction === 1 ? { id, direction: -1 } : null,
    );
  const header = (column: SheetColumn) => (
    <th key={column.id} scope="col" className="border-b border-r border-border p-0 text-left font-medium">
      <button
        type="button"
        onClick={() => toggleSort(column.id)}
        title="押すと並べ替えます"
        className="flex w-full items-center gap-1 px-2 py-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <span className="truncate">{column.name}</span>
        {sort?.id === column.id && (sort.direction === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
      </button>
    </th>
  );

  return (
    <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
      <table className="min-w-full border-separate border-spacing-0 border-l border-t border-border text-sm">
        <thead className="sticky top-0 z-10 bg-background">
          <tr>
            {header(TITLE_COLUMN)}
            {sheet.columns.map(header)}
            <th className="w-16 border-b border-r border-border" aria-label="操作" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.rowId} className="group">
              <td className="min-w-48 border-b border-r border-border p-0">
                <CellEditor
                  column={TITLE_COLUMN}
                  value={row.title}
                  onChange={(value) => void onChange(row.rowId, { title: typeof value === "string" ? value : "" })}
                />
              </td>
              {sheet.columns.map((column) => (
                <td
                  key={column.id}
                  className={twMerge(
                    "border-b border-r border-border p-0",
                    column.type === "check" ? "w-16" : column.type === "date" ? "w-40" : "min-w-32",
                  )}
                >
                  <CellEditor
                    column={column}
                    value={row.values[column.id]}
                    onChange={(value) => void onChange(row.rowId, { values: { [column.id]: value } })}
                  />
                </td>
              ))}
              <td className="border-b border-r border-border px-1">
                <div className="flex items-center opacity-60 group-hover:opacity-100 group-focus-within:opacity-100">
                  <IconButton label={`「${row.title || "名前なし"}」を開く（本文）`} onClick={() => onOpen(row)}>
                    <Maximize2 size={14} />
                  </IconButton>
                  <IconButton
                    label="行を消す"
                    onClick={() => onDelete(row)}
                    className="hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 size={14} />
                  </IconButton>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Button variant="secondary" size="sm" className="mt-3" onClick={() => onCreate()}>
        <Plus size={14} />
        行を足す
      </Button>
    </div>
  );
}

// ---- ボード（選択の列ごとに並べる） ----

export function BoardView({ sheet, onOpen, onChange, onCreate, groupBy }: ViewProps & { groupBy: SheetColumn | null }) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  if (!groupBy) {
    return <ViewHint>ボードで見るには、「列」から種類が「選択」の列を足してください（例: 状態 = 未着手・進行中・完了）</ViewHint>;
  }
  const lanes = [...groupBy.options, ""];
  const shown = sheet.columns.filter((column) => column.id !== groupBy.id && column.type !== "check").slice(0, 3);

  return (
    <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto px-5 py-4">
      {lanes.map((lane) => {
        const rows = sheet.rows.filter((row) => (row.values[groupBy.id] ?? "") === lane);
        return (
          <section
            key={lane || "（なし）"}
            aria-label={lane || "（なし）"}
            onDragOver={(event) => {
              if (dragging) {
                event.preventDefault();
                setOver(lane);
              }
            }}
            onDragLeave={() => setOver(null)}
            onDrop={(event) => {
              event.preventDefault();
              setOver(null);
              const row = sheet.rows.find((item) => item.rowId === dragging);
              setDragging(null);
              if (row && (row.values[groupBy.id] ?? "") !== lane) {
                void onChange(row.rowId, { values: { [groupBy.id]: lane || null } });
              }
            }}
            className={twMerge(
              "flex w-72 shrink-0 flex-col rounded-xl bg-muted/60 p-2",
              over === lane && "ring-2 ring-brand",
            )}
          >
            <h2 className="flex items-center gap-2 px-1 pb-2 text-sm font-medium">
              {lane ? (
                <span className={twMerge("rounded-md px-2 py-0.5 text-xs", optionColor(groupBy, lane))}>{lane}</span>
              ) : (
                <span className="text-xs text-muted-foreground">（なし）</span>
              )}
              <span className="text-xs text-muted-foreground">{rows.length}</span>
            </h2>
            <ul className="flex min-h-12 flex-col gap-2 overflow-y-auto">
              {rows.map((row) => (
                <li key={row.rowId}>
                  <button
                    type="button"
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = "move";
                      setDragging(row.rowId);
                    }}
                    onDragEnd={() => {
                      setDragging(null);
                      setOver(null);
                    }}
                    onClick={() => onOpen(row)}
                    className="w-full rounded-lg border border-border bg-card px-3 py-2 text-left text-sm shadow-sm hover:border-brand/60"
                  >
                    <div className="font-medium break-words">{row.title || "（名前なし）"}</div>
                    {shown.map((column) => {
                      const text = formatValue(column, row);
                      return (
                        text && (
                          <div key={column.id} className="mt-0.5 truncate text-xs text-muted-foreground">
                            {column.name}: {text}
                          </div>
                        )
                      );
                    })}
                  </button>
                </li>
              ))}
            </ul>
            <Button
              variant="ghost"
              size="sm"
              className="mt-1 justify-start text-muted-foreground"
              onClick={() => onCreate(lane ? { [groupBy.id]: lane } : {})}
            >
              <Plus size={14} />
              足す
            </Button>
          </section>
        );
      })}
    </div>
  );
}

// ---- カレンダー（日付の列の日に並べる） ----

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];
const pad = (value: number) => String(value).padStart(2, "0");
const dateKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export function CalendarView({ sheet, onOpen, onCreate, dateColumn }: ViewProps & { dateColumn: SheetColumn | null }) {
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  if (!dateColumn) {
    return <ViewHint>カレンダーで見るには、「列」から種類が「日付」の列を足してください（例: 期限）</ViewHint>;
  }
  // 月の最初の週の日曜から 6 週
  const start = new Date(month.getFullYear(), month.getMonth(), 1 - month.getDay());
  const days = Array.from({ length: 42 }, (_, index) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + index));
  const today = dateKey(new Date());
  const byDate = new Map<string, SheetRow[]>();
  for (const row of sheet.rows) {
    const value = row.values[dateColumn.id];
    if (typeof value === "string") {
      byDate.set(value, [...(byDate.get(value) ?? []), row]);
    }
  }
  const step = (months: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + months, 1));
  const undated = sheet.rows.filter((row) => typeof row.values[dateColumn.id] !== "string").length;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-5 py-4">
      <div className="mb-2 flex items-center gap-1">
        <IconButton label="前の月" onClick={() => step(-1)}>
          <ChevronLeft size={16} />
        </IconButton>
        <h2 className="min-w-28 text-center text-sm font-semibold">
          {month.getFullYear()} 年 {month.getMonth() + 1} 月
        </h2>
        <IconButton label="次の月" onClick={() => step(1)}>
          <ChevronRight size={16} />
        </IconButton>
        <Button variant="secondary" size="sm" className="ml-1" onClick={() => setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>
          今月
        </Button>
        <span className="ml-auto text-xs text-muted-foreground">
          「{dateColumn.name}」の日に並べます{undated > 0 && `（日付の無い行 ${undated} 件は表で見られます）`}
        </span>
      </div>
      <div className="grid grid-cols-7 border-l border-t border-border text-xs">
        {WEEKDAYS.map((day, index) => (
          <div
            key={day}
            className={twMerge(
              "border-r border-b border-border px-2 py-1 text-center text-muted-foreground",
              index === 0 && "text-rose-600 dark:text-rose-400",
              index === 6 && "text-sky-600 dark:text-sky-400",
            )}
          >
            {day}
          </div>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 auto-rows-fr grid-cols-7 overflow-y-auto border-l border-border">
        {days.map((day) => {
          const key = dateKey(day);
          const rows = byDate.get(key) ?? [];
          const inMonth = day.getMonth() === month.getMonth();
          return (
            <div
              key={key}
              aria-label={`${day.getMonth() + 1} 月 ${day.getDate()} 日`}
              className={twMerge("group flex min-h-24 flex-col gap-0.5 border-r border-b border-border p-1", !inMonth && "bg-muted/40")}
            >
              <div className="flex items-center">
                <span
                  className={twMerge(
                    "flex size-6 items-center justify-center rounded-full text-xs",
                    !inMonth && "text-muted-foreground",
                    key === today && "bg-brand font-semibold text-brand-foreground",
                  )}
                >
                  {day.getDate()}
                </span>
                <button
                  type="button"
                  aria-label={`${day.getMonth() + 1} 月 ${day.getDate()} 日に足す`}
                  onClick={() => onCreate({ [dateColumn.id]: key })}
                  className="ml-auto rounded p-0.5 text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-accent focus-visible:opacity-100"
                >
                  <Plus size={12} />
                </button>
              </div>
              {rows.map((row) => (
                <button
                  key={row.rowId}
                  type="button"
                  onClick={() => onOpen(row)}
                  title={row.title}
                  className="truncate rounded bg-brand/10 px-1.5 py-0.5 text-left text-xs text-foreground hover:bg-brand/20"
                >
                  {row.title || "（名前なし）"}
                </button>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ViewHint({ children }: { children: React.ReactNode }) {
  return <p className="px-5 py-10 text-center text-sm text-muted-foreground">{children}</p>;
}

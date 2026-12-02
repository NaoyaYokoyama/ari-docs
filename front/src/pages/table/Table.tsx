import { CalendarDays, Columns3, KanbanSquare, Link2, Plus, Sheet as SheetIcon, Table2, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { twMerge } from "tailwind-merge";

import {
  createSheet,
  createSheetRow,
  deleteSheet,
  deleteSheetRow,
  getSheet,
  getSheets,
  updateSheet,
  updateSheetRow,
} from "@/api/sheet";
import { useApp } from "@/app/AppContext";
import { usePageTitle } from "@/app/tabs";
import { useCopyAriLink } from "@/app/useAriLink";
import Button from "@/components/common/Button";
import EmptyState from "@/components/common/EmptyState";
import IconButton from "@/components/common/IconButton";
import PageSidebar from "@/components/common/PageSidebar";
import SidebarItem from "@/components/common/SidebarItem";
import Spinner from "@/components/common/Spinner";
import { errorMessage, formatDateTime } from "@/lib/format";
import ColumnsDialog from "@/pages/table/ColumnsDialog";
import RowDialog from "@/pages/table/RowDialog";
import { BoardView, CalendarView, TableView } from "@/pages/table/SheetViews";
import type { Sheet, SheetColumn, SheetRow, SheetSummary } from "@/types/sheet";

type View = "table" | "board" | "calendar";
type Values = Record<string, string | number | boolean | null>;

const VIEWS: { value: View; label: string; icon: typeof Table2 }[] = [
  { value: "table", label: "表", icon: Table2 },
  { value: "board", label: "ボード", icon: KanbanSquare },
  { value: "calendar", label: "カレンダー", icon: CalendarDays },
];

const SELECT =
  "h-8 rounded-md border border-input bg-background px-2 text-xs outline-none focus:border-ring focus:ring-2 focus:ring-ring/20";

// Table（表のページ。軽いデータベース。FN1101）。列を決めて行を並べ、表・ボード・カレンダーで見る。各行に本文を書ける。
// 全員が見る・変える（Wiki と同じ）。開いている表・見方は URL の ?sheet= と ?view=
export default function Table() {
  const { showMessage, showConfirm } = useApp();
  const [params, setParams] = useSearchParams();
  const sheetId = params.get("sheet") ?? "";
  const view: View = VIEWS.find((item) => item.value === params.get("view"))?.value ?? "table";
  const [sheets, setSheets] = useState<SheetSummary[] | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [loading, setLoading] = useState(false);
  const [title, setTitle] = useState("");
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [openRowId, setOpenRowId] = useState<string | null>(null);
  // ボードで分ける列・カレンダーに並べる日付の列（無ければ最初のもの）
  const [groupById, setGroupById] = useState("");
  const [dateId, setDateId] = useState("");
  usePageTitle(sheet?.title || "Table");
  const copyLink = useCopyAriLink();
  // ari:// のリンクで行を指して開いたとき（FN1101-BR10）。表のページを読んだら、その行を開く
  const location = useLocation();
  const navigate = useNavigate();
  const linkedRowId = (location.state as { rowId?: string } | null)?.rowId ?? "";
  useEffect(() => {
    if (!linkedRowId || sheet?.sheetId !== sheetId) {
      return;
    }
    if (sheet.rows.some((row) => row.rowId === linkedRowId)) {
      setOpenRowId(linkedRowId);
    } else {
      showMessage("error", "リンクの行が見つかりません（消されたかもしれません）");
    }
    // 戻る・読み直しで開き直さないよう、state を消す
    void navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [linkedRowId, sheet, sheetId, location.pathname, location.search, navigate, showMessage]);

  const loadSheets = useCallback(async () => {
    try {
      setSheets(await getSheets());
    } catch (error) {
      setSheets([]);
      showMessage("error", errorMessage(error, "表のページの一覧を読めませんでした"));
    }
  }, [showMessage]);

  useEffect(() => {
    void loadSheets();
  }, [loadSheets]);

  useEffect(() => {
    if (!sheetId) {
      setSheet(null);
      return;
    }
    let alive = true;
    setLoading(true);
    getSheet(sheetId)
      .then((loaded) => {
        if (alive) {
          setSheet(loaded);
          setTitle(loaded.title);
        }
      })
      .catch((error: unknown) => {
        if (alive) {
          setSheet(null);
          showMessage("error", errorMessage(error, "表のページを読めませんでした"));
        }
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [sheetId, showMessage]);

  const open = (id: string, nextView: View = view) => {
    const next: Record<string, string> = { sheet: id };
    if (nextView !== "table") {
      next.view = nextView;
    }
    setParams(next, { replace: !!sheetId && id === sheetId });
  };

  const create = async () => {
    try {
      const created = await createSheet("新しい表");
      await loadSheets();
      open(created.sheetId, "table");
      showMessage("info", "表のページを作りました。名前を付けて、「列」で列を決めてください");
    } catch (error) {
      showMessage("error", errorMessage(error, "表のページを作れませんでした"));
    }
  };

  const rename = async () => {
    if (!sheet || title.trim() === sheet.title) {
      setTitle(sheet?.title ?? "");
      return;
    }
    try {
      const updated = await updateSheet(sheet.sheetId, { title });
      setSheet(updated);
      setTitle(updated.title);
      void loadSheets();
    } catch (error) {
      setTitle(sheet.title);
      showMessage("error", errorMessage(error, "名前を変えられませんでした"));
    }
  };

  const saveColumns = async (columns: SheetColumn[]) => {
    if (!sheet) {
      return;
    }
    try {
      setSheet(await updateSheet(sheet.sheetId, { columns }));
      setColumnsOpen(false);
      showMessage("info", "列を保存しました");
    } catch (error) {
      showMessage("error", errorMessage(error, "列を保存できませんでした"));
    }
  };

  const remove = async () => {
    if (!sheet || !(await showConfirm(`表のページ「${sheet.title}」と ${sheet.rows.length} 行を消します。元に戻せません。よろしいですか？`))) {
      return;
    }
    try {
      await deleteSheet(sheet.sheetId);
      setParams({}, { replace: true });
      await loadSheets();
      showMessage("info", "表のページを消しました");
    } catch (error) {
      showMessage("error", errorMessage(error, "表のページを消せませんでした"));
    }
  };

  const replaceRow = (row: SheetRow) =>
    setSheet((current) =>
      current && { ...current, rows: current.rows.map((item) => (item.rowId === row.rowId ? row : item)) },
    );

  const changeRow = async (rowId: string, changes: { title?: string; values?: Values; body?: string }) => {
    try {
      replaceRow(await updateSheetRow(rowId, changes));
    } catch (error) {
      showMessage("error", errorMessage(error, "行を変えられませんでした"));
    }
  };

  const createRow = async (values: Values = {}) => {
    if (!sheet) {
      return;
    }
    try {
      const row = await createSheetRow(sheet.sheetId, { values });
      setSheet((current) => current && { ...current, rows: [...current.rows, row] });
      if (view === "table") {
        // 足した行の名前の欄へ
        requestAnimationFrame(() =>
          document.querySelector<HTMLInputElement>("main table tbody tr:last-child input")?.focus(),
        );
      } else {
        setOpenRowId(row.rowId);
      }
    } catch (error) {
      showMessage("error", errorMessage(error, "行を足せませんでした"));
    }
  };

  const removeRow = async (row: SheetRow) => {
    if ((row.title || row.body) && !(await showConfirm(`「${row.title || "名前なし"}」の行を消します。元に戻せません。よろしいですか？`))) {
      return;
    }
    try {
      await deleteSheetRow(row.rowId);
      setOpenRowId(null);
      setSheet((current) => current && { ...current, rows: current.rows.filter((item) => item.rowId !== row.rowId) });
    } catch (error) {
      showMessage("error", errorMessage(error, "行を消せませんでした"));
    }
  };

  const selectColumns = sheet?.columns.filter((column) => column.type === "select") ?? [];
  const dateColumns = sheet?.columns.filter((column) => column.type === "date") ?? [];
  const groupBy = selectColumns.find((column) => column.id === groupById) ?? selectColumns[0] ?? null;
  const dateColumn = dateColumns.find((column) => column.id === dateId) ?? dateColumns[0] ?? null;
  const openRow = sheet?.rows.find((row) => row.rowId === openRowId) ?? null;
  const viewProps = sheet && {
    sheet,
    onOpen: (row: SheetRow) => setOpenRowId(row.rowId),
    onChange: changeRow,
    onCreate: (values?: Values) => void createRow(values),
    onDelete: (row: SheetRow) => void removeRow(row),
  };

  return (
    <div className="flex h-full min-h-0 overflow-hidden">
      <PageSidebar
        title="Table"
        aria-label="表のページ"
        actions={
          <IconButton label="新しい表のページ" onClick={() => void create()}>
            <Plus size={16} />
          </IconButton>
        }
      >
        {sheets === null ? (
          <Spinner />
        ) : (
          <div className="flex flex-col gap-0.5">
            {sheets.map((item) => (
              <SidebarItem
                key={item.sheetId}
                label={item.title}
                icon={SheetIcon}
                selected={item.sheetId === sheetId}
                onClick={() => open(item.sheetId)}
              />
            ))}
          </div>
        )}
      </PageSidebar>

      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        {sheet && viewProps ? (
          <>
            <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-5 pt-3 pb-2">
              <div className="min-w-60 flex-1">
                <input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  onBlur={() => void rename()}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                      event.currentTarget.blur();
                    }
                  }}
                  maxLength={50}
                  aria-label="表の名前"
                  className="w-full truncate rounded-md bg-transparent px-1 py-1 text-xl font-semibold outline-none hover:bg-accent/50 focus:bg-accent/50"
                />
                <div className="px-1 text-xs text-muted-foreground">
                  {sheet.rows.length} 行・更新: {formatDateTime(sheet.updatedAt)}（{sheet.updatedBy}）
                </div>
              </div>
              <div role="group" aria-label="見方" className="flex rounded-lg bg-muted p-0.5">
                {VIEWS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    aria-pressed={view === item.value}
                    onClick={() => open(sheet.sheetId, item.value)}
                    className={twMerge(
                      "flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium",
                      view === item.value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <item.icon size={13} />
                    {item.label}
                  </button>
                ))}
              </div>
              {view === "board" && selectColumns.length > 1 && (
                <select value={groupBy?.id} onChange={(event) => setGroupById(event.target.value)} aria-label="分ける列" className={SELECT}>
                  {selectColumns.map((column) => (
                    <option key={column.id} value={column.id}>
                      {column.name}で分ける
                    </option>
                  ))}
                </select>
              )}
              {view === "calendar" && dateColumns.length > 1 && (
                <select value={dateColumn?.id} onChange={(event) => setDateId(event.target.value)} aria-label="並べる日付の列" className={SELECT}>
                  {dateColumns.map((column) => (
                    <option key={column.id} value={column.id}>
                      {column.name}で並べる
                    </option>
                  ))}
                </select>
              )}
              <Button variant="secondary" size="sm" onClick={() => setColumnsOpen(true)}>
                <Columns3 size={14} />列
              </Button>
              <IconButton
                label="リンクをコピー"
                hint="ほかの人が ari-works の探して開く（Ctrl+P）に貼るか、Note・Wiki に貼って押すと、この表のページを開けます"
                onClick={() => void copyLink([{ kind: "table", id: sheet.sheetId }], sheet.title)}
              >
                <Link2 size={16} />
              </IconButton>
              <IconButton label="この表のページを消す" onClick={() => void remove()} className="hover:bg-destructive/10 hover:text-destructive">
                <Trash2 size={16} />
              </IconButton>
            </div>
            {view === "table" ? (
              <TableView {...viewProps} />
            ) : view === "board" ? (
              <BoardView {...viewProps} groupBy={groupBy} />
            ) : (
              <CalendarView {...viewProps} dateColumn={dateColumn} />
            )}
          </>
        ) : loading ? (
          <Spinner className="flex-1" />
        ) : (
          <EmptyState
            icon={SheetIcon}
            title="表のページを選んでください"
            description="案件・顧客・備品などを、列を決めて一覧にします。表・ボード・カレンダーで見られ、各行に本文も書けます。全員で使います"
            action={
              <Button onClick={() => void create()}>
                <Plus size={16} />
                新しい表のページ
              </Button>
            }
            className="flex-1"
          />
        )}
      </main>

      <ColumnsDialog
        open={columnsOpen}
        columns={sheet?.columns ?? []}
        onClose={() => setColumnsOpen(false)}
        onSave={saveColumns}
      />
      <RowDialog
        row={openRow}
        columns={sheet?.columns ?? []}
        onChange={changeRow}
        onDelete={(row) => void removeRow(row)}
        onCopyLink={(row) =>
          sheet && void copyLink([{ kind: "table", id: sheet.sheetId, row: row.rowId }], row.title || "（名前なし）")
        }
        onClose={() => setOpenRowId(null)}
      />
    </div>
  );
}

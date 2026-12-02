import { Link2, Trash2 } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";

import { useTheme } from "@/app/theme";
import Button from "@/components/common/Button";
import Dialog from "@/components/common/Dialog";
import Spinner from "@/components/common/Spinner";
import { formatDateTime } from "@/lib/format";
import CellEditor from "@/pages/table/CellEditor";
import type { SheetColumn, SheetRow } from "@/types/sheet";

const VisualEditor = lazy(() => import("@/pages/content/visual/VisualEditor"));

type Changes = { title?: string; values?: Record<string, string | number | boolean | null>; body?: string };

type Props = {
  row: SheetRow | null;
  columns: SheetColumn[];
  onChange: (rowId: string, changes: Changes) => Promise<void>;
  onDelete: (row: SheetRow) => void;
  // この行へのリンク（ari://table/…/…。FN1101-BR10）をコピーする
  onCopyLink: (row: SheetRow) => void;
  onClose: () => void;
};

const TITLE_COLUMN: SheetColumn = { id: "title", name: "名前", type: "text", options: [] };

// 表のページ（FN1101）の 1 行を開いた画面。名前・各列の値と、行の本文（見たまま書ける編集。FN0404-BR11）。
// 値は変えたときに、本文は閉じるときに保存する
export default function RowDialog({ row, columns, onChange, onDelete, onCopyLink, onClose }: Props) {
  const { resolved: colorMode } = useTheme();
  const [body, setBody] = useState("");
  const rowId = row?.rowId;

  useEffect(() => {
    setBody(row?.body ?? "");
    // 開いた行が変わったときだけ読み直す（保存し直した行で、書いている本文を戻さないように）
  }, [rowId]);

  const close = () => {
    if (row && body !== row.body) {
      void onChange(row.rowId, { body });
    }
    onClose();
  };

  return (
    <Dialog
      open={!!row}
      title={row?.title || "（名前なし）"}
      description={row && `更新: ${formatDateTime(row.updatedAt)}（${row.updatedBy}）`}
      onClose={close}
      className="max-w-3xl"
      footer={
        row && (
          <>
            <Button variant="ghost" className="mr-auto text-destructive" onClick={() => onDelete(row)}>
              <Trash2 size={15} />
              この行を消す
            </Button>
            <Button variant="secondary" onClick={() => onCopyLink(row)}>
              <Link2 size={15} />
              リンクをコピー
            </Button>
            <Button onClick={close}>閉じる</Button>
          </>
        )
      }
    >
      {row && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-[8rem_1fr] items-center gap-x-3 gap-y-2" aria-label="行の値">
            <span className="text-xs text-muted-foreground">名前</span>
            <CellEditor
              column={TITLE_COLUMN}
              value={row.title}
              onChange={(value) => void onChange(row.rowId, { title: typeof value === "string" ? value : "" })}
              variant="field"
            />
            {columns.map((column) => (
              <div key={column.id} className="contents">
                <span className="truncate text-xs text-muted-foreground" title={column.name}>
                  {column.name}
                </span>
                <CellEditor
                  column={column}
                  value={row.values[column.id]}
                  onChange={(value) => void onChange(row.rowId, { values: { [column.id]: value } })}
                  variant="field"
                />
              </div>
            ))}
          </div>
          <div>
            <div className="mb-1 text-xs text-muted-foreground">本文（閉じると保存します）</div>
            <div className="h-72 overflow-hidden rounded-md border border-input" data-color-mode={colorMode}>
              <Suspense fallback={<Spinner className="h-full" />}>
                <VisualEditor key={row.rowId} value={body} onChange={setBody} colorMode={colorMode} />
              </Suspense>
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}

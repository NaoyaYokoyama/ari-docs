import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import Button from "@/components/common/Button";
import Dialog from "@/components/common/Dialog";
import IconButton from "@/components/common/IconButton";
import Input from "@/components/common/Input";
import { COLUMN_TYPES, newColumnId } from "@/pages/table/sheetValues";
import type { ColumnType, SheetColumn } from "@/types/sheet";

type Props = {
  open: boolean;
  columns: SheetColumn[];
  onClose: () => void;
  onSave: (columns: SheetColumn[]) => Promise<void>;
};

// 選択肢は 1 行に 1 つ書く
type Draft = SheetColumn & { optionsText: string };

const SELECT =
  "h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/20";

// 表のページ（FN1101）の列の決まり。名前・種類・選択肢・並びを変え、列を足す・消す。
// 種類を変えた・消した列、選択肢から消した値は、行からも消える（保存のときに知らせる）
export default function ColumnsDialog({ open, columns, onClose, onSave }: Props) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setDrafts(columns.map((column) => ({ ...column, optionsText: column.options.join("\n") })));
    }
  }, [open, columns]);

  const change = (index: number, changes: Partial<Draft>) =>
    setDrafts((current) => current.map((draft, i) => (i === index ? { ...draft, ...changes } : draft)));
  const move = (index: number, step: -1 | 1) =>
    setDrafts((current) => {
      const next = [...current];
      const [draft] = next.splice(index, 1);
      next.splice(index + step, 0, draft);
      return next;
    });

  const save = async () => {
    setSaving(true);
    try {
      await onSave(
        drafts.map(({ optionsText, ...column }) => ({
          ...column,
          options:
            column.type === "select"
              ? [...new Set(optionsText.split("\n").map((option) => option.trim()).filter(Boolean))]
              : [],
        })),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      title="列"
      description="1 つ目の列（名前）はいつもあります。種類を変えた列・消した列・選択肢から外したものの値は、行から消えます"
      onClose={onClose}
      className="max-w-2xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            キャンセル
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            {saving ? "保存しています…" : "保存"}
          </Button>
        </>
      }
    >
      <ul className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto" aria-label="列の一覧">
        {drafts.map((draft, index) => (
          <li key={draft.id} className="flex flex-col gap-2 rounded-lg border border-border p-2">
            <div className="flex items-center gap-2">
              <Input
                value={draft.name}
                onChange={(event) => change(index, { name: event.target.value })}
                aria-label={`列 ${index + 1} の名前`}
                maxLength={30}
                className="min-w-0 flex-1"
              />
              <select
                value={draft.type}
                onChange={(event) => change(index, { type: event.target.value as ColumnType })}
                aria-label={`列 ${index + 1} の種類`}
                className={SELECT}
              >
                {COLUMN_TYPES.map((type) => (
                  <option key={type.value} value={type.value}>
                    {type.label}
                  </option>
                ))}
              </select>
              <IconButton label="左へ（上へ）" disabled={index === 0} onClick={() => move(index, -1)}>
                <ArrowUp size={15} />
              </IconButton>
              <IconButton label="右へ（下へ）" disabled={index === drafts.length - 1} onClick={() => move(index, 1)}>
                <ArrowDown size={15} />
              </IconButton>
              <IconButton
                label="列を消す"
                onClick={() => setDrafts((current) => current.filter((_, i) => i !== index))}
                className="hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 size={15} />
              </IconButton>
            </div>
            {draft.type === "select" && (
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                選択肢（1 行に 1 つ。上から順にボードの列になります）
                <textarea
                  value={draft.optionsText}
                  onChange={(event) => change(index, { optionsText: event.target.value })}
                  rows={Math.min(6, Math.max(3, draft.optionsText.split("\n").length + 1))}
                  className="rounded-md border border-input bg-background px-2 py-1.5 text-sm text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
                />
              </label>
            )}
          </li>
        ))}
      </ul>
      <Button
        variant="secondary"
        size="sm"
        className="mt-3"
        disabled={drafts.length >= 30}
        onClick={() => setDrafts((current) => [...current, { id: newColumnId(), name: `列${current.length + 1}`, type: "text", options: [], optionsText: "" }])}
      >
        <Plus size={14} />
        列を足す
      </Button>
    </Dialog>
  );
}

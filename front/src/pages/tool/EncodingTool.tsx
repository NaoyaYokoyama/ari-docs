import { Download, FileSearch, FileText, FolderInput, Monitor } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { twMerge } from "tailwind-merge";

import { useApp } from "@/app/AppContext";
import Button from "@/components/common/Button";
import { formatSize } from "@/lib/fileType";
import { errorMessage } from "@/lib/format";
import {
  decoderOf,
  DECODERS,
  decodeText,
  detectEncoding,
  detectNewline,
  ENCODING_LABELS,
  type EncodingId,
  type Newline,
  SAMPLE_BYTES,
  toUtf8WithBom,
} from "@/pages/tool/encoding";
import FolderFileDialog from "@/pages/tool/FolderFileDialog";
import { useToolSave } from "@/pages/tool/useToolSave";

type Item = {
  id: number;
  file: File;
  encoding: EncodingId;
  newline: Newline | null;
};

// 中身を出すのは先頭のこの文字数まで（大きいファイルでも画面が重くならないように）
const PREVIEW_CHARS = 20_000;
// UTF-8（BOM 付き）にして保存できる大きさ（画面のメモリの中で作るため）
const MAX_CONVERT_BYTES = 100 * 1024 * 1024;

let nextId = 0;

async function sample(file: File) {
  const truncated = file.size > SAMPLE_BYTES;
  const bytes = new Uint8Array(await file.slice(0, SAMPLE_BYTES).arrayBuffer());
  return { bytes, truncated };
}

// 文字コードを調べる（FN1009）。ファイルの文字コードと改行を判定して並べ、選んだものの中身を出す。
// UTF-8（BOM 付き）にして保存できる（Excel で開くと文字化けする CSV を直す）。画面の中だけで行い、どこにも送らない
export default function EncodingTool() {
  const { showMessage } = useApp();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [picking, setPicking] = useState(false);
  const { toFolder, toPc, dialogs, notice } = useToolSave();
  const [items, setItems] = useState<Item[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  // 選んだファイルを読む文字コード（手で選び直したとき。null なら判定したもの）
  const [override, setOverride] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: number; decoder: string; text: string; more: boolean } | null>(null);

  const selected = items.find((item) => item.id === selectedId) ?? null;
  const decoder = selected ? (override ?? decoderOf(selected.encoding)) : null;

  const show = async (item: Item, label: string | null) => {
    if (!label) {
      setPreview(null);
      return;
    }
    const { bytes, truncated } = await sample(item.file);
    const text = decodeText(bytes, label, truncated);
    setPreview({ id: item.id, decoder: label, text: text.slice(0, PREVIEW_CHARS), more: truncated || text.length > PREVIEW_CHARS });
  };

  const select = (item: Item, label: string | null = null) => {
    setSelectedId(item.id);
    setOverride(label);
    void show(item, label ?? decoderOf(item.encoding));
  };

  const add = async (files: File[]) => {
    const added: Item[] = [];
    for (const file of files) {
      const { bytes, truncated } = await sample(file);
      const encoding = detectEncoding(bytes, truncated);
      const label = decoderOf(encoding);
      nextId += 1;
      added.push({
        id: nextId,
        file,
        encoding,
        newline: label ? detectNewline(decodeText(bytes, label, truncated)) : null,
      });
    }
    if (added.length > 0) {
      setItems((current) => [...current, ...added]);
      select(added[0]);
    }
  };

  // UTF-8（BOM 付き）にして保存する（基本は Folder。PC にも保存できる）
  const saveAsUtf8 = async (target: "folder" | "pc") => {
    if (!selected || !decoder) {
      return;
    }
    if (selected.file.size > MAX_CONVERT_BYTES) {
      showMessage("error", `${formatSize(MAX_CONVERT_BYTES)} までのファイルにしてください`);
      return;
    }
    try {
      const text = decodeText(new Uint8Array(await selected.file.arrayBuffer()), decoder);
      const name = selected.file.name.replace(/(\.[^.]*)?$/, (ext) => `（UTF-8）${ext}`);
      const blob = new Blob([toUtf8WithBom(text) as BlobPart], { type: "text/plain" });
      if (target === "folder") {
        await toFolder(name, blob);
      } else if (await toPc(name, blob)) {
        showMessage("info", `「${name}」を UTF-8（BOM 付き）で保存しました`);
      }
    } catch (error) {
      showMessage("error", errorMessage(error, "保存できませんでした"));
    }
  };

  const previewText = useMemo(() => (preview && preview.id === selectedId ? preview : null), [preview, selectedId]);

  return (
    <div className="flex flex-col gap-5">
      <FolderFileDialog
        open={picking}
        title="調べるファイルを選ぶ"
        multiple
        onClose={() => setPicking(false)}
        onChoose={(files) => void add(files)}
      />
      {dialogs}
      <p className="text-xs text-muted-foreground">
        ファイルの文字コード（UTF-8・Shift_JIS など）と改行を調べます。この画面の中で調べ、外のサイトには送りません（Folder に保存したものだけ ari-works に入ります）
      </p>

      <div
        role="button"
        tabIndex={0}
        aria-label="調べるファイルを選ぶ"
        onClick={() => setPicking(true)}
        onKeyDown={(event) => {
          if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            setPicking(true);
          }
        }}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes("Files")) {
            event.preventDefault();
            setDragOver(true);
          }
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragOver(false);
          void add([...event.dataTransfer.files]);
        }}
        className={
          "flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed px-6 py-8 text-sm text-muted-foreground hover:bg-accent/40 " +
          (dragOver ? "border-brand bg-brand/5 text-brand" : "border-border")
        }
      >
        <FileSearch size={24} />
        押して ari-works の Folder から選ぶか、ファイルをここに落とします（いくつでも）
        <Button
          variant="ghost"
          size="sm"
          onClick={(event) => {
            event.stopPropagation();
            inputRef.current?.click();
          }}
        >
          <Monitor size={14} />
          PC から選ぶ
        </Button>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            void add([...(event.target.files ?? [])]);
            event.target.value = "";
          }}
        />
      </div>

      {items.length > 0 && (
        <ul aria-label="調べたファイル" className="flex flex-col gap-1">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                aria-pressed={item.id === selectedId}
                onClick={() => select(item)}
                className={twMerge(
                  "flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-left text-sm outline-none focus-visible:ring-4 focus-visible:ring-ring/20",
                  item.id === selectedId ? "border-brand bg-brand/5" : "border-border hover:bg-accent/40",
                )}
              >
                <FileText size={16} className="shrink-0 text-muted-foreground" />
                <span className="min-w-40 flex-1 truncate font-medium" title={item.file.name}>
                  {item.file.name}
                </span>
                <span className="text-xs text-muted-foreground">{formatSize(item.file.size)}</span>
                <span className={twMerge("text-sm", item.encoding === "binary" && "text-muted-foreground")}>{ENCODING_LABELS[item.encoding]}</span>
                {item.newline && <span className="text-xs text-muted-foreground">改行 {item.newline}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}

      {selected && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-sm">
              読む文字コード
              <select
                aria-label="読む文字コード"
                value={decoder ?? ""}
                onChange={(event) => select(selected, event.target.value)}
                className="h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
              >
                {!decoder && <option value="">（選んでください）</option>}
                {DECODERS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            {override && <span className="text-xs text-muted-foreground">判定とは違う文字コードで読んでいます</span>}
            <Button variant="secondary" size="sm" className="ml-auto" disabled={!decoder} onClick={() => void saveAsUtf8("folder")}>
              <FolderInput size={14} />
              UTF-8（BOM 付き）で Folder に保存
            </Button>
            <Button variant="ghost" size="sm" disabled={!decoder} onClick={() => void saveAsUtf8("pc")}>
              <Download size={14} />
              PC に保存
            </Button>
          </div>
          {notice}
          <p className="text-xs text-muted-foreground">
            Excel で開くと文字化けする CSV は、UTF-8（BOM 付き）で保存し直すと読めます。元のファイルは変えません
          </p>
          {previewText ? (
            <>
              <pre
                aria-label="中身"
                className="max-h-96 overflow-auto rounded-md border border-border bg-muted/30 px-3 py-2 font-mono text-[0.8125rem] whitespace-pre-wrap"
              >
                {previewText.text}
              </pre>
              {previewText.more && <p className="text-xs text-muted-foreground">先頭の一部だけを出しています</p>}
            </>
          ) : (
            !decoder && <p className="text-sm text-muted-foreground">文字のファイルではないようです。読む文字コードを選ぶと、その文字コードで読みます</p>
          )}
        </div>
      )}
    </div>
  );
}

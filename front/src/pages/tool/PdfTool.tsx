import { ArrowDown, ArrowUp, FileText, FileUp, FolderInput, Monitor, Trash2 } from "lucide-react";
import { degrees, PDFDocument } from "pdf-lib";
import { useRef, useState } from "react";

import { useApp } from "@/app/AppContext";
import Button from "@/components/common/Button";
import IconButton from "@/components/common/IconButton";
import Input from "@/components/common/Input";
import { formatSize } from "@/lib/fileType";
import { errorMessage } from "@/lib/format";
import FolderFileDialog from "@/pages/tool/FolderFileDialog";
import { parsePageRange } from "@/pages/tool/pdfPages";
import { useToolSave } from "@/pages/tool/useToolSave";

type Item = {
  id: string;
  name: string;
  size: number;
  bytes: ArrayBuffer;
  pageCount: number;
  // 使うページ（空ならすべて。例: 1-3,5）
  pages: string;
  // 回す角度（時計回り）
  rotate: 0 | 90 | 180 | 270;
};

const ROTATIONS = [
  { value: "0", label: "回さない" },
  { value: "90", label: "右に 90°" },
  { value: "180", label: "180°" },
  { value: "270", label: "左に 90°" },
];

// 一度に扱う大きさの上限（画面の中で読むため）
const MAX_TOTAL_BYTES = 500 * 1024 * 1024;

let nextId = 0;

// Folder から選べる PDF
const PDF_NAME = /\.pdf$/i;

// PDF をまとめる（FN1005）。PDF を並べ、使うページと回す角度を決めて、1 つの PDF にして保存する。
// 画面の中（pdf-lib）だけで作り、サーバー・外のサイトには送らない
export default function PdfTool() {
  const { showMessage } = useApp();
  const [items, setItems] = useState<Item[]>([]);
  const [name, setName] = useState("まとめた.pdf");
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [picking, setPicking] = useState(false);
  const { toFolder, toPc, dialogs, notice } = useToolSave();
  const inputRef = useRef<HTMLInputElement>(null);

  const add = async (files: File[]) => {
    const pdfs = files.filter((file) => file.type === "application/pdf" || /\.pdf$/i.test(file.name));
    if (pdfs.length < files.length) {
      showMessage("error", "PDF のファイルだけを足せます");
    }
    const total = items.reduce((sum, item) => sum + item.size, 0) + pdfs.reduce((sum, file) => sum + file.size, 0);
    if (total > MAX_TOTAL_BYTES) {
      showMessage("error", `合わせて ${formatSize(MAX_TOTAL_BYTES)} までにしてください`);
      return;
    }
    const added: Item[] = [];
    for (const file of pdfs) {
      try {
        const bytes = await file.arrayBuffer();
        const document = await PDFDocument.load(bytes);
        nextId += 1;
        added.push({
          id: `pdf-${nextId}`,
          name: file.name,
          size: file.size,
          bytes,
          pageCount: document.getPageCount(),
          pages: "",
          rotate: 0,
        });
      } catch (error) {
        const encrypted = String(error).includes("encrypted");
        showMessage(
          "error",
          encrypted ? `「${file.name}」はパスワード付きのため、まとめられません` : `「${file.name}」を PDF として読めませんでした`,
        );
      }
    }
    if (added.length > 0) {
      setItems((current) => [...current, ...added]);
      if (items.length === 0 && added.length === 1) {
        setName(added[0].name.replace(/\.pdf$/i, "") + "（まとめた）.pdf");
      }
    }
  };

  const update = (id: string, changes: Partial<Item>) =>
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...changes } : item)));

  const move = (index: number, step: -1 | 1) =>
    setItems((current) => {
      const next = [...current];
      const [item] = next.splice(index, 1);
      next.splice(index + step, 0, item);
      return next;
    });

  // 選んだページ（と回す角度）をつないで、1 つの PDF にして保存する（基本は Folder。PC にも保存できる）
  const save = async (target: "folder" | "pc") => {
    if (items.length === 0 || busy) {
      return;
    }
    setBusy(true);
    try {
      const output = await PDFDocument.create();
      let pageTotal = 0;
      for (const item of items) {
        let pages: number[];
        try {
          pages = parsePageRange(item.pages, item.pageCount);
        } catch (error) {
          throw new Error(`「${item.name}」: ${errorMessage(error, "ページの指定が読めません")}`, { cause: error });
        }
        const source = await PDFDocument.load(item.bytes);
        const copied = await output.copyPages(source, pages);
        for (const page of copied) {
          if (item.rotate) {
            page.setRotation(degrees((page.getRotation().angle + item.rotate) % 360));
          }
          output.addPage(page);
        }
        pageTotal += copied.length;
      }
      const bytes = await output.save();
      const fileName = /\.pdf$/i.test(name.trim()) ? name.trim() : `${name.trim() || "まとめた"}.pdf`;
      const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
      if (target === "pc" && (await toPc(fileName, blob))) {
        showMessage("info", `${pageTotal} ページの PDF にして保存しました（${formatSize(bytes.length)}）`);
      } else if (target === "folder") {
        setBusy(false);
        await toFolder(fileName, blob);
      }
    } catch (error) {
      console.error(error);
      showMessage("error", errorMessage(error, "PDF を作れませんでした"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <FolderFileDialog
        open={picking}
        title="まとめる PDF を選ぶ"
        accept={PDF_NAME}
        multiple
        onClose={() => setPicking(false)}
        onChoose={(files) => void add(files)}
      />
      {dialogs}
      <p className="text-xs text-muted-foreground">
        PDF を合わせる・ページを抜き出す・回すことができます。この画面の中で作り、外のサイトには送りません（Folder に保存したものだけ ari-works に入ります）
      </p>

      <div
        role="button"
        tabIndex={0}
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
        <FileUp size={24} />
        押して ari-works の Folder から選ぶか、PDF をここに落とします（いくつでも）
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
          accept="application/pdf,.pdf"
          multiple
          hidden
          onChange={(event) => {
            void add([...(event.target.files ?? [])]);
            event.target.value = "";
          }}
        />
      </div>

      {items.length > 0 && (
        <>
          <ul aria-label="まとめる PDF" className="flex flex-col gap-2">
            {items.map((item, index) => (
              <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border px-3 py-2">
                <FileText size={16} className="shrink-0 text-muted-foreground" />
                <div className="min-w-40 flex-1">
                  <div className="truncate text-sm font-medium" title={item.name}>
                    {index + 1}. {item.name}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {item.pageCount} ページ・{formatSize(item.size)}
                  </div>
                </div>
                <Input
                  value={item.pages}
                  onChange={(event) => update(item.id, { pages: event.target.value })}
                  placeholder="すべてのページ"
                  aria-label={`「${item.name}」の使うページ（例: 1-3,5）`}
                  title="使うページ。空ならすべて（例: 1-3,5,8-）"
                  className="w-36"
                />
                <select
                  value={String(item.rotate)}
                  onChange={(event) => update(item.id, { rotate: Number(event.target.value) as Item["rotate"] })}
                  aria-label={`「${item.name}」を回す`}
                  className="h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
                >
                  {ROTATIONS.map((rotation) => (
                    <option key={rotation.value} value={rotation.value}>
                      {rotation.label}
                    </option>
                  ))}
                </select>
                <div className="flex items-center">
                  <IconButton label="上へ" disabled={index === 0} onClick={() => move(index, -1)}>
                    <ArrowUp size={16} />
                  </IconButton>
                  <IconButton label="下へ" disabled={index === items.length - 1} onClick={() => move(index, 1)}>
                    <ArrowDown size={16} />
                  </IconButton>
                  <IconButton
                    label="外す"
                    onClick={() => setItems((current) => current.filter((other) => other.id !== item.id))}
                    className="hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 size={16} />
                  </IconButton>
                </div>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-label="保存するファイルの名前"
              className="min-w-48 flex-1"
            />
            <Button onClick={() => void save("folder")} disabled={busy}>
              <FolderInput size={16} />
              {busy ? "作っています…" : "1 つの PDF にして Folder に保存"}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void save("pc")} disabled={busy}>
              <Monitor size={14} />
              PC に保存
            </Button>
          </div>
          {notice}
          <p className="text-xs text-muted-foreground">
            上から順につなぎます。1 つだけ入れてページを指定すれば、ページを抜き出す・回すだけにも使えます
          </p>
        </>
      )}
    </div>
  );
}

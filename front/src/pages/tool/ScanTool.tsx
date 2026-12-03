import { Check, ClipboardPaste, Copy, Monitor, NotebookPen, ScanText } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { createNote, updateNote } from "@/api/note";
import { scanText } from "@/api/tool";
import { useApp } from "@/app/AppContext";
import Button from "@/components/common/Button";
import Input from "@/components/common/Input";
import Spinner from "@/components/common/Spinner";
import { formatSize } from "@/lib/fileType";
import { errorMessage } from "@/lib/format";
import { fillTemplate } from "@/pages/content/contentTemplates";
import FolderFileDialog from "@/pages/tool/FolderFileDialog";

// 読み取れるファイル（サーバーの search/ocr.rs の IMAGE_EXTENSIONS と PDF）
const ACCEPT = ".png,.jpg,.jpeg,.bmp,.gif,.tif,.tiff,.webp,.pdf,image/*,application/pdf";
const EXTENSIONS = /\.(png|jpe?g|bmp|gif|tiff?|webp|pdf)$/i;
// サーバーが受け取る大きさの上限（service/scan.rs の MAX_BYTES）
const MAX_BYTES = 30 * 1024 * 1024;
// Note のタイトルの上限（FN0401-BR03）
const TITLE_MAX = 25;

// 文字を読み取る（FN1008）。画像・PDF を選ぶ・落とす・貼り付ける（Ctrl+V で画面の写しも）と、
// サーバー（個人用ならこの PC）の文字認識で文字を読み、コピーするか Note に残す。外のサイトには送らない
export default function ScanTool() {
  const { showMessage } = useApp();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [source, setSource] = useState("");
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [title, setTitle] = useState(() => fillTemplate("読み取り {{日付}}"));
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  const read = async (file: File | Blob, name: string) => {
    if (busy) {
      return;
    }
    if (name && !EXTENSIONS.test(name) && !file.type.startsWith("image/") && file.type !== "application/pdf") {
      showMessage("error", "画像（PNG・JPEG など）か PDF を選んでください");
      return;
    }
    if (file.size > MAX_BYTES) {
      showMessage("error", `ファイルが大きすぎます（${formatSize(MAX_BYTES)} まで）`);
      return;
    }
    setBusy(true);
    setError("");
    setText(null);
    setSource(name || "貼り付けた画像");
    try {
      const result = await scanText(file, name);
      setText(result.text);
    } catch (e) {
      setError(errorMessage(e, "文字を読み取れませんでした"));
    } finally {
      setBusy(false);
    }
  };

  // Ctrl+V で貼り付けた画像（画面の写しなど）を読む。文字の入力欄に貼るときは邪魔しない
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable=true]")) {
        return;
      }
      const file = [...(event.clipboardData?.files ?? [])][0];
      if (file) {
        event.preventDefault();
        void read(file, file.name === "image.png" ? "" : file.name);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  const copy = async () => {
    if (!text) {
      return;
    }
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  // 自分の Note を作って、読み取った文字を本文に入れる
  const saveNote = async () => {
    const name = title.trim();
    if (!text || !name || saving) {
      return;
    }
    setSaving(true);
    try {
      const note = await createNote(name);
      await updateNote(note.noteId, name, text, note.updatedAt);
      showMessage("info", `Note「${name}」に残しました`);
      navigate("/note", { state: { noteId: note.noteId } });
    } catch (e) {
      showMessage("error", errorMessage(e, "Note に残せませんでした"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <FolderFileDialog
        open={picking}
        title="読み取るファイルを選ぶ"
        accept={EXTENSIONS}
        onClose={() => setPicking(false)}
        onChoose={([file]) => file && void read(file, file.name)}
      />
      <p className="text-xs text-muted-foreground">
        スキャンした書類・写真・画面の写し・PDF の文字を読み取ります。読むのは ari-works のサーバー（個人用ならこの
        PC）で、外のサイトには送りません。読み取ったものはどこにも残しません
      </p>

      <div
        role="button"
        tabIndex={0}
        aria-label="読み取るファイルを選ぶ"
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
          const file = event.dataTransfer.files[0];
          if (file) {
            void read(file, file.name);
          }
        }}
        className={
          "flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed px-6 py-8 text-center text-sm text-muted-foreground hover:bg-accent/40 " +
          (dragOver ? "border-brand bg-brand/5 text-brand" : "border-border")
        }
      >
        <ScanText size={24} />
        押して ari-works の Folder から選ぶか、画像か PDF をここに落とします（{formatSize(MAX_BYTES)} まで）
        <span className="flex items-center gap-1 text-xs">
          <ClipboardPaste size={13} />
          画面の写しは、この画面で Ctrl+V を押すと読み取ります
        </span>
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
          accept={ACCEPT}
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) {
              void read(file, file.name);
            }
            event.target.value = "";
          }}
        />
      </div>

      {busy && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner />
          「{source}」を読み取っています（PDF はページが多いと時間がかかります）
        </div>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}

      {text !== null && !busy && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="truncate text-sm font-medium" title={source}>
              「{source}」から読み取った文字
            </h2>
            <Button variant="secondary" size="sm" disabled={!text} onClick={() => void copy()}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? "コピーしました" : "コピー"}
            </Button>
          </div>
          {text ? (
            <textarea
              aria-label="読み取った文字"
              value={text}
              onChange={(event) => setText(event.target.value)}
              rows={Math.min(20, Math.max(6, text.split("\n").length + 1))}
              className="rounded-md border border-input bg-background px-3 py-2 font-mono text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
            />
          ) : (
            <p className="text-sm text-muted-foreground">文字が見つかりませんでした</p>
          )}
          {text && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex min-w-60 flex-1 flex-col gap-1 text-xs text-muted-foreground">
                Note のタイトル
                <Input value={title} maxLength={TITLE_MAX} onChange={(event) => setTitle(event.target.value)} />
              </label>
              <Button disabled={!title.trim() || saving} onClick={() => void saveNote()}>
                <NotebookPen size={15} />
                {saving ? "残しています…" : "Note に残す"}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import type { ClipboardEvent, DragEvent, KeyboardEvent, RefObject } from "react";

import { uploadContentImage } from "@/api/contentImage";
import { getNote } from "@/api/note";
import { getWiki } from "@/api/wiki";
import { useApp } from "@/app/AppContext";
import { type AriLink, ariLinkLabel, parseAriLink, toAriLink } from "@/lib/ariLink";
import { formatSize } from "@/lib/fileType";
import { errorMessage } from "@/lib/format";
import { compressImage, DEFAULT_COMPRESS } from "@/lib/imageCompress";
import type { ContentKind } from "@/pages/content/contentKinds";
import { insertImages, insertMermaid, type MarkdownCommandId, runMarkdownCommand } from "@/pages/content/markdown/commands";
import { type MarkdownEditorHandle, textareaHandle } from "@/pages/content/markdown/editorHandle";
import { isShortcut, SHORTCUT, type Shortcut } from "@/shortcut/shortcut";

// 本文の書式のキー（FN0404-BR04）
const FORMAT_SHORTCUTS: [Shortcut, MarkdownCommandId][] = [
  [SHORTCUT.MD_BOLD, "bold"],
  [SHORTCUT.MD_ITALIC, "italic"],
  [SHORTCUT.MD_STRIKE, "strike"],
  [SHORTCUT.MD_CODE, "code"],
  [SHORTCUT.MD_LINK, "link"],
  [SHORTCUT.MD_FORMAT_TABLE, "formatTable"],
];

// 画像のファイルだけ（SVG は受け取らない）
const isImageFile = (file: File) => /^image\/(png|jpeg|gif|webp|bmp)$/.test(file.type);

type Options = {
  kind: ContentKind;
  // 本文を書き換えられる（開いていて、プレビューでない）
  enabled: boolean;
  // CodeMirror のエディタ（Vim のエディタ。FN0702-BR07・見たまま書くエディタ。FN0404-BR11）を使っている
  codeMirrorEditor: boolean;
  codeMirrorHandleRef: RefObject<MarkdownEditorHandle | null>;
  // 本文の枠（中の textarea を書き換える）
  editorRef: RefObject<HTMLDivElement | null>;
};

// 本文の書き換え（FN0404）。書式のボタン・キー、画像の貼り付け、ari:// のリンクの貼り付け。
// 書き換えはエディタに依存しない関数（markdown/）で作り、textarea と CodeMirror のエディタに当てる（editorHandle.ts）
export function useContentEditor({ kind, enabled, codeMirrorEditor, codeMirrorHandleRef, editorRef }: Options) {
  const { user, showMessage } = useApp();

  const editorHandle = (): MarkdownEditorHandle | null => {
    if (codeMirrorEditor) {
      return codeMirrorHandleRef.current;
    }
    const textarea = editorRef.current?.querySelector("textarea");
    return textarea ? textareaHandle(textarea) : null;
  };

  const runCommand = (id: MarkdownCommandId) => {
    const handle = enabled ? editorHandle() : null;
    if (!handle) {
      return;
    }
    const change = runMarkdownCommand(id, handle.read());
    if (!change) {
      showMessage("info", "表を整えるには、カーソルを表の中に置いてください");
      return;
    }
    handle.apply(change);
  };

  // 図の書き方の手引き（FN0404-BR12）の例を、カーソルの所に入れる
  const insertDiagramCode = (code: string) => {
    const handle = enabled ? editorHandle() : null;
    if (handle) {
      handle.apply(insertMermaid(handle.read(), code));
    }
  };

  // 画像を縮小して保存し、カーソルの所に ![説明](URL) を入れる（FN0404-BR02）
  const addImages = async (files: File[], alt?: string) => {
    const images = files.filter(isImageFile);
    if (images.length === 0 || !enabled) {
      if (files.length > 0 && images.length === 0) {
        showMessage("error", "貼り付けられる画像は PNG・JPEG・GIF・WebP・BMP です");
      }
      return;
    }
    showMessage("info", "画像を縮小して保存しています…");
    try {
      let before = 0;
      let after = 0;
      const uploaded = [];
      for (const file of images) {
        const compressed = await compressImage(file, {
          compress: user?.imageCompress ?? DEFAULT_COMPRESS.compress,
          quality: user?.imageQuality ?? DEFAULT_COMPRESS.quality,
          maxSide: user?.imageMaxSide ?? DEFAULT_COMPRESS.maxSide,
        });
        const response = await uploadContentImage(kind.kind, compressed);
        before += file.size;
        after += compressed.size;
        uploaded.push({ alt: alt ?? file.name.replace(/\.[^.]+$/, ""), url: response.url });
      }
      const handle = editorHandle();
      if (!handle) {
        return;
      }
      handle.apply(insertImages(handle.read(), uploaded));
      showMessage("info", `画像を貼り付けました（${formatSize(before)} → ${formatSize(after)}）`);
    } catch (error) {
      console.error(error);
      showMessage("error", errorMessage(error, "画像を貼り付けられませんでした"));
    }
  };

  // ari-works の中のリンク（ari://…。FN0004）を貼ったら、名前を付けた Markdown のリンク（[名前](リンク)）にする。
  // Wiki・Note は今のタイトルを引く（引けなければ「Wiki」「Note」）
  const pasteAriLinks = async (links: AriLink[]) => {
    const labelOf = async (link: AriLink) => {
      try {
        if (link.kind === "wiki") {
          return (await getWiki(link.id)).title;
        }
        if (link.kind === "note") {
          return (await getNote(link.id)).title;
        }
      } catch {
        // 消えた・見られないものは種類の名前にする
      }
      return ariLinkLabel(link);
    };
    const labels = await Promise.all(links.map(labelOf));
    const handle = editorHandle();
    if (!handle) {
      return;
    }
    const text = links.map((link, index) => `[${labels[index].replace(/[[\]]/g, "")}](${toAriLink(link)})`).join("\n");
    const { from, to } = handle.read();
    handle.apply({ from, to, insert: text, selectFrom: from + text.length, selectTo: from + text.length });
  };

  // 本文の枠に付ける受け取り（本文のエディタより先に受ける）。書けないとき（プレビュー）は何もしない
  const editorAreaHandlers = {
    // 書式のキー（Ctrl+B など）
    onKeyDownCapture: (event: KeyboardEvent) => {
      if (!enabled || event.nativeEvent.isComposing || !editorHandle()?.acceptsShortcuts()) {
        return;
      }
      const found = FORMAT_SHORTCUTS.find(([shortcut]) => isShortcut(event.nativeEvent, shortcut));
      if (found) {
        event.preventDefault();
        event.stopPropagation();
        runCommand(found[1]);
      }
    },
    // ari-works の中のリンクだけ（1 行に 1 つ）なら名前付きのリンクに、画像だけなら画像にする。
    // 文字も一緒に入っているとき（Excel のセルの写しなど）は文字を貼る（エディタに任せる）
    onPasteCapture: (event: ClipboardEvent) => {
      if (!enabled) {
        return;
      }
      const lines = event.clipboardData
        .getData("text/plain")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      const links = lines.map(parseAriLink);
      if (lines.length > 0 && links.every((link) => link !== null)) {
        event.preventDefault();
        event.stopPropagation();
        void pasteAriLinks(links as AriLink[]);
        return;
      }
      const files = [...event.clipboardData.files].filter(isImageFile);
      if (files.length === 0 || event.clipboardData.getData("text/plain")) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      void addImages(files, "画像");
    },
    onDragOverCapture: (event: DragEvent) => {
      if (enabled && event.dataTransfer.types.includes("Files")) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }
    },
    onDropCapture: (event: DragEvent) => {
      const files = [...event.dataTransfer.files];
      if (!enabled || files.length === 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      void addImages(files);
    },
  };

  return { runCommand, insertDiagramCode, addImages, editorAreaHandlers };
}

import type { RefObject } from "react";

import { uploadContentImage } from "@/api/contentImage";
import { getNote } from "@/api/note";
import { getSheet } from "@/api/sheet";
import { getWiki } from "@/api/wiki";
import { useApp } from "@/app/AppContext";
import { type AriLink, ariLinkLabel, toAriLink } from "@/lib/ariLink";
import { formatSize } from "@/lib/fileType";
import { errorMessage } from "@/lib/format";
import { compressImage, DEFAULT_COMPRESS } from "@/lib/imageCompress";
import type { ContentKind } from "@/pages/content/contentKinds";
import { insertImages, type MarkdownCommandId, runMarkdownCommand } from "@/pages/content/markdown/commands";
import { type MarkdownEditorHandle, textareaHandle } from "@/pages/content/markdown/editorHandle";

// 画像のファイルだけ（SVG は受け取らない）
export const isImageFile = (file: File) => /^image\/(png|jpeg|gif|webp|bmp)$/.test(file.type);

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
        if (link.kind === "table") {
          const sheet = await getSheet(link.id);
          const row = link.row ? sheet.rows.find((item) => item.rowId === link.row) : undefined;
          return row ? `${sheet.title} / ${row.title || "（名前なし）"}` : sheet.title;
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

  return { editorHandle, runCommand, addImages, pasteAriLinks };
}

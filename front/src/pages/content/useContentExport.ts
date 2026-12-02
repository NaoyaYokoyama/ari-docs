import { useCallback, useState } from "react";

import { useApp } from "@/app/AppContext";
import { openBlob, saveBlob } from "@/lib/download";
import { errorMessage, formatDateTime } from "@/lib/format";
import { buildHtml, exportFileName, htmlBlob, saveAsMarkdown } from "@/pages/content/contentExport";
import type { ContentDetail, ContentKind } from "@/pages/content/contentKinds";

export type ExportMode = "print" | "save";

// 印刷・書き出し（FN0401-BR18）。メニューを開く位置と、HTML にするために本文を描いているか（print: ブラウザで開いて印刷、save: 保存）
export function useContentExport(kind: ContentKind, selected: ContentDetail | null) {
  const { showMessage } = useApp();
  const [exportMenu, setExportMenu] = useState<{ x: number; y: number } | null>(null);
  const [exporting, setExporting] = useState<ExportMode | null>(null);

  // 本文（ExportView）を描き終えたら、1 つの HTML にして、既定のブラウザで開く（開くと印刷の画面が出る。PDF にも保存できる）か保存する
  const exportReady = useCallback(
    (rendered: HTMLElement) => {
      const target = selected;
      const mode = exporting;
      if (!target || !mode) {
        return;
      }
      const meta = `${kind.label} ／ 更新: ${formatDateTime(target.updatedAt)} ／ 書き出し: ${formatDateTime(new Date().toISOString())}`;
      buildHtml(target.title, meta, rendered, mode === "print")
        .then(async (html) => {
          const name = exportFileName(target.title, "html");
          if (mode === "print") {
            await openBlob(name, htmlBlob(html));
            showMessage("info", "ブラウザで開きました。印刷の画面で、プリンターか「PDF に保存」を選んでください");
          } else if (await saveBlob(name, htmlBlob(html))) {
            showMessage("info", "HTML のファイルで保存しました（図・画像も入っています。ブラウザ・Word で開けます）");
          }
        })
        .catch((error) => showMessage("error", errorMessage(error, "書き出せませんでした")))
        .finally(() => setExporting(null));
    },
    [selected, exporting, kind.label, showMessage],
  );

  const exportMarkdown = async () => {
    if (!selected) {
      return;
    }
    try {
      if (await saveAsMarkdown(selected.title, selected.content)) {
        showMessage("info", "Markdown のファイルで保存しました（貼り付けた画像もファイルの中に入っています）");
      }
    } catch (error) {
      showMessage("error", errorMessage(error, "保存できませんでした"));
    }
  };

  return { exportMenu, setExportMenu, exporting, setExporting, exportReady, exportMarkdown };
}

import { BookOpen, FileText, Folder } from "lucide-react";
import type { NavigateOptions } from "react-router-dom";

import type { Favorite } from "@/types/favorite";

// お気に入りの印（Wiki・Note・ファイル・フォルダ）
export function favoriteIcon(favorite: Favorite) {
  if (favorite.wikiId) {
    return BookOpen;
  }
  if (favorite.noteId) {
    return FileText;
  }
  // ノードのお気に入りは種類を返さないため、拡張子の有無で見分ける
  return /\.[^/]+$/.test(favorite.name) ? FileText : Folder;
}

// お気に入り・検索結果から開く画面。ノードは Folder 画面で親フォルダを開き、対象を選ぶ
export function targetOf(item: {
  noteId: string;
  wikiId: string;
  nodeId: string;
  name: string;
  sheetId?: string;
  rowId?: string;
}): [string, NavigateOptions] | null {
  // 表のページ（FN1101-BR10）。行なら開いて行の画面を出す
  if (item.sheetId) {
    return [`/table?sheet=${encodeURIComponent(item.sheetId)}`, { state: item.rowId ? { rowId: item.rowId } : {} }];
  }
  if (item.wikiId) {
    return ["/wiki", { state: { wikiId: item.wikiId } }];
  }
  if (item.noteId) {
    return ["/note", { state: { noteId: item.noteId } }];
  }
  if (item.nodeId || item.name) {
    return ["/folder", { state: { nodePath: item.name } }];
  }
  return null;
}

// "a/b/c.txt" -> ["c.txt", "a/b"]
export function splitPath(path: string): [string, string] {
  const index = path.lastIndexOf("/");
  return index === -1 ? [path, ""] : [path.slice(index + 1), path.slice(0, index)];
}

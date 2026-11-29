import { useSyncExternalStore } from "react";

import { deleteNode, getNodes, moveNodes, renameNode } from "@/api/node";
import { restoreTrash } from "@/api/trash";
import { baseName, joinPath, parentPath } from "@/pages/node/nodePath";
import { NodeType } from "@/types/nodeType";

// Folder の操作の「元に戻す」（Ctrl+Z。FN0301-BR46）。エクスプローラーと同じく、直前の操作から順に戻す。
// 覚えるのはこの画面（タブ・ウィンドウ）でした操作だけで、閉じると忘れる

type MovedItem = { from: string; to: string };

export type UndoEntry =
  // 移動。from は元のパス、to は移した後のパス
  | { kind: "move"; items: MovedItem[] }
  // 名前の変更
  | { kind: "rename"; from: string; to: string }
  // コピー・新しく作ったもの（戻すとゴミ箱へ）
  | { kind: "created"; what: "copy" | "create"; paths: string[] }
  // 削除（戻すとゴミ箱から元の場所へ）
  | { kind: "trash"; trashIds: string[]; names: string[] };

// 覚えておく数
const UNDO_KEEP = 20;

let history: UndoEntry[] = [];
const listeners = new Set<() => void>();

export function pushUndo(entry: UndoEntry) {
  history = [...history.slice(-(UNDO_KEEP - 1)), entry];
  listeners.forEach((listener) => listener());
}

export function hasUndo() {
  return history.length > 0;
}

// 戻す操作の名前（メニューの「元に戻す（移動）」など）
export function undoLabel(entry: UndoEntry | undefined = history[history.length - 1]) {
  if (!entry) {
    return "";
  }
  switch (entry.kind) {
    case "move":
      return "移動";
    case "rename":
      return "名前の変更";
    case "created":
      return entry.what === "copy" ? "コピー" : "作成";
    case "trash":
      return "削除";
  }
}

function count(n: number, name: string) {
  return n === 1 ? `「${name}」` : `${n} 件`;
}

// 移した後のパス（移す先のフォルダ + 名前）
export function movedItems(paths: string[], destPath: string): MovedItem[] {
  return paths.map((from) => ({ from, to: joinPath(destPath, baseName(from)) }));
}

// 直前の操作を戻す。戻したことの文を返す。戻すものが無ければ null。
// 失敗しても、その操作は忘れる（ほかの人が変えたなどで、もう戻せないことが多いため）
export async function undoLast(): Promise<string | null> {
  const entry = history[history.length - 1];
  if (!entry) {
    return null;
  }
  history = history.slice(0, -1);
  listeners.forEach((listener) => listener());
  switch (entry.kind) {
    case "move": {
      // 元のフォルダごとにまとめて戻す
      const groups = new Map<string, string[]>();
      for (const item of entry.items) {
        const dest = parentPath(item.from);
        groups.set(dest, [...(groups.get(dest) ?? []), item.to]);
      }
      for (const [dest, paths] of groups) {
        await moveNodes(paths, dest);
      }
      return `移動を元に戻しました（${count(entry.items.length, baseName(entry.items[0].from))}）`;
    }
    case "rename":
      await renameNode(parentPath(entry.to), baseName(entry.to), baseName(entry.from));
      return `名前を「${baseName(entry.from)}」に戻しました`;
    case "created": {
      // 種類（ファイル・フォルダ）は今の一覧から引く（変更の記録に出すため）
      const types = new Map<string, string>();
      for (const dest of new Set(entry.paths.map(parentPath))) {
        const { nodes } = await getNodes(dest);
        nodes.forEach((node) => types.set(node.path, node.nodeType));
      }
      for (const path of entry.paths) {
        const nodeType = (types.get(path) ?? NodeType.File) as NodeType;
        await deleteNode(parentPath(path), nodeType, baseName(path));
      }
      return `${entry.what === "copy" ? "コピー" : "作成"}を元に戻しました（${count(entry.paths.length, baseName(entry.paths[0]))}をゴミ箱へ）`;
    }
    case "trash":
      await restoreTrash(entry.trashIds);
      return `削除を元に戻しました（${count(entry.names.length, entry.names[0])}）`;
  }
}

export function onUndoChanged(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// 次に戻す操作の名前（無ければ空）。変わったら描き直す
export function useUndoLabel() {
  return useSyncExternalStore(onUndoChanged, () => undoLabel());
}

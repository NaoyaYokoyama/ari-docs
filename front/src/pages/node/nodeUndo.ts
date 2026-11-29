import { useSyncExternalStore } from "react";

import { deleteNode, getNodes, moveNodes, renameNode } from "@/api/node";
import { restoreTrash } from "@/api/trash";
import { baseName, joinPath, parentPath } from "@/pages/node/nodePath";
import { NodeType } from "@/types/nodeType";

// Folder の操作の「元に戻す」（Ctrl+Z）と「やり直し」（Ctrl+Y）（FN0301-BR46）。エクスプローラーと同じく、直前の操作から順に戻す。
// 覚えるのはこの画面（タブ・ウィンドウ）でした操作だけで、閉じると忘れる。
// 戻すときは逆の操作をして、その逆（＝やり直し方）をやり直しの側に積む（やり直すときも同じ）

type MovedItem = { from: string; to: string };

// label は操作の名前（「移動」など。メニュー・お知らせに出す）
export type UndoEntry =
  // 移動。from は元のパス、to は移した後のパス（戻すと to を from のフォルダへ移す）
  | { kind: "move"; label: string; items: MovedItem[] }
  // 名前の変更（戻すと to を from の名前にする）
  | { kind: "rename"; label: string; from: string; to: string }
  // できたもの（コピー・作成・ゴミ箱から戻したもの。戻すとゴミ箱へ）
  | { kind: "created"; label: string; paths: string[] }
  // ゴミ箱へ移したもの（戻すとゴミ箱から元の場所へ）
  | { kind: "trash"; label: string; trashIds: string[]; names: string[] };

// 覚えておく数
const UNDO_KEEP = 20;

let undoStack: UndoEntry[] = [];
let redoStack: UndoEntry[] = [];
const listeners = new Set<() => void>();

function changed() {
  listeners.forEach((listener) => listener());
}

function push(stack: UndoEntry[], entry: UndoEntry) {
  return [...stack.slice(-(UNDO_KEEP - 1)), entry];
}

// 操作をしたら覚える。新しい操作をしたら、やり直しは消す（エクスプローラーと同じ）
export function pushUndo(entry: UndoEntry) {
  undoStack = push(undoStack, entry);
  redoStack = [];
  changed();
}

// 移した後のパス（移す先のフォルダ + 名前）
export function movedItems(paths: string[], destPath: string): MovedItem[] {
  return paths.map((from) => ({ from, to: joinPath(destPath, baseName(from)) }));
}

function count(n: number, name: string) {
  return n === 1 ? `「${name}」` : `${n} 件`;
}

// entry を戻す。戻したことの説明と、その逆（もう一度するための操作）を返す
async function revert(entry: UndoEntry): Promise<{ what: string; inverse: UndoEntry }> {
  switch (entry.kind) {
    case "move": {
      // 元のフォルダごとにまとめて移す
      const groups = new Map<string, string[]>();
      for (const item of entry.items) {
        const dest = parentPath(item.from);
        groups.set(dest, [...(groups.get(dest) ?? []), item.to]);
      }
      for (const [dest, paths] of groups) {
        await moveNodes(paths, dest);
      }
      return {
        what: count(entry.items.length, baseName(entry.items[0].from)),
        inverse: { ...entry, items: entry.items.map((item) => ({ from: item.to, to: item.from })) },
      };
    }
    case "rename":
      await renameNode(parentPath(entry.to), baseName(entry.to), baseName(entry.from));
      return { what: `「${baseName(entry.from)}」`, inverse: { ...entry, from: entry.to, to: entry.from } };
    case "created": {
      // 種類（ファイル・フォルダ）は今の一覧から引く（変更の記録に出すため）
      const types = new Map<string, string>();
      for (const dest of new Set(entry.paths.map(parentPath))) {
        const { nodes } = await getNodes(dest);
        nodes.forEach((node) => types.set(node.path, node.nodeType));
      }
      const trashIds: string[] = [];
      for (const path of entry.paths) {
        const nodeType = (types.get(path) ?? NodeType.File) as NodeType;
        const { trashId } = await deleteNode(parentPath(path), nodeType, baseName(path));
        trashIds.push(trashId);
      }
      const names = entry.paths.map(baseName);
      return {
        what: `${count(names.length, names[0])}をゴミ箱へ`,
        inverse: { kind: "trash", label: entry.label, trashIds, names },
      };
    }
    case "trash": {
      const { data: paths } = await restoreTrash(entry.trashIds);
      return {
        what: count(entry.names.length, entry.names[0]),
        inverse: { kind: "created", label: entry.label, paths },
      };
    }
  }
}

// 直前の操作を元に戻す。お知らせの文を返す。戻すものが無ければ null。
// 失敗したら、その操作は忘れる（ほかの人が変えたなどで、もう戻せないことが多いため）
export async function undoLast(): Promise<string | null> {
  const entry = undoStack[undoStack.length - 1];
  if (!entry) {
    return null;
  }
  undoStack = undoStack.slice(0, -1);
  changed();
  const { what, inverse } = await revert(entry);
  redoStack = push(redoStack, inverse);
  changed();
  return `${entry.label}を元に戻しました（${what}）`;
}

// 元に戻した操作をやり直す。お知らせの文を返す。やり直すものが無ければ null
export async function redoLast(): Promise<string | null> {
  const entry = redoStack[redoStack.length - 1];
  if (!entry) {
    return null;
  }
  redoStack = redoStack.slice(0, -1);
  changed();
  const { what, inverse } = await revert(entry);
  undoStack = push(undoStack, inverse);
  changed();
  return `${entry.label}をやり直しました（${what}）`;
}

export function onUndoChanged(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// 次に戻す・やり直す操作の名前（無ければ空）。変わったら描き直す
export function useUndoLabel() {
  return useSyncExternalStore(onUndoChanged, () => undoStack[undoStack.length - 1]?.label ?? "");
}

export function useRedoLabel() {
  return useSyncExternalStore(onUndoChanged, () => redoStack[redoStack.length - 1]?.label ?? "");
}

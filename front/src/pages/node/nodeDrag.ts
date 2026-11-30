import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { downloadNode } from "@/api/node";
import { currentPlaceId, LOCAL_PLACE_ID } from "@/app/places";
import type { Node } from "@/types/node";
import { NodeType } from "@/types/nodeType";
import type { UploadFile } from "@/types/uploadFile";

// フォルダ画面のドラッグ＆ドロップ（OS のファイルのアップロードと、一覧の行の移動・コピー。FN0301-BR06・BR19・BR20）

// 一覧の行をドラッグするときのデータの種類（OS のファイルのドロップと見分けるため）
export const NODE_DRAG_TYPE = "application/x-ari-nodes";

async function readEntry(entry: FileSystemEntry, path = ""): Promise<UploadFile[]> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => {
      (entry as FileSystemFileEntry).file(resolve, reject);
    });
    return [{ file, relativePath: path + file.name }];
  }

  if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const files: UploadFile[] = [];
    // readEntries は 1 回で全部を返すとは限らないため、空になるまで読む
    for (;;) {
      const entries = await new Promise<FileSystemEntry[]>((resolve, reject) => {
        reader.readEntries(resolve, reject);
      });
      if (entries.length === 0) {
        break;
      }
      for (const child of entries) {
        files.push(...(await readEntry(child, path + entry.name + "/")));
      }
    }
    return files;
  }

  return [];
}

// ドロップされた OS のファイル・フォルダ（フォルダは中の構成を保つ）
export async function filesFromDrop(dataTransfer: DataTransfer) {
  const entries = Array.from(dataTransfer.items)
    .map((item) => item.webkitGetAsEntry())
    .filter((entry): entry is FileSystemEntry => entry !== null);
  const files: UploadFile[] = [];
  for (const entry of entries) {
    files.push(...(await readEntry(entry)));
  }
  return files;
}

// このウィンドウで行のドラッグを始めたフォルダ。ほかのウィンドウ（FN0301-BR36）から来たドラッグなら null
let dragSource: string | null = null;

// 行のドラッグを始める。場所（自分の PC・共有サーバー）も入れる（パスは同じ場所の中でしか使えないため）
export function startNodeDrag(dataTransfer: DataTransfer, paths: string[], folder: string) {
  dragSource = folder;
  dataTransfer.setData(NODE_DRAG_TYPE, JSON.stringify({ place: currentPlaceId(), paths }));
  dataTransfer.effectAllowed = "copyMove";
}

export function endNodeDrag() {
  dragSource = null;
}

// このウィンドウのこのフォルダから始めたドラッグか（同じフォルダへのドロップは何もしない）
export function isDragFrom(folder: string) {
  return dragSource === folder;
}

type DragData = { place: string; paths: string[] };

// OS のドラッグで運んでいる行（FN0301-BR45）。アプリの中へ落とすと OS のファイルとして届くため、これで見分ける。
// どのタブ・ウィンドウで始めても、デスクトップアプリが全部の画面へ知らせる（drag_out.rs）
let outgoing: DragData | null = null;
if (isTauri()) {
  void listen<string>("ari-works://drag-out", (event) => {
    try {
      outgoing = JSON.parse(event.payload) as DragData;
    } catch {
      outgoing = null;
    }
  });
  void listen("ari-works://drag-out-end", () => {
    outgoing = null;
    dragSource = null;
  });
}

// 共有サーバーのファイルを外へ運ぶときの大きさの上限（ダウンロードしてから運ぶため。FN0301-BR45）
export const DRAG_OUT_MAX_BYTES = 100 * 1024 * 1024;

// 外のアプリへも運べるか。自分の PC はフォルダも運べる。共有サーバーはファイルだけで、合わせて 100 MB まで
export function canDragOut(nodes: Node[]) {
  if (!isTauri() || nodes.length === 0) {
    return false;
  }
  if (currentPlaceId() === LOCAL_PLACE_ID) {
    return true;
  }
  return (
    nodes.every((node) => node.nodeType !== NodeType.Folder) &&
    nodes.reduce((sum, node) => sum + node.size, 0) <= DRAG_OUT_MAX_BYTES
  );
}

// OS のドラッグで運ぶ（外のアプリ・アプリの中のどちらへも落とせる）。共有サーバーのファイルは先にダウンロードする。
// 待つ間にマウスを放したら始めない（放したあとに始めると、その場に落としてしまうため）
export async function startDragOut(nodes: Node[], folder: string) {
  let released = false;
  const release = () => {
    released = true;
  };
  window.addEventListener("pointerup", release, { once: true });
  window.addEventListener("mouseup", release, { once: true });
  try {
    const local = currentPlaceId() === LOCAL_PLACE_ID;
    const staged: string[] = [];
    if (!local) {
      for (const node of nodes) {
        const blob = await downloadNode(node.path);
        staged.push(
          (await invoke("stage_drag_file", new Uint8Array(await blob.arrayBuffer()), {
            headers: { "x-file-name": encodeURIComponent(node.name) },
          })) as string,
        );
      }
    }
    if (released) {
      return;
    }
    const data: DragData = { place: currentPlaceId(), paths: nodes.map((node) => node.path) };
    dragSource = folder;
    outgoing = data;
    await invoke("start_drag_out", {
      local: local ? data.paths : [],
      staged,
      payload: JSON.stringify(data),
    });
  } catch (error) {
    dragSource = null;
    outgoing = null;
    throw error;
  } finally {
    window.removeEventListener("pointerup", release);
    window.removeEventListener("mouseup", release);
  }
}

function dragData(dataTransfer: DataTransfer): DragData | null {
  if (outgoing && dataTransfer.types.includes("Files")) {
    return outgoing;
  }
  try {
    const data = JSON.parse(dataTransfer.getData(NODE_DRAG_TYPE)) as DragData;
    return data && typeof data.place === "string" && Array.isArray(data.paths) ? data : null;
  } catch {
    return null;
  }
}

// 一覧の行のドラッグで運ぶパス。ほかの場所のウィンドウから来たものは空
export function draggedPaths(dataTransfer: DataTransfer): string[] {
  const data = dragData(dataTransfer);
  return data && data.place === currentPlaceId() ? data.paths : [];
}

// ほかの場所（自分の PC と共有サーバーなど）のウィンドウから来たドラッグか
export function isFromOtherPlace(dataTransfer: DataTransfer) {
  const data = dragData(dataTransfer);
  return !!data && data.place !== currentPlaceId();
}

// dest へ paths を移せるか（自分自身・自分の中へは移せない）
export function canDropInto(paths: string[], dest: string) {
  return paths.every((path) => dest !== path && !dest.startsWith(`${path}/`));
}

export function isNodeDrag(event: { dataTransfer: DataTransfer }) {
  const types = event.dataTransfer.types;
  return types.includes(NODE_DRAG_TYPE) || (!!outgoing && types.includes("Files"));
}

// OS のファイルのドロップ（アップロード）。アプリから運び出している行は除く
export function isFileDrag(event: { dataTransfer: DataTransfer }) {
  return event.dataTransfer.types.includes("Files") && !outgoing;
}

// 行を落とすときのカーソル。OS のドラッグはコピーしか許さない（外で元のファイルを消されないため）ので、
// 移すときもコピーのカーソルにする（移すかコピーかは Ctrl で決める）
export function nodeDropEffect(event: React.DragEvent): "copy" | "move" {
  return wantsCopy(event) || outgoing ? "copy" : "move";
}

// Ctrl（macOS は Option）を押しながらドロップするとコピー（Windows のエクスプローラーと同じ）
export function wantsCopy(event: React.DragEvent) {
  return event.ctrlKey || event.altKey;
}

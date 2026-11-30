import { get, getBlob, post, postBlob, postFormWithProgress } from "@/api/client";
import type { NodeLockItem, NodeVersionItem } from "@/types/node";
import type { NodeResponse } from "@/types/nodeResponse";
import type { NodeType } from "@/types/nodeType";
import type { UploadFile } from "@/types/uploadFile";

export function getNodes(path: string) {
  return get<NodeResponse>(`/api/nodes?path=${encodeURIComponent(path)}`);
}

export function createNode(
  parentPath: string,
  nodeType: NodeType,
  name: string,
) {
  return post("/api/nodes/create", {
    parentPath,
    nodeType,
    name,
  });
}

// onProgress には送った割合（0〜1）を渡す
export function uploadNode(
  files: UploadFile[],
  parentPath: string,
  onProgress: (ratio: number) => void = () => {},
) {
  const formData = new FormData();
  formData.append("parentPath", parentPath);
  for (const item of files) {
    formData.append("files", item.file);
    formData.append(
      "paths",
      item.relativePath,
    );
  }
  return postFormWithProgress("/api/nodes/upload", formData, onProgress);
}

// ゴミ箱へ移す。ゴミ箱の ID を返す（元に戻す（Ctrl+Z）に使う。FN0301-BR46）
export function deleteNode(
  parentPath: string,
  nodeType: NodeType,
  name: string,
) {
  return post<{ trashId: string }>(
    "/api/nodes/delete",
    {
      parentPath,
      nodeType,
      name,
    },
    { long: true },
  );
}

export function openNode(
  path: string,
) {
  return post("/api/nodes/open", {
    path,
  });
}

export function renameNode(parentPath: string, name: string, newName: string) {
  return post("/api/nodes/rename", { parentPath, name, newName });
}

// ファイルをロックする（期限を変えるときも。FN0301-BR38）。expiresAt は期限の日時
export function lockNode(path: string, expiresAt: Date) {
  return post("/api/nodes/lock", { path, expiresAt: expiresAt.toISOString() });
}

// ファイルの以前の版（FN0301-BR39。新しい順）
export function getVersions(path: string) {
  return get<NodeVersionItem[]>(`/api/nodes/versions?path=${encodeURIComponent(path)}`);
}

export function downloadVersion(path: string, versionId: string) {
  return getBlob(
    `/api/nodes/versions/download?path=${encodeURIComponent(path)}&versionId=${encodeURIComponent(versionId)}`,
  );
}

// 以前の版に戻す（今の中身も以前の版として残る）
export function restoreVersion(path: string, versionId: string) {
  return post("/api/nodes/versions/restore", { path, versionId }, { long: true });
}

// ロック中のファイルの一覧（期限の近い順）
export function getLocks() {
  return get<NodeLockItem[]>("/api/nodes/locks");
}

// ロックを外す（ロックした人と管理者だけ）
export function unlockNode(path: string) {
  return post("/api/nodes/unlock", { path });
}

// ファイル・フォルダの説明を書く（FN0301-BR33）。空なら消す
export function updateNodeDescription(path: string, description: string) {
  return post("/api/nodes/description", { path, description });
}

// paths を destPath のフォルダへ移す
export function moveNodes(paths: string[], destPath: string) {
  return post("/api/nodes/move", { paths, destPath }, { long: true });
}

// paths を destPath のフォルダへ複製する。同じ名前があれば「 - コピー」を付けた名前になる
export function copyNodes(paths: string[], destPath: string) {
  return post<{ names: string[] }>("/api/nodes/copy", { paths, destPath }, { long: true });
}

export function downloadNode(path: string) {
  return getBlob(`/api/nodes/download?path=${encodeURIComponent(path)}`);
}

// Office のファイルのプレビュー（FN0301-BR41）。文字とセルの値だけ
export type OfficePreview =
  | { type: "sheets"; sheets: { name: string; rows: string[][]; truncated: boolean }[]; moreSheets: boolean }
  | { type: "document"; text: string; truncated: boolean }
  | { type: "slides"; slides: string[]; truncated: boolean };

export function previewOffice(path: string) {
  return get<OfficePreview>(`/api/nodes/preview-office?path=${encodeURIComponent(path)}`);
}

// エクスプローラーなどでその場所を開く（ローカルモードだけ）
export function revealNode(path: string) {
  return post("/api/nodes/reveal", { path });
}

// 選んだファイル・フォルダを 1 つの ZIP にしてダウンロードする
export function downloadZip(paths: string[]) {
  return postBlob("/api/nodes/download-zip", { paths });
}

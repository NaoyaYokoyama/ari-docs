import { post } from "@/api/client";

// 変更の記録（FN0905。API0917）と見張り（FN0603。API0614〜API0617）

export type AuditItem = {
  logId: number;
  // UTC の "YYYY-MM-DD HH:MM:SS"
  at: string;
  userId: string;
  userName: string;
  action: string;
  target: string;
  targetName: string;
  // 移動・名前の変更の前のパス
  source: string;
  detail: string;
};

export type AuditQuery = {
  // UTC の "YYYY-MM-DD HH:MM:SS"。to は含まない
  from?: string;
  to?: string;
  userId?: string;
  group?: string;
  text?: string;
  before?: number;
};

export function getAuditLog(query: AuditQuery) {
  return post<{ items: AuditItem[]; hasMore: boolean }>("/api/audit-log", query);
}

export type WatchKind = "wiki" | "folder";
export type WatchItem = { kind: WatchKind; target: string; name: string };

export function getWatches() {
  return post<WatchItem[]>("/api/watches", {});
}

export function setWatch(kind: WatchKind, target: string, on: boolean) {
  return post("/api/watches/set", { kind, target, on });
}

export type WatchChanges = { items: AuditItem[]; unread: number; seenId: number };

export function getWatchChanges() {
  return post<WatchChanges>("/api/watches/changes", {});
}

export function setWatchSeen(logId: number) {
  return post("/api/watches/seen", { logId });
}

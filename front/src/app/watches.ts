import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useSyncExternalStore } from "react";

import { type AuditItem, getWatchChanges, getWatches, setWatch, type WatchItem, type WatchKind } from "@/api/audit";
import { getPlaceScope } from "@/api/client";
import { getPreferences } from "@/app/preferences";
import { auditActionLabel } from "@/lib/auditActions";

// 見張り（FN0603。共有サーバーだけ）。見張っている Wiki・フォルダの一覧を画面の中で 1 つ持つ（Wiki・Folder・ホームで使う）

let watches: WatchItem[] = [];
let loaded = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

export function loadWatches() {
  return getWatches()
    .then((items) => {
      watches = items;
      loaded = true;
      emit();
    })
    .catch((error: unknown) => console.error(error));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// 見張っているものの一覧。enabled（共有サーバーのとき）なら、はじめて使うときに読み込む
export function useWatches(enabled: boolean) {
  useEffect(() => {
    if (enabled && !loaded) {
      loaded = true;
      void loadWatches();
    }
  }, [enabled]);
  return useSyncExternalStore(subscribe, () => watches);
}

export function isWatching(list: WatchItem[], kind: WatchKind, target: string) {
  return list.some((item) => item.kind === kind && item.target === target.replace(/^\/+|\/+$/g, ""));
}

// 見張る・やめる。終わったら一覧を読み直す
export async function toggleWatch(kind: WatchKind, target: string, on: boolean) {
  await setWatch(kind, target, on);
  await loadWatches();
}

// 変更の一言（例: 山田 太郎さんが「経費精算の手順」を Wiki を保存）
export function changeText(item: AuditItem) {
  const name = item.targetName || item.target.split("/").pop() || "folder";
  return `${item.userName || item.userId}さん: ${auditActionLabel(item.action)}「${name}」`;
}

// ---- OS の通知（デスクトップアプリ。FN0603） ----

const CHECK_MS = 3 * 60 * 1000;
const NOTIFIED_KEY = "watch-notified";

function notifiedKey() {
  const scope = getPlaceScope();
  return scope ? `${NOTIFIED_KEY}:${scope}` : NOTIFIED_KEY;
}

function readNotified() {
  try {
    return Number(localStorage.getItem(notifiedKey()) ?? "0") || 0;
  } catch {
    return 0;
  }
}

function writeNotified(id: number) {
  try {
    localStorage.setItem(notifiedKey(), String(id));
  } catch {
    // 覚えられなくても通知は出す
  }
}

async function check() {
  if (!getPreferences().watchNotify || !(await invoke<boolean>("is_primary_tab"))) {
    return;
  }
  const changes = await getWatchChanges();
  const notified = Math.max(readNotified(), changes.seenId);
  const fresh = changes.items.filter((item) => item.logId > notified);
  if (fresh.length === 0) {
    return;
  }
  writeNotified(fresh[0].logId);
  const lines = fresh.slice(0, 3).map(changeText);
  if (fresh.length > 3) {
    lines.push(`ほか ${fresh.length - 3} 件`);
  }
  await invoke("notify", { title: `ari-works: 見張っているものの変更 ${fresh.length} 件`, body: lines.join("\n") });
}

// 共有サーバーにログインしたあとに呼ぶ。止めるための関数を返す
export function startWatchNotice(shared: boolean) {
  if (!isTauri() || !shared) {
    return () => {};
  }
  const run = () => void check().catch(console.error);
  const first = window.setTimeout(run, 20_000);
  const timer = window.setInterval(run, CHECK_MS);
  return () => {
    window.clearTimeout(first);
    window.clearInterval(timer);
  };
}

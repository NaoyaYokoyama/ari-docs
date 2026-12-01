import { invoke, isTauri } from "@tauri-apps/api/core";
import type { EventCallback } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type React from "react";
import { useEffect, useSyncExternalStore } from "react";

import { currentPlaceId } from "@/app/places";

// タブ（FN0301-BR42）。デスクトップアプリはウィンドウの中にタブ（画面）をいくつも持てる（desktop/src-tauri/src/tabs.rs）。
// ブラウザで開いたときはブラウザのタブ・ウィンドウを使う。開き方はブラウザと同じ:
//   Ctrl+クリック・中ボタンのクリック → 後ろに新しいタブ、Ctrl+Shift+クリック・Shift+中ボタン → 新しいタブを開いて選ぶ、
//   Shift+クリック → 新しいウィンドウ

export type OpenTarget = "self" | "tab" | "tab-active" | "window";

type ClickLike = Pick<MouseEvent, "button" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;

// クリックの仕方から、どこで開くかを決める
export function openTargetOf(event?: ClickLike | null): OpenTarget {
  if (!event || event.altKey) {
    return "self";
  }
  const middle = event.button === 1;
  if (middle || event.ctrlKey || event.metaKey) {
    return event.shiftKey ? "tab-active" : "tab";
  }
  return event.shiftKey ? "window" : "self";
}

// 新しいタブ・ウィンドウで開く画面の URL。画面に渡すもの（location.state）と場所を付ける（windows.ts の applyWindowStart が読む）
export function pageUrl(page: string, state: unknown, placeId?: string) {
  const params = new URLSearchParams({ page });
  if (state !== undefined && state !== null) {
    params.set("state", JSON.stringify(state));
  }
  const place = placeId || currentPlaceId();
  if (place) {
    params.set("place", place);
  }
  return `/?${params.toString()}`;
}

// 新しいタブで開く。active なら開いたタブを選ぶ。ブラウザでは新しいタブ（後ろに開くかはブラウザが決める）
export async function openNewTab(page: string, state: unknown, active: boolean, placeId?: string) {
  const url = pageUrl(page, state, placeId);
  if (isTauri()) {
    await invoke("open_tab", { url, active });
  } else {
    window.open(url, "_blank");
  }
}

// 新しいウィンドウで開く（FN0301-BR36）
export async function openNewWindow(page: string, state: unknown, placeId?: string) {
  const url = pageUrl(page, state, placeId);
  if (isTauri()) {
    await invoke("open_window", { url });
  } else {
    window.open(url, "_blank", "noopener");
  }
}

// どこで開くかに合わせて開く。self のときは false を返す（呼んだ側がその場で移る）
export function openElsewhere(target: OpenTarget, page: string, state: unknown, placeId?: string): Promise<void> | false {
  switch (target) {
    case "tab":
      return openNewTab(page, state, false, placeId);
    case "tab-active":
      return openNewTab(page, state, true, placeId);
    case "window":
      return openNewWindow(page, state, placeId);
    default:
      return false;
  }
}

// 画面を移るボタンに付ける。クリック（Ctrl・Shift つき）と中ボタンのクリックで open を呼ぶ。
// 中ボタンを押したときの自動スクロール（Windows）は止める
export function linkHandlers<T extends Element>(open: (event: React.MouseEvent<T>) => void) {
  return {
    onClick: (event: React.MouseEvent<T>) => open(event),
    onAuxClick: (event: React.MouseEvent<T>) => {
      if (event.button === 1) {
        event.preventDefault();
        open(event);
      }
    },
    onMouseDown: (event: React.MouseEvent<T>) => {
      if (event.button === 1) {
        event.preventDefault();
      }
    },
  };
}

// 選んで使う一覧（Ctrl・Shift のクリックが複数選択のもの）に付ける。中ボタンのクリックだけで新しいタブに開く
export function middleClickHandlers<T extends Element>(open: (event: React.MouseEvent<T>) => void) {
  const { onAuxClick, onMouseDown } = linkHandlers(open);
  return { onAuxClick, onMouseDown };
}

// ---- デスクトップアプリのタブの帯・キー ----

export type TabInfo = { label: string; title: string };
// maximized はウィンドウを最大化しているか（帯の □ の絵）
export type TabList = { tabs: TabInfo[]; active: string; canReopen: boolean; maximized: boolean };

export const TABS_EVENT = "ari-works://tabs";

export function tabsAvailable() {
  return isTauri();
}

// このタブ（画面）宛ての知らせだけを受ける（tabs.rs の emit_to）。@tauri-apps/api/event の listen は宛先を見ずに
// ほかのタブ宛ての知らせも受けるので、タブ宛ての知らせには使わない（ほかのウィンドウのタブの並びが帯に映る・
// 閉じる前の確かめにほかのタブが答えるなど。2026-12-01）。デスクトップアプリだけで呼ぶ
export function listenHere<T>(event: string, handler: EventCallback<T>) {
  return getCurrentWebview().listen<T>(event, handler);
}

export function getTabList() {
  return invoke<TabList | null>("tab_list");
}

// このタブのウィンドウのタブの並び（デスクトップアプリだけ。ブラウザ・まだ届いていないときは null）。
// 帯（TabStrip）と枠（WindowFrame）で 1 つを使う。タブをほかのウィンドウへ移したときも、移した先の並びが届く
let tabList: TabList | null = null;
let tabListEvent = false;
let tabListStarted = false;
const tabListListeners = new Set<() => void>();

function setTabList(list: TabList) {
  tabList = list;
  tabListListeners.forEach((listener) => listener());
}

function startTabList() {
  if (tabListStarted || !tabsAvailable()) {
    return;
  }
  tabListStarted = true;
  // 先に知らせを受け始めてから今の並びを聞く（間の変更を取りこぼさない）。知らせが先に届いていれば、それが新しい
  void listenHere<TabList>(TABS_EVENT, (event) => {
    tabListEvent = true;
    setTabList(event.payload);
  })
    .then(() => getTabList())
    .then((list) => {
      if (list && !tabListEvent) {
        setTabList(list);
      }
    })
    .catch(console.error);
}

export function useTabList() {
  return useSyncExternalStore(
    (listener) => {
      startTabList();
      tabListListeners.add(listener);
      return () => {
        tabListListeners.delete(listener);
      };
    },
    () => tabList,
  );
}

export function activateTab(label: string) {
  return invoke("activate_tab", { label });
}

export function stepTab(step: number) {
  return invoke("step_tab", { step });
}

export function selectTab(index: number) {
  return invoke("select_tab", { index });
}

// 並べ替える。ほかのウィンドウのタブなら、このウィンドウの index の位置へ移す
export function moveTab(label: string, index: number) {
  return invoke("move_tab", { label, index });
}

// タブのドラッグが終わった（ほかのウィンドウへ移す・新しいウィンドウにする。dropped はどこかの帯に落としたか。tabs.rs の tab_drag_end）
export function tabDragEnd(label: string, dropped: boolean) {
  return invoke("tab_drag_end", { label, dropped });
}

export function reopenTab() {
  return invoke("reopen_tab");
}

// ウィンドウの枠の操作（帯の ─ □ × ・つかんで動かす・四辺で大きさを変える）。Tauri の getCurrentWindow は
// タブを作ったときのウィンドウを覚えたままなので使わない（タブをほかのウィンドウへ移すと、前のウィンドウを動かしてしまう）。
// デスクトップアプリ（tabs.rs）が呼んだタブの今のウィンドウを操作する
export type ResizeDirection = "North" | "South" | "West" | "East" | "NorthWest" | "NorthEast" | "SouthWest" | "SouthEast";

export const windowFrame = {
  minimize: () => invoke("window_minimize"),
  toggleMaximize: () => invoke("window_toggle_maximize"),
  startDragging: () => invoke("window_start_dragging"),
  startResizeDragging: (direction: ResizeDirection) => invoke("window_start_resize_dragging", { direction }),
  // OS の × と同じく、保存していない変更などを確かめてから閉じる
  close: () => invoke("window_request_close"),
};

// タブの題（帯とウィンドウの題）。画面の名前（MainLayout が setBaseTitle）に、開いているものの名前（usePageTitle）があればそちら
let baseTitle = "";
let pageTitle: string | null = null;
let lastTitle: string | null = null;

function updateTitle() {
  const title = pageTitle || baseTitle;
  document.title = title ? `${title} - ari-works` : "ari-works";
  if (!isTauri() || title === lastTitle) {
    return;
  }
  lastTitle = title;
  void invoke("set_tab_title", { title }).catch(console.error);
}

export function setBaseTitle(title: string) {
  baseTitle = title;
  updateTitle();
}

// 開いている Note・Wiki・フォルダなどの名前をタブの題にする（空なら画面の名前）
export function usePageTitle(title: string | null | undefined) {
  useEffect(() => {
    pageTitle = title || null;
    updateTitle();
    return () => {
      pageTitle = null;
      updateTitle();
    };
  }, [title]);
}

// タブを閉じる前に確かめること（保存していない変更など）。各タブの画面が答える（App.tsx）
export function tabCloseReasons(labels: string[]) {
  return invoke<string[]>("tab_close_reasons", { labels });
}

export function closeTabs(labels: string[]) {
  return invoke("close_tabs", { labels });
}

// タブを開き直すキー・選ぶキー（ブラウザと同じ。設定では変えない）。入力中でも効く
export type TabKey =
  | { kind: "new" }
  | { kind: "close" }
  | { kind: "reopen" }
  | { kind: "step"; step: 1 | -1 }
  | { kind: "select"; index: number };

export function tabKeyOf(event: Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "key" | "code">): TabKey | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) {
    return null;
  }
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (key === "Tab") {
    return { kind: "step", step: event.shiftKey ? -1 : 1 };
  }
  if (key === "PageDown" && !event.shiftKey) {
    return { kind: "step", step: 1 };
  }
  if (key === "PageUp" && !event.shiftKey) {
    return { kind: "step", step: -1 };
  }
  if (key === "t") {
    return event.shiftKey ? { kind: "reopen" } : { kind: "new" };
  }
  if (key === "w" && !event.shiftKey) {
    return { kind: "close" };
  }
  if (key === "F4" && !event.shiftKey) {
    return { kind: "close" };
  }
  // Ctrl+1〜8 はその番目、Ctrl+9 は一番右（テンキーも）
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1];
  if (digit && !event.shiftKey) {
    const number = Number(digit);
    return { kind: "select", index: number === 9 ? -1 : number - 1 };
  }
  return null;
}

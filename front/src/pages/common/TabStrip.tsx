import { Plus, RotateCcw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { twMerge } from "tailwind-merge";

import { useApp } from "@/app/AppContext";
import {
  activateTab,
  closeTabs,
  getTabList,
  moveTab,
  onTabsChanged,
  openNewTab,
  reopenTab,
  tabCloseReasons,
  tabDragEnd,
  type TabList,
  tabsAvailable,
} from "@/app/tabs";
import ContextMenu, { type ContextMenuItem } from "@/components/common/ContextMenu";
import { AppMark, startWindowDrag, useStripMounted, WINDOW_DRAG_ATTR, WindowButtons } from "@/pages/common/WindowFrame";

// タブを閉じる。保存していない変更などがあれば確かめる（どのタブの分もまとめて）
export function useCloseTabs() {
  const { showConfirm, showMessage } = useApp();
  return async (labels: string[]) => {
    if (labels.length === 0) {
      return;
    }
    try {
      const reasons = await tabCloseReasons(labels);
      const what = labels.length === 1 ? "タブ" : `${labels.length} 個のタブ`;
      if (reasons.length > 0 && !(await showConfirm(`${reasons.join("")}${what}を閉じますか？`))) {
        return;
      }
      await closeTabs(labels);
    } catch (error) {
      console.error(error);
      showMessage("error", "タブを閉じられませんでした");
    }
  };
}

// 今のウィンドウのタブの並び（デスクトップアプリだけ。ブラウザでは null）
export function useTabList() {
  const [list, setList] = useState<TabList | null>(null);
  useEffect(() => {
    if (!tabsAvailable()) {
      return;
    }
    let stop: (() => void) | undefined;
    let cancelled = false;
    void onTabsChanged(setList).then((unlisten) => {
      if (cancelled) {
        unlisten();
      } else {
        stop = unlisten;
      }
    });
    getTabList()
      .then((current) => !cancelled && current && setList(current))
      .catch(console.error);
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);
  return list;
}

// 帯で運ぶタブのデータの種類。ほかのウィンドウの帯へ落とすと、そのウィンドウへ移す
const TAB_DRAG_TYPE = "text/x-ari-tab";

function isTabDrag(event: React.DragEvent) {
  return event.dataTransfer.types.includes(TAB_DRAG_TYPE);
}

// タブの帯（FN0301-BR42）。デスクトップアプリでは、タブが 1 つでもヘッダーの上にいつも出す（ブラウザと同じ）。
// クリックで選ぶ、中ボタン・× で閉じる、ドラッグで並べ替え、右クリックでメニュー、＋ で新しいタブ
export default function TabStrip() {
  const list = useTabList();
  const closeTabsChecked = useCloseTabs();
  const [menu, setMenu] = useState<{ x: number; y: number; label: string } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  useStripMounted();

  if (!list) {
    return null;
  }
  const labels = list.tabs.map((tab) => tab.label);

  const menuItems: ContextMenuItem[] = menu
    ? [
        { label: "新しいタブ", icon: Plus, shortcut: "Ctrl+T", onSelect: () => void openNewTab("/", null, true) },
        {
          label: "閉じたタブを開き直す",
          icon: RotateCcw,
          shortcut: "Ctrl+Shift+T",
          disabled: !list.canReopen,
          onSelect: () => void reopenTab(),
        },
        "separator",
        { label: "閉じる", icon: X, shortcut: "Ctrl+W", onSelect: () => void closeTabsChecked([menu.label]) },
        {
          label: "ほかのタブを閉じる",
          onSelect: () => void closeTabsChecked(labels.filter((label) => label !== menu.label)),
        },
        {
          label: "右側のタブを閉じる",
          disabled: labels.indexOf(menu.label) === labels.length - 1,
          onSelect: () => void closeTabsChecked(labels.slice(labels.indexOf(menu.label) + 1)),
        },
      ]
    : [];

  return (
    <div
      role="tablist"
      aria-label="タブ"
      // OS の枠の代わり（アプリの名前・タブ・ ─ □ ×）。アプリの名前と空いているところをつかむとウィンドウが動く（WindowFrame.tsx）
      {...{ [WINDOW_DRAG_ATTR]: "" }}
      onMouseDown={startWindowDrag}
      className="flex h-9 shrink-0 items-stretch border-b border-border bg-muted/60 pl-2"
      // 帯の空いているところへ落としたら一番右へ（ほかのウィンドウのタブなら、このウィンドウへ移す）
      onDragOver={(event) => {
        if (isTabDrag(event)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        }
      }}
      onDrop={(event) => {
        const label = event.dataTransfer.getData(TAB_DRAG_TYPE);
        if (label) {
          event.preventDefault();
          void moveTab(label, list.tabs.length);
        }
        setDragging(null);
      }}
    >
      <AppMark />
      <div className="flex min-w-0 items-end gap-0.5 overflow-x-auto pt-1">
      {list.tabs.map((tab, index) => {
        const active = tab.label === list.active;
        const title = tab.title || "読み込み中…";
        return (
          <div
            key={tab.label}
            role="tab"
            aria-selected={active}
            title={title}
            draggable
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData(TAB_DRAG_TYPE, tab.label);
              setDragging(tab.label);
            }}
            onDragEnd={(event) => {
              setDragging(null);
              // ほかのウィンドウの帯へ落としたものはここで移す（ドラッグの途中で移すと固まるため）。どの帯にも落とさなかったら、
              // ほかのウィンドウの上ならそこへ移し、外なら新しいウィンドウにする（ブラウザと同じ。tabs.rs の tab_drag_end）
              tabDragEnd(tab.label, event.dataTransfer.dropEffect !== "none").catch(console.error);
            }}
            onDragOver={(event) => {
              if (isTabDrag(event)) {
                event.preventDefault();
                event.stopPropagation();
                event.dataTransfer.dropEffect = "move";
              }
            }}
            onDrop={(event) => {
              event.preventDefault();
              event.stopPropagation();
              // ほかのウィンドウのタブも受ける（そのウィンドウからこのウィンドウへ移す）
              const label = event.dataTransfer.getData(TAB_DRAG_TYPE);
              if (label && label !== tab.label) {
                void moveTab(label, index);
              }
              setDragging(null);
            }}
            onClick={() => !active && void activateTab(tab.label)}
            onMouseDown={(event) => {
              if (event.button === 1) {
                event.preventDefault();
              }
            }}
            onAuxClick={(event) => {
              if (event.button === 1) {
                event.preventDefault();
                void closeTabsChecked([tab.label]);
              }
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              setMenu({ x: event.clientX, y: event.clientY, label: tab.label });
            }}
            className={twMerge(
              "group flex h-8 max-w-56 min-w-24 shrink cursor-default items-center gap-1 rounded-t-md border border-b-0 pr-1 pl-3 text-xs select-none",
              active
                ? "border-border bg-background font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:bg-background/60 hover:text-foreground",
              dragging === tab.label && "opacity-50",
            )}
          >
            <span className="min-w-0 flex-1 truncate">{title}</span>
            <button
              type="button"
              aria-label={`「${title}」を閉じる`}
              title="閉じる（Ctrl+W）"
              onClick={(event) => {
                event.stopPropagation();
                void closeTabsChecked([tab.label]);
              }}
              className={twMerge(
                "flex size-5 shrink-0 items-center justify-center rounded hover:bg-accent",
                active ? "opacity-100" : "opacity-0 group-hover:opacity-100",
              )}
            >
              <X size={12} />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        aria-label="新しいタブ"
        title="新しいタブ（Ctrl+T）"
        onClick={() => void openNewTab("/", null, true)}
        className="mb-0.5 ml-1 flex size-7 shrink-0 items-center justify-center self-center rounded text-muted-foreground hover:bg-background/60 hover:text-foreground"
      >
        <Plus size={14} />
      </button>
      </div>
      <div {...{ [WINDOW_DRAG_ATTR]: "" }} className="min-w-10 flex-1" />
      <WindowButtons />
      <ContextMenu position={menu} items={menuItems} onClose={() => setMenu(null)} />
    </div>
  );
}

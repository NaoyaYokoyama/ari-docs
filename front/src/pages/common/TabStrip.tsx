import { Plus, RotateCcw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { twMerge } from "tailwind-merge";

import { useApp } from "@/app/AppContext";
import {
  activateTab,
  closeTabs,
  moveTab,
  openNewTab,
  reopenTab,
  tabCloseReasons,
  tabDragEnd,
  useTabList,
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
  // タブを落とすと入る位置（0 は一番左の前、タブの数は一番右の後ろ）。null は出さない。ブラウザと同じく縦の線で示す
  const [dropSlot, setDropSlot] = useState<number | null>(null);
  useStripMounted();

  // 線を必ず消す（ほかのウィンドウ・帯の外で放したときは、この帯に drop・dragleave が届かないことがある。
  // ドラッグの間はマウスの動きが届かないので、動きが届いたらドラッグは終わっている）
  const showingSlot = dropSlot !== null;
  useEffect(() => {
    if (!showingSlot) {
      return;
    }
    const clear = () => setDropSlot(null);
    window.addEventListener("mousemove", clear);
    window.addEventListener("dragend", clear);
    window.addEventListener("drop", clear);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("mousemove", clear);
      window.removeEventListener("dragend", clear);
      window.removeEventListener("drop", clear);
      window.removeEventListener("blur", clear);
    };
  }, [showingSlot]);

  if (!list) {
    return null;
  }
  const labels = list.tabs.map((tab) => tab.label);

  // このウィンドウのタブを動かしても今と同じ位置になるところ（自分の前と後ろ）には線を出さない
  const fromIndex = dragging ? list.tabs.findIndex((tab) => tab.label === dragging) : -1;
  const showSlot = (slot: number) => {
    setDropSlot(fromIndex >= 0 && (slot === fromIndex || slot === fromIndex + 1) ? null : slot);
  };
  // 落とした位置（線の位置）へ移す。このウィンドウのタブは、抜いた後の並びでの位置にする
  const dropAt = (label: string, slot: number) => {
    setDropSlot(null);
    setDragging(null);
    const from = list.tabs.findIndex((tab) => tab.label === label);
    if (from < 0) {
      void moveTab(label, slot);
      return;
    }
    const index = slot > from ? slot - 1 : slot;
    if (index !== from) {
      void moveTab(label, index);
    }
  };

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
          showSlot(list.tabs.length);
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as globalThis.Node | null)) {
          setDropSlot(null);
        }
      }}
      onDrop={(event) => {
        const label = event.dataTransfer.getData(TAB_DRAG_TYPE);
        if (label) {
          event.preventDefault();
          dropAt(label, list.tabs.length);
          return;
        }
        setDropSlot(null);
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
              setDropSlot(null);
              // ほかのウィンドウの帯へ落としたものはここで移す（ドラッグの途中で移すと固まるため）。どの帯にも落とさなかったら、
              // ほかのウィンドウの上ならそこへ移し、外なら新しいウィンドウにする（ブラウザと同じ。tabs.rs の tab_drag_end）
              tabDragEnd(tab.label, event.dataTransfer.dropEffect !== "none").catch(console.error);
            }}
            onDragOver={(event) => {
              if (isTabDrag(event)) {
                event.preventDefault();
                event.stopPropagation();
                event.dataTransfer.dropEffect = "move";
                // タブの左半分なら前、右半分なら後ろ（ブラウザと同じ）
                const rect = event.currentTarget.getBoundingClientRect();
                showSlot(event.clientX < rect.left + rect.width / 2 ? index : index + 1);
              }
            }}
            onDrop={(event) => {
              event.preventDefault();
              event.stopPropagation();
              // ほかのウィンドウのタブも受ける（そのウィンドウからこのウィンドウへ移す）
              const label = event.dataTransfer.getData(TAB_DRAG_TYPE);
              const rect = event.currentTarget.getBoundingClientRect();
              const slot = event.clientX < rect.left + rect.width / 2 ? index : index + 1;
              if (label) {
                dropAt(label, slot);
                return;
              }
              setDropSlot(null);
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
              "group relative flex h-8 max-w-56 min-w-24 shrink cursor-default items-center gap-1 rounded-t-md border border-b-0 pr-1 pl-3 text-xs select-none",
              active
                ? "border-border bg-background font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:bg-background/60 hover:text-foreground",
              dragging === tab.label && "opacity-50",
            )}
          >
            {/* 落とすと入る位置の線（前・一番右なら後ろ） */}
            {(dropSlot === index || (dropSlot === list.tabs.length && index === list.tabs.length - 1)) && (
              <span
                aria-hidden
                className={twMerge(
                  "pointer-events-none absolute top-1 bottom-0 z-10 w-0.5 rounded-full bg-brand",
                  dropSlot === index ? "-left-0.5" : "-right-0.5",
                )}
              />
            )}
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

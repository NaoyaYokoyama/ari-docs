import { getCurrentWindow } from "@tauri-apps/api/window";
import { Copy, Minus, Square, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { twMerge } from "tailwind-merge";

import { tabsAvailable } from "@/app/tabs";

// ウィンドウの枠（デスクトップアプリ。FN0301-BR42）。ブラウザ（Chrome・Edge）と同じく OS の枠を消し、
// タブの帯にアプリの名前・タブ・ ─ □ × を並べて縦の幅を空ける。アプリの名前と帯の空いているところをつかむと
// ウィンドウが動き、ダブルクリックで最大化。大きさは四辺・四隅をつかんで変える（Tauri は子の画面（タブ）に
// 端のつかみ方を付けないため、画面の側で startResizeDragging を呼ぶ）

// つかむとウィンドウが動くところ（中のタブ・ボタンは除く）
export const WINDOW_DRAG_ATTR = "data-window-drag";

export function startWindowDrag(event: React.MouseEvent) {
  if (event.button !== 0 || !tabsAvailable()) {
    return;
  }
  const target = event.target as HTMLElement;
  if (!target.closest(`[${WINDOW_DRAG_ATTR}]`) || target.closest("button, [role=tab], input")) {
    return;
  }
  event.preventDefault();
  const window = getCurrentWindow();
  // 2 回目の押し下げはダブルクリック（最大化と戻す）
  void (event.detail === 2 ? window.toggleMaximize() : window.startDragging()).catch(console.error);
}

// 最大化しているか（大きさが変わるたびに確かめる）
function useMaximized() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    if (!tabsAvailable()) {
      return;
    }
    const window = getCurrentWindow();
    const check = () => void window.isMaximized().then(setMaximized).catch(console.error);
    check();
    let stop: (() => void) | undefined;
    let cancelled = false;
    void window.onResized(check).then((unlisten) => {
      if (cancelled) {
        unlisten();
      } else {
        stop = unlisten;
      }
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);
  return maximized;
}

// アプリの印と名前（つかむとウィンドウが動く）
export function AppMark() {
  return (
    <div {...{ [WINDOW_DRAG_ATTR]: "" }} className="flex shrink-0 items-center gap-1.5 self-stretch pr-3 pl-1 select-none">
      <img src="/favicon.svg" alt="" width={16} height={16} className="pointer-events-none" />
      <span className="pointer-events-none text-xs font-semibold tracking-tight text-foreground">ari-docs</span>
    </div>
  );
}

// ─ □ ×（× は OS の × と同じく、保存していない変更などを確かめてから閉じる）
export function WindowButtons() {
  const maximized = useMaximized();
  const window = getCurrentWindow();
  const base =
    "flex h-full w-11 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:text-foreground";
  return (
    <div className="flex shrink-0 self-stretch">
      <button type="button" aria-label="最小化" title="最小化" onClick={() => void window.minimize()} className={twMerge(base, "hover:bg-accent")}>
        <Minus size={15} />
      </button>
      <button
        type="button"
        aria-label={maximized ? "元の大きさに戻す" : "最大化"}
        title={maximized ? "元の大きさに戻す" : "最大化"}
        onClick={() => void window.toggleMaximize()}
        className={twMerge(base, "hover:bg-accent")}
      >
        {maximized ? <Copy size={12} className="-scale-x-100" /> : <Square size={12} />}
      </button>
      <button
        type="button"
        aria-label="閉じる"
        title="閉じる"
        onClick={() => void window.close()}
        className={twMerge(base, "hover:bg-destructive hover:text-white")}
      >
        <X size={16} />
      </button>
    </div>
  );
}

// タブの帯が出ているか（出ていない画面（ログイン・初回起動など）では、代わりに上に細い枠を出す）
let stripCount = 0;
const stripListeners = new Set<() => void>();

export function useStripMounted() {
  useEffect(() => {
    stripCount += 1;
    stripListeners.forEach((listener) => listener());
    return () => {
      stripCount -= 1;
      stripListeners.forEach((listener) => listener());
    };
  }, []);
}

function useHasStrip() {
  return useSyncExternalStore(
    (listener) => {
      stripListeners.add(listener);
      return () => {
        stripListeners.delete(listener);
      };
    },
    () => stripCount > 0,
  );
}

type ResizeDirection = Parameters<ReturnType<typeof getCurrentWindow>["startResizeDragging"]>[0];

const EDGES: { direction: ResizeDirection; className: string }[] = [
  { direction: "North", className: "inset-x-2 top-0 h-[5px] cursor-ns-resize" },
  { direction: "South", className: "inset-x-2 bottom-0 h-[5px] cursor-ns-resize" },
  { direction: "West", className: "inset-y-2 left-0 w-[5px] cursor-ew-resize" },
  { direction: "East", className: "inset-y-2 right-0 w-[5px] cursor-ew-resize" },
  { direction: "NorthWest", className: "top-0 left-0 size-2 cursor-nwse-resize" },
  { direction: "NorthEast", className: "top-0 right-0 size-2 cursor-nesw-resize" },
  { direction: "SouthWest", className: "bottom-0 left-0 size-2 cursor-nesw-resize" },
  { direction: "SouthEast", className: "right-0 bottom-0 size-2 cursor-nwse-resize" },
];

// 画面の一番外側に置く。四辺・四隅のつかむところと、タブの帯の無い画面の上の枠
export default function WindowFrame() {
  const maximized = useMaximized();
  const hasStrip = useHasStrip();
  if (!tabsAvailable()) {
    return null;
  }
  return (
    <>
      {!hasStrip && (
        <div
          {...{ [WINDOW_DRAG_ATTR]: "" }}
          onMouseDown={startWindowDrag}
          className="fixed inset-x-0 top-0 z-40 flex h-9 items-stretch"
        >
          <AppMark />
          <div className="flex-1" />
          <WindowButtons />
        </div>
      )}
      {!maximized &&
        EDGES.map(({ direction, className }) => (
          <div
            key={direction}
            aria-hidden
            onMouseDown={(event) => {
              if (event.button === 0) {
                event.preventDefault();
                void getCurrentWindow().startResizeDragging(direction).catch(console.error);
              }
            }}
            className={twMerge("fixed z-[60]", className)}
          />
        ))}
    </>
  );
}

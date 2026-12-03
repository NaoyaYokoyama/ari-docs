import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, FolderOpen, Upload } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { twMerge } from "tailwind-merge";

import { useApp } from "@/app/AppContext";
import { middleClickHandlers } from "@/app/tabs";
import EmptyState from "@/components/common/EmptyState";
import Spinner from "@/components/common/Spinner";
import { errorMessage } from "@/lib/format";
import { useNodeColumns } from "@/pages/node/nodeColumns";
import {
  canDragOut,
  canDropInto,
  draggedPaths,
  endNodeDrag,
  filesFromDrop,
  isDragFrom,
  isFileDrag,
  isFromOtherPlace,
  isNodeDrag,
  nodeDropEffect,
  startDragOut,
  startNodeDrag,
  wantsCopy,
} from "@/pages/node/nodeDrag";
import { parentPath } from "@/pages/node/nodePath";
import type { Node } from "@/types/node";
import { NodeType } from "@/types/nodeType";
import type { UploadFile } from "@/types/uploadFile";
import { inSidebar } from "@/vim/panes";
import { useVimHandlers } from "@/vim/vimHandlers";

type Props = {
  nodes: Node[];
  loading: boolean;
  selected: Set<string>;
  onSelectionChange: (selected: Set<string>) => void;
  // 切り取り中のもの（薄く表示する）
  cutPaths: Set<string>;
  // 名前を変えている行
  renamingPath: string;
  onRenameEnd: (node: Node, newName: string | null) => void;
  // フォルダは中を開き、ファイルは OS のアプリで開く
  onOpen: (node: Node) => void;
  // フォルダを新しいタブで開く（中ボタンのクリック。FN0301-BR42）。active なら開いたタブを選ぶ（Shift）
  onOpenInNewTab?: (node: Node, active: boolean) => void;
  // プレビュー（Space と同じ）
  onPreview: (node: Node) => void;
  // 行（node）か空いているところ（null）の右クリック・「︙」
  onMenu: (position: { x: number; y: number }, node: Node | null) => void;
  // OS のファイル・フォルダのドロップ。destPath は表示中のフォルダか、ドロップしたフォルダの行
  onDropFiles: (files: UploadFile[], destPath: string) => void;
  // 一覧の行のドロップ（移動。copy が true ならコピー）
  onDropNodes: (paths: string[], destPath: string, copy: boolean) => void;
  currentPath: string;
  // キー操作（↑↓）を受けるか（ダイアログ・メニューを開いている間は受けない）
  keyboardEnabled: boolean;
  // Vim モードの範囲選択（V）の間は、j・k などで選ぶ範囲を広げる
  visual: boolean;
  emptyTitle: string;
};

// 囲んで選ぶ（FN0301-BR35）を始められる列。名前と操作のボタンの列は、行のドラッグ（移動・コピー）に使う
const LASSO_COLUMNS = new Set(["description", "updatedBy", "updatedAt", "size"]);
// これより動かしたら囲み始める（クリックと見分ける）
const LASSO_THRESHOLD = 4;
// 一覧の上下の端からこの幅に入ったら、囲みながらスクロールする
const LASSO_EDGE = 32;

type Lasso = { x0: number; y0: number; x1: number; y1: number };

// 多い一覧で、一度に描く行の数（下までスクロールすると続きを描く）
const ROW_PAGE = 300;

// 一覧が狭いとき（右のプレビューを出したとき・ウィンドウが狭いとき）に出さない列。名前の幅を残すため。
// 説明はプレビュー・詳細でも見られる。幅は一覧（@container）の幅で決める
const NARROW_HIDDEN: Record<string, string> = {
  description: "hidden @4xl:table-cell",
  updatedBy: "hidden @2xl:table-cell",
};

function NodeTable({
  nodes,
  loading,
  selected,
  onSelectionChange,
  cutPaths,
  renamingPath,
  onRenameEnd,
  onOpen,
  onOpenInNewTab,
  onPreview,
  onMenu,
  onDropFiles,
  onDropNodes,
  currentPath,
  keyboardEnabled,
  visual,
  emptyTitle,
}: Props) {
  const { user, showMessage } = useApp();
  const [sorting, setSorting] = useState<SortingState>([{ id: "name", desc: false }]);
  // ドロップ先。表示中のフォルダ（背景）は currentPath、フォルダの行はそのパス。null はドラッグしていない
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  // 背景へのドロップが、OS のファイル（アップロード）か、ほかのウィンドウの行（移動）か
  const [dropKind, setDropKind] = useState<"files" | "nodes">("files");
  // ドロップの枠を必ず消す。ほかのウィンドウ・外のアプリへ落とした・ウィンドウの外で放したときは、この画面に
  // drop・dragleave が届かず枠が残ることがあった（2026-12-02）。ドラッグの間はマウスの動きが届かないので、
  // 動きが届いた（ドラッグが終わった）ら消す
  const dragging = dropTarget !== null;
  useEffect(() => {
    if (!dragging) {
      return;
    }
    const clear = () => setDropTarget(null);
    window.addEventListener("mousemove", clear);
    window.addEventListener("drop", clear);
    window.addEventListener("dragend", clear);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("mousemove", clear);
      window.removeEventListener("drop", clear);
      window.removeEventListener("dragend", clear);
      window.removeEventListener("blur", clear);
    };
  }, [dragging]);
  // Shift で範囲を選ぶときの起点
  const anchor = useRef<string | null>(null);
  // 囲んで選ぶ（FN0301-BR35）。座標は一覧の中身の上の位置（スクロールしても変わらない）
  const listRef = useRef<HTMLDivElement>(null);
  const [lasso, setLasso] = useState<Lasso | null>(null);
  // 囲み終えたときのクリックで、選んだものを消さないように
  const suppressClick = useRef(false);

  // チェックボックスの動き（toggleCheck）は下で選び方と一緒に決める。列を作り直さないよう、ref を通して呼ぶ
  const toggle = useCallback((path: string, range: boolean) => toggleRef.current(path, range), []);
  const columns = useNodeColumns({
    nodes,
    selected,
    onSelectionChange,
    onToggle: toggle,
    shared: user?.mode !== "local",
    renamingPath,
    onRenameEnd,
    onPreview,
    onMenu,
  });

  const table = useReactTable({
    data: nodes,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const rows = table.getRowModel().rows;
  const orderedPaths = rows.map((row) => row.original.path);

  // 多い一覧（数千件）は、まず ROW_PAGE 行だけを描き、下までスクロールしたら続きを描く（すべてを一度に描くと数秒かかるため）。
  // 選んでいる行（キーで動かした先・検索から開いたもの）までは必ず描く。すべて選ぶ・範囲選択はデータで行うので、描いていない行も選べる
  const [shownCount, setShownCount] = useState(ROW_PAGE);
  const folderKey = rows[0] ? rows[0].original.path.slice(0, rows[0].original.path.lastIndexOf("/") + 1) : "";
  useEffect(() => setShownCount(ROW_PAGE), [folderKey]);
  const lastSelected = [...selected].pop();
  const focusIndex = lastSelected ? orderedPaths.indexOf(lastSelected) : -1;
  const renameIndex = renamingPath ? orderedPaths.indexOf(renamingPath) : -1;
  const visibleCount = Math.max(shownCount, focusIndex + 50, renameIndex + 50);
  const visibleRows = rows.length > visibleCount ? rows.slice(0, visibleCount) : rows;
  const moreRef = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    const target = moreRef.current;
    if (!target) {
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setShownCount((count) => count + ROW_PAGE);
      }
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [visibleRows.length, rows.length]);

  // 起点（Shift で範囲を選ぶときの anchor）から path までの行。起点が無い・一覧に無ければ null
  const rangeFromAnchor = (path: string) => {
    if (!anchor.current || !orderedPaths.includes(anchor.current)) {
      return null;
    }
    const from = orderedPaths.indexOf(anchor.current);
    const to = orderedPaths.indexOf(path);
    return orderedPaths.slice(Math.min(from, to), Math.max(from, to) + 1);
  };

  // path を選びに足す・外して、そこを次の起点にする
  const toggleOne = (path: string) => {
    anchor.current = path;
    const next = new Set(selected);
    if (next.has(path)) {
      next.delete(path);
    } else {
      next.add(path);
    }
    onSelectionChange(next);
  };

  // クリック: そのものだけ、Ctrl（macOS は ⌘）: 足す・外す、Shift: 起点からの範囲
  const select = (node: Node, event: React.MouseEvent) => {
    const adding = event.ctrlKey || event.metaKey;
    const range = event.shiftKey ? rangeFromAnchor(node.path) : null;
    if (range) {
      onSelectionChange(new Set(adding ? [...selected, ...range] : range));
    } else if (adding) {
      toggleOne(node.path);
    } else {
      anchor.current = node.path;
      onSelectionChange(new Set([node.path]));
    }
  };

  // チェックボックス（FN0301-BR37）: 1 つを足す・外す。Shift なら起点からの範囲を足す
  const toggleCheck = (path: string, withRange: boolean) => {
    const range = withRange ? rangeFromAnchor(path) : null;
    if (range) {
      onSelectionChange(new Set([...selected, ...range]));
    } else {
      toggleOne(path);
    }
  };
  const toggleRef = useRef(toggleCheck);
  toggleRef.current = toggleCheck;

  // ↑↓ で選ぶ（Shift で範囲を広げる）。Vim モードの j・k・gg・G なども同じ動き（FN0702）
  const keyState = useRef({ orderedPaths, selected, onSelectionChange });
  keyState.current = { orderedPaths, selected, onSelectionChange };
  // nextIndex: 今の位置（選んでいなければ -1）と行の数から、次の位置を決める
  const moveSelection = (nextIndex: (index: number, length: number) => number, extend = false) => {
    const { orderedPaths: paths, selected: current, onSelectionChange: change } = keyState.current;
    if (paths.length === 0) {
      return;
    }
    const focus = [...current].pop();
    const index = focus ? paths.indexOf(focus) : -1;
    const targetIndex = Math.max(0, Math.min(paths.length - 1, nextIndex(index, paths.length)));
    const next = paths[targetIndex];
    if (extend && anchor.current && paths.includes(anchor.current)) {
      const from = paths.indexOf(anchor.current);
      // 範囲の最後を next にする（Set の最後の要素を基準に動くよう、next を最後に入れる）
      const range = paths.slice(Math.min(from, targetIndex), Math.max(from, targetIndex) + 1);
      change(new Set([...range.filter((path) => path !== next), next]));
    } else {
      anchor.current = next;
      change(new Set([next]));
    }
    // まだ描いていない行のときは、描いてから見える所へ
    requestAnimationFrame(() =>
      document.querySelector(`[data-path="${CSS.escape(next)}"]`)?.scrollIntoView({ block: "nearest" }),
    );
  };
  const moveRef = useRef(moveSelection);
  moveRef.current = moveSelection;

  // 選んでいなければ、下へは先頭・上へは末尾から
  const step = (delta: number) => (index: number, length: number) =>
    index === -1 ? (delta > 0 ? 0 : length - 1) : index + delta;

  useEffect(() => {
    if (!keyboardEnabled) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
        return;
      }
      if (event.altKey || event.ctrlKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable)) {
        return;
      }
      if (keyState.current.orderedPaths.length === 0) {
        return;
      }
      event.preventDefault();
      moveRef.current(step(event.key === "ArrowDown" ? 1 : -1), event.shiftKey);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [keyboardEnabled]);

  // 範囲選択を始めたら、今いる行（選んでいなければ先頭の行）を起点にする
  useEffect(() => {
    if (!visual) {
      return;
    }
    const { orderedPaths: paths, selected: current, onSelectionChange: change } = keyState.current;
    const focus = [...current].pop() ?? paths[0];
    if (focus) {
      anchor.current = focus;
      change(new Set([focus]));
    }
  }, [visual]);

  // 左のツリー（<C-h> で移ったとき）では使わず、ツリーの行の移動に回す
  const listMove = (nextIndex: Parameters<typeof moveSelection>[0]) => {
    if (inSidebar()) {
      return false;
    }
    moveSelection(nextIndex, visual);
  };
  useVimHandlers(
    {
      down: (count) => listMove(step(count)),
      up: (count) => listMove(step(-count)),
      halfDown: (count) => listMove(step(10 * count)),
      halfUp: (count) => listMove(step(-10 * count)),
      top: () => listMove(() => 0),
      bottom: () => listMove((_, length) => length - 1),
    },
    !!keyboardEnabled,
  );

  // 空いているところ・名前の外の列からドラッグすると、囲んだ行を選ぶ（エクスプローラーと同じ）。
  // Ctrl・Shift を押していれば、今選んでいるものに足す
  const startLasso = (event: React.MouseEvent<HTMLDivElement>) => {
    const list = listRef.current;
    const target = event.target as HTMLElement;
    if (event.button !== 0 || !list || renamingPath) {
      return;
    }
    const cell = target.closest<HTMLElement>("td[data-column]");
    const fromBackground = target === list || target.tagName === "TBODY" || target.tagName === "TABLE";
    if (!fromBackground && !(cell && LASSO_COLUMNS.has(cell.dataset.column ?? ""))) {
      return;
    }
    // 行のドラッグ（移動）と文字の選択を始めない
    event.preventDefault();
    const base = event.ctrlKey || event.metaKey || event.shiftKey ? new Set(selected) : new Set<string>();
    const point = (clientX: number, clientY: number) => {
      const rect = list.getBoundingClientRect();
      return { x: clientX - rect.left + list.scrollLeft, y: clientY - rect.top + list.scrollTop };
    };
    const start = point(event.clientX, event.clientY);
    let last = { clientX: event.clientX, clientY: event.clientY };
    let active = false;

    const update = () => {
      const end = point(last.clientX, last.clientY);
      if (!active) {
        if (Math.hypot(end.x - start.x, end.y - start.y) < LASSO_THRESHOLD) {
          return;
        }
        active = true;
      }
      setLasso({ x0: start.x, y0: start.y, x1: end.x, y1: end.y });
      const top = Math.min(start.y, end.y);
      const bottom = Math.max(start.y, end.y);
      const listTop = list.getBoundingClientRect().top - list.scrollTop;
      const inside: string[] = [];
      list.querySelectorAll<HTMLElement>("tr[data-path]").forEach((row) => {
        const rowRect = row.getBoundingClientRect();
        const rowTop = rowRect.top - listTop;
        if (rowTop < bottom && rowTop + rowRect.height > top) {
          inside.push(row.dataset.path ?? "");
        }
      });
      onSelectionChange(new Set([...base, ...inside]));
      if (inside.length > 0) {
        anchor.current = inside[start.y <= end.y ? inside.length - 1 : 0];
      }
    };

    // 端に寄せている間は、動かさなくてもスクロールを続ける
    const timer = window.setInterval(() => {
      const rect = list.getBoundingClientRect();
      const delta =
        last.clientY < rect.top + LASSO_EDGE ? -16 : last.clientY > rect.bottom - LASSO_EDGE ? 16 : 0;
      if (active && delta !== 0) {
        list.scrollTop += delta;
        update();
      }
    }, 30);

    const handleMove = (moveEvent: MouseEvent) => {
      last = { clientX: moveEvent.clientX, clientY: moveEvent.clientY };
      update();
    };
    const handleUp = () => {
      window.clearInterval(timer);
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleUp);
      if (active) {
        suppressClick.current = true;
        // クリックが来なかったとき（一覧の外で離した）のために、少し後で戻す
        window.setTimeout(() => {
          suppressClick.current = false;
        }, 0);
      }
      setLasso(null);
    };
    window.addEventListener("mousemove", handleMove);
    window.addEventListener("mouseup", handleUp);
  };

  // ほかの場所のウィンドウから運んだものは移せない（パスは場所の中でしか使えないため）
  const rejectOtherPlace = (event: React.DragEvent) => {
    if (isFromOtherPlace(event.dataTransfer)) {
      showMessage("error", "ほかの場所（自分の PC・共有サーバー）のウィンドウからは移せません");
      return true;
    }
    return false;
  };

  // 背景（表示中のフォルダ）へ行を落としても何も起きないか。移すときに、このフォルダにあるものしか運んでいなければ
  // 何もしない。Ctrl のコピーは同じフォルダにも「 - コピー」の名前で作る（エクスプローラーと同じ。
  // ほかのタブ・ウィンドウの同じフォルダへ Ctrl で落としても何も起きなかった。2026-12-02）。
  // ほかのウィンドウからの普通の行のドラッグは、落とすまで中身を読めないので、落とせるものとして扱う
  const isNoopBackgroundDrop = (event: React.DragEvent) => {
    if (wantsCopy(event)) {
      return false;
    }
    const paths = draggedPaths(event.dataTransfer);
    return (
      isDragFrom(currentPath) || (paths.length > 0 && paths.every((path) => parentPath(path) === currentPath))
    );
  };

  // 背景（表示中のフォルダ）へのドロップ。ほかのタブ・ウィンドウ（FN0301-BR36）から運んだ行は、
  // 表示中のフォルダへ移す（Ctrl でコピー）
  const handleBackgroundDrop = async (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDropTarget(null);
    if (isNodeDrag(event)) {
      if (isNoopBackgroundDrop(event) || rejectOtherPlace(event)) {
        return;
      }
      const copy = wantsCopy(event);
      // 移すときは、すでにこのフォルダにあるものは除く
      const paths = draggedPaths(event.dataTransfer).filter(
        (path) => copy || parentPath(path) !== currentPath,
      );
      if (paths.length > 0 && canDropInto(paths, currentPath)) {
        onDropNodes(paths, currentPath, copy);
      }
      return;
    }
    const files = await filesFromDrop(event.dataTransfer);
    if (files.length > 0) {
      onDropFiles(files, currentPath);
    }
  };

  const handleRowDrop = async (event: React.DragEvent, node: Node) => {
    event.preventDefault();
    event.stopPropagation();
    setDropTarget(null);
    if (isNodeDrag(event)) {
      if (rejectOtherPlace(event)) {
        return;
      }
      const paths = draggedPaths(event.dataTransfer);
      if (paths.length > 0 && canDropInto(paths, node.path)) {
        onDropNodes(paths, node.path, wantsCopy(event));
      }
      return;
    }
    const files = await filesFromDrop(event.dataTransfer);
    if (files.length > 0) {
      onDropFiles(files, node.path);
    }
  };

  return (
    <div
      // 一覧の幅で、出す列を変える（NARROW_HIDDEN）
      ref={listRef}
      // 下に余白を残す（ファイルが多くても、空いているところから囲み始められるように）
      className="@container relative min-h-0 flex-1 overflow-y-auto pb-16"
      // 画面の自動のテスト（e2e/folder-copy.spec.ts）が一覧の空いているところを探す目印
      data-node-list
      onMouseDown={startLasso}
      onClickCapture={(event) => {
        if (suppressClick.current) {
          suppressClick.current = false;
          event.stopPropagation();
        }
      }}
      onClick={(event) => {
        // 空いているところのクリックで選択を外す
        if (event.target === event.currentTarget) {
          onSelectionChange(new Set());
        }
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu({ x: event.clientX, y: event.clientY }, null);
      }}
      onDragOver={(event) => {
        if (!isFileDrag(event) && !isNodeDrag(event)) {
          return;
        }
        event.preventDefault();
        // 行の移動は、同じフォルダへは何もしない（落とせないカーソルにする）。ほかのウィンドウからなら表示中のフォルダへ移す
        if (isNodeDrag(event)) {
          if (isNoopBackgroundDrop(event)) {
            event.dataTransfer.dropEffect = "none";
            setDropTarget(null);
            return;
          }
          event.dataTransfer.dropEffect = nodeDropEffect(event);
          setDropKind("nodes");
          setDropTarget(currentPath);
          return;
        }
        setDropKind("files");
        event.dataTransfer.dropEffect = "copy";
        setDropTarget(currentPath);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as globalThis.Node | null)) {
          setDropTarget(null);
        }
      }}
      onDrop={handleBackgroundDrop}
    >
      {loading && nodes.length === 0 ? (
        <Spinner />
      ) : nodes.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title={emptyTitle}
          description="「新しいフォルダ」「新しいファイル」で作るか、ファイル・フォルダをここにドラッグ＆ドロップしてアップロードできます"
        />
      ) : (
        <table className="w-full table-fixed border-collapse text-sm">
          <thead className="sticky top-0 z-10 bg-background">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id} className="border-b border-border">
                {headerGroup.headers.map((header) => {
                  const sorted = header.column.getIsSorted();
                  return (
                    <th
                      key={header.id}
                      // 幅は 16px を 1rem として rem にする（文字の大きさの設定に合わせて広げる。FN0701-BR10）
                      style={header.column.id === "name" ? undefined : { width: `${header.column.getSize() / 16}rem` }}
                      className={twMerge(
                        "h-9 px-3 text-left text-xs font-medium text-muted-foreground",
                        header.column.id === "size" && "text-right",
                        header.column.id === "actions" && "pr-0 pl-1.5",
                        header.column.id === "select" && "pr-0 pl-3",
                        NARROW_HIDDEN[header.column.id],
                        // 並べ替えられる列は、見出しのセル全体をボタンにする（文字の外も押せるように）
                        header.column.getCanSort() && "p-0",
                      )}
                    >
                      {header.column.getCanSort() ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className={twMerge(
                            "flex h-9 w-full items-center gap-1 px-3 hover:bg-accent/60 hover:text-foreground",
                            header.column.id === "size" && "justify-end",
                          )}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {sorted === "asc" && <ArrowUp size={12} />}
                          {sorted === "desc" && <ArrowDown size={12} />}
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>

          <tbody>
            {visibleRows.map((row) => {
              const node = row.original;
              const isSelected = selected.has(node.path);
              const folder = node.nodeType === NodeType.Folder;
              const isDropTarget = dropTarget === node.path && folder;
              return (
                <tr
                  key={row.id}
                  data-path={node.path}
                  aria-selected={isSelected}
                  draggable={renamingPath !== node.path}
                  className={twMerge(
                    "group cursor-default border-b border-border/60 select-none",
                    // 選んだ行は差し色の薄い背景（global.css の --selected。マウスを乗せたときの灰色と見分けやすく。エクスプローラーと同じ考え方）
                    isSelected ? "bg-selected" : "hover:bg-accent",
                    cutPaths.has(node.path) && "opacity-50",
                    isDropTarget && "bg-brand/10 outline-2 -outline-offset-2 outline-brand",
                  )}
                  onClick={(event) => {
                    select(node, event);
                    // ダブルクリックで開く。1 回目のクリックで選ぶと行の中身が描き直されて
                    // dblclick が届かないため、クリックの回数（detail）で見る
                    if (event.detail === 2 && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
                      onOpen(node);
                    }
                  }}
                  {...(folder && onOpenInNewTab
                    ? middleClickHandlers((event) => onOpenInNewTab(node, event.shiftKey))
                    : {})}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    // 選んでいないものを右クリックしたら、それだけを選ぶ（Windows のエクスプローラーと同じ）
                    if (!isSelected) {
                      anchor.current = node.path;
                      onSelectionChange(new Set([node.path]));
                    }
                    onMenu({ x: event.clientX, y: event.clientY }, node);
                  }}
                  onDragStart={(event) => {
                    const paths = isSelected ? [...selected] : [node.path];
                    if (!isSelected) {
                      onSelectionChange(new Set([node.path]));
                    }
                    // デスクトップアプリは OS のドラッグにして、LINE などの外のアプリへも渡せるようにする（FN0301-BR45）
                    const dragged = nodes.filter((item) => paths.includes(item.path));
                    if (canDragOut(dragged)) {
                      event.preventDefault();
                      startDragOut(dragged, currentPath).catch((error: unknown) =>
                        showMessage("error", errorMessage(error, "ファイルを運べませんでした")),
                      );
                      return;
                    }
                    startNodeDrag(event.dataTransfer, paths, currentPath);
                  }}
                  onDragEnd={() => {
                    endNodeDrag();
                    setDropTarget(null);
                  }}
                  onDragOver={(event) => {
                    if (!folder || (!isFileDrag(event) && !isNodeDrag(event))) {
                      return;
                    }
                    // ドラッグ中の行の中身は dragover では読めないため、選んでいる行を自分自身への移動とみなす
                    // （ほかのウィンドウから来たものは、ドロップしたときに確かめる）
                    if (isNodeDrag(event) && isDragFrom(currentPath) && !canDropInto([...selected], node.path)) {
                      return;
                    }
                    event.preventDefault();
                    event.stopPropagation();
                    event.dataTransfer.dropEffect = isNodeDrag(event) ? nodeDropEffect(event) : "copy";
                    setDropTarget(node.path);
                  }}
                  onDrop={(event) => {
                    if (folder) {
                      void handleRowDrop(event, node);
                    }
                  }}
                >
                  {row.getVisibleCells().map((cell) => (
                    <td
                      key={cell.id}
                      data-column={cell.column.id}
                      className={twMerge(
                        "h-10 px-3",
                        cell.column.id === "actions" && "pr-0 pl-1.5",
                        cell.column.id === "select" && "pr-0 pl-3",
                        NARROW_HIDDEN[cell.column.id],
                      )}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              );
            })}
            {visibleRows.length < rows.length && (
              <tr ref={moreRef}>
                <td colSpan={table.getVisibleLeafColumns().length} className="px-3 py-3 text-center text-xs text-muted-foreground">
                  ほか {rows.length - visibleRows.length} 件を読み込んでいます…
                  <button
                    type="button"
                    onClick={() => setShownCount(rows.length)}
                    className="ml-2 text-brand hover:underline"
                  >
                    すべて表示
                  </button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}

      {lasso && (
        <div
          className="pointer-events-none absolute z-20 border border-brand bg-brand/10"
          style={{
            left: Math.min(lasso.x0, lasso.x1),
            top: Math.min(lasso.y0, lasso.y1),
            width: Math.abs(lasso.x1 - lasso.x0),
            height: Math.abs(lasso.y1 - lasso.y0),
          }}
        />
      )}

      {dropTarget === currentPath && (
        <div className="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-brand bg-brand/5 text-sm font-medium text-brand">
          <Upload size={28} />
          {dropKind === "nodes" ? "ドロップしてこのフォルダへ移動（Ctrl でコピー）" : "ドロップしてこのフォルダにアップロード"}
        </div>
      )}
    </div>
  );
}

export default NodeTable;

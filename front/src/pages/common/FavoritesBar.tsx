import { ChevronsRight, EyeOff, PanelsTopLeft, SquarePlus, Star, StarOff } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { twMerge } from "tailwind-merge";

import { createFavoriteNode, deleteFavorite, updateFavoriteOrder } from "@/api/favorite";
import { getFavorites } from "@/api/home";
import { useApp } from "@/app/AppContext";
import { useFavoriteList } from "@/app/favorites";
import { setPreference } from "@/app/preferences";
import { linkHandlers, openElsewhere } from "@/app/tabs";
import { useGuardedNavigate } from "@/app/useGuardedNavigate";
import ContextMenu, { type ContextMenuItem } from "@/components/common/ContextMenu";
import { errorMessage } from "@/lib/format";
import { favoriteIcon, splitPath, targetOf } from "@/pages/home/openTarget";
import { draggedPaths, isNodeDrag } from "@/pages/node/nodeDrag";
import { SHORTCUT, shortcutLabel } from "@/shortcut/shortcut";
import type { Favorite } from "@/types/favorite";

// バーの中で並べ替えるときのデータの種類
const FAVORITE_DRAG_TYPE = "application/x-ari-favorite";

function nameOf(favorite: Favorite) {
  return favorite.nodeId ? splitPath(favorite.name)[0] || favorite.name : favorite.name;
}

function moved<T>(list: T[], from: number, to: number) {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(from < to ? to - 1 : to, 0, item);
  return next;
}

// お気に入りバー（FN0601-BR09）。ブラウザのブックマークバーと同じく、ヘッダーの下にお気に入りを左から並べる。
// クリックで開く（Ctrl・中ボタン・Shift は新しいタブ・ウィンドウ）、ドラッグで並べ替え、Folder の行を落とすと足す、
// 入りきらないものは右端の » から開く、右クリックでメニュー。出し入れは Ctrl+Shift+B・設定
export default function FavoritesBar() {
  const { favorites, setFavorites, reload } = useFavoriteList();
  const navigate = useGuardedNavigate();
  const { showMessage } = useApp();
  const location = useLocation();
  const listRef = useRef<HTMLDivElement>(null);
  // 入りきった数（それより後ろは » のメニュー）
  const [fit, setFit] = useState<number | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; favorite: Favorite | null } | null>(null);
  const [overflowMenu, setOverflowMenu] = useState<{ x: number; y: number } | null>(null);
  // 落とす位置（その項目の前。末尾は favorites.length）
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const dragFrom = useRef<number | null>(null);

  // ほかの画面で消えたもの（ファイル・Wiki の削除など）も映すため、画面を移るたびに読み直す
  useEffect(() => {
    void reload();
  }, [location.pathname, reload]);

  // 入りきらない項目は折り返して隠れる（高さが 1 行）。1 行目に収まった数を数える
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) {
      return;
    }
    const measure = () => {
      const items = Array.from(list.children) as HTMLElement[];
      const top = items[0]?.offsetTop ?? 0;
      const count = items.filter((item) => item.offsetTop === top).length;
      setFit(count);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [favorites]);

  const open = (favorite: Favorite, event?: React.MouseEvent) => {
    const target = targetOf(favorite);
    if (target) {
      void navigate(target[0], target[1], event);
    }
  };

  const save = (next: Favorite[]) => {
    setFavorites(next);
    updateFavoriteOrder(next.map((favorite) => favorite.favoriteId)).catch((error: unknown) => {
      showMessage("error", errorMessage(error, "並べ替えを保存できませんでした"));
      void reload();
    });
  };

  // Folder の行を落としたら、その位置にお気に入りを足す（すでにあるものは動かすだけ）
  const addNodes = async (paths: string[], index: number) => {
    if (!favorites) {
      return;
    }
    try {
      const ids: string[] = [];
      for (const path of paths) {
        const { data } = await createFavoriteNode(path);
        ids.push(data.favoriteId);
      }
      const { favoriteList } = await getFavorites();
      // 足したものを落とした位置へ（前に並んでいたものの数で位置を数える）
      const before = favorites.slice(0, index).map((favorite) => favorite.favoriteId).filter((id) => !ids.includes(id));
      const rest = favoriteList.filter((favorite) => !ids.includes(favorite.favoriteId));
      const head = rest.filter((favorite) => before.includes(favorite.favoriteId));
      const tail = rest.filter((favorite) => !before.includes(favorite.favoriteId));
      const added = ids
        .map((id) => favoriteList.find((favorite) => favorite.favoriteId === id))
        .filter((favorite): favorite is Favorite => !!favorite);
      save([...head, ...added, ...tail]);
      showMessage("info", `${paths.length} 件をお気に入りに足しました`);
    } catch (error) {
      showMessage("error", errorMessage(error, "お気に入りに足せませんでした"));
    }
  };

  const remove = async (favorite: Favorite) => {
    try {
      await deleteFavorite(favorite.favoriteId);
      showMessage("info", `「${nameOf(favorite)}」をお気に入りから外しました`);
    } catch (error) {
      showMessage("error", errorMessage(error, "お気に入りから外せませんでした"));
    }
  };

  const hide = () => setPreference("favoritesBar", false);

  const openIn = (favorite: Favorite, where: "tab-active" | "window") => {
    const target = targetOf(favorite);
    if (target) {
      void openElsewhere(where, target[0], target[1].state);
    }
  };

  const menuItems: ContextMenuItem[] = menu?.favorite
    ? [
        { label: "開く", icon: Star, onSelect: () => menu.favorite && open(menu.favorite) },
        { label: "新しいタブで開く", icon: SquarePlus, onSelect: () => menu.favorite && openIn(menu.favorite, "tab-active") },
        { label: "新しいウィンドウで開く", icon: PanelsTopLeft, onSelect: () => menu.favorite && openIn(menu.favorite, "window") },
        "separator",
        { label: "お気に入りから外す", icon: StarOff, danger: true, onSelect: () => menu.favorite && void remove(menu.favorite) },
        "separator",
        { label: "お気に入りバーを隠す", icon: EyeOff, shortcut: shortcutLabel(SHORTCUT.FAVORITES_BAR), onSelect: hide },
      ]
    : [{ label: "お気に入りバーを隠す", icon: EyeOff, shortcut: shortcutLabel(SHORTCUT.FAVORITES_BAR), onSelect: hide }];

  const hidden = favorites && fit !== null ? favorites.slice(fit) : [];
  const overflowItems: ContextMenuItem[] = hidden.map((favorite) => ({
    label: nameOf(favorite),
    icon: favoriteIcon(favorite),
    onSelect: () => open(favorite),
  }));

  // 落とす位置: マウスより右に真ん中がある最初の項目の前（無ければ末尾）。見えている項目だけで数える
  const indexAt = (event: React.DragEvent) => {
    const items = Array.from(listRef.current?.children ?? []).slice(0, fit ?? undefined) as HTMLElement[];
    const at = items.findIndex((item) => {
      const rect = item.getBoundingClientRect();
      return event.clientX < rect.left + rect.width / 2;
    });
    return at === -1 ? items.length : at;
  };
  const accepts = (event: React.DragEvent) =>
    event.dataTransfer.types.includes(FAVORITE_DRAG_TYPE) || isNodeDrag(event);

  const drop = (event: React.DragEvent, index: number) => {
    event.preventDefault();
    event.stopPropagation();
    setDropIndex(null);
    if (!favorites) {
      return;
    }
    if (event.dataTransfer.types.includes(FAVORITE_DRAG_TYPE)) {
      const from = dragFrom.current;
      dragFrom.current = null;
      if (from !== null && from !== index && from + 1 !== index) {
        save(moved(favorites, from, index));
      }
      return;
    }
    const paths = draggedPaths(event.dataTransfer);
    if (paths.length > 0) {
      void addNodes(paths, index);
    }
  };

  return (
    <div
      role="toolbar"
      aria-label="お気に入りバー"
      className="flex h-8 shrink-0 items-center gap-1 border-b border-border bg-background px-2"
      onContextMenu={(event) => {
        event.preventDefault();
        setMenu({ x: event.clientX, y: event.clientY, favorite: null });
      }}
      onDragOver={(event) => {
        if (accepts(event) && favorites) {
          event.preventDefault();
          event.dataTransfer.dropEffect = event.dataTransfer.types.includes(FAVORITE_DRAG_TYPE) ? "move" : "copy";
          setDropIndex(indexAt(event));
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as globalThis.Node | null)) {
          setDropIndex(null);
        }
      }}
      onDrop={(event) => drop(event, indexAt(event))}
    >
      <div ref={listRef} className="flex h-7 min-w-0 flex-1 flex-wrap items-center gap-0.5 overflow-hidden">
        {favorites && favorites.length === 0 && (
          <span className="px-2 text-xs leading-7 text-muted-foreground">
            お気に入りはここに並びます。Note・Wiki・ファイルの ☆ か、Folder の行をここへドラッグして足せます
          </span>
        )}
        {favorites?.map((favorite, index) => {
          const Icon = favoriteIcon(favorite);
          const name = nameOf(favorite);
          return (
            <button
              key={favorite.favoriteId}
              type="button"
              draggable
              title={favorite.nodeId ? `folder/${favorite.name}` : name}
              {...linkHandlers((event) => open(favorite, event))}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setMenu({ x: event.clientX, y: event.clientY, favorite });
              }}
              onDragStart={(event) => {
                dragFrom.current = index;
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData(FAVORITE_DRAG_TYPE, favorite.favoriteId);
              }}
              onDragEnd={() => {
                dragFrom.current = null;
                setDropIndex(null);
              }}
              className={twMerge(
                "relative flex h-7 max-w-48 shrink-0 items-center gap-1.5 rounded px-2 text-xs text-foreground hover:bg-accent",
                dropIndex === index && "before:absolute before:inset-y-1 before:-left-px before:w-0.5 before:bg-brand",
                dropIndex === index + 1 &&
                  index === favorites.length - 1 &&
                  "after:absolute after:inset-y-1 after:-right-px after:w-0.5 after:bg-brand",
              )}
            >
              <Icon size={13} className="shrink-0 text-muted-foreground" />
              <span className="truncate">{name}</span>
            </button>
          );
        })}
      </div>
      {hidden.length > 0 && (
        <button
          type="button"
          aria-label={`ほかのお気に入り（${hidden.length} 件）`}
          title={`ほかのお気に入り（${hidden.length} 件）`}
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            setOverflowMenu({ x: rect.right, y: rect.bottom });
          }}
          className="flex size-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <ChevronsRight size={14} />
        </button>
      )}
      <ContextMenu position={menu} items={menuItems} onClose={() => setMenu(null)} />
      <ContextMenu position={overflowMenu} items={overflowItems} onClose={() => setOverflowMenu(null)} />
    </div>
  );
}

import { BookOpen, FileText, Folder, SearchX, Star } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { getFavorites } from "@/api/home";
import { useApp } from "@/app/AppContext";
import { linkHandlers } from "@/app/tabs";
import { useGuardedNavigate } from "@/app/useGuardedNavigate";
import EmptyState from "@/components/common/EmptyState";
import type { SearchArea } from "@/lib/searchArea";
import { splitPath, targetOf } from "@/pages/home/openTarget";
import { readRecent, recentKey } from "@/quickOpen/recent";
import type { SearchItem } from "@/types/searchItem";

type Props = {
  // 探した場所（FN0201-BR09）。「すべて」のとき、場所ごとの件数を押すとその場所に絞る
  area: SearchArea;
  onAreaChange: (area: SearchArea) => void;
  keyword: string;
  // 更新日の期間の名前（指定なしは空文字。FN0201-BR11）
  period: string;
  items: SearchItem[];
  // 多すぎて先頭の分だけを出している（サーバーが決める）
  truncated: boolean;
};

const GROUPS = [
  { viewType: "note", label: "Note" },
  { viewType: "wiki", label: "Wiki" },
  { viewType: "node", label: "ファイル・フォルダ" },
];

function iconOf(item: SearchItem) {
  if (item.viewType === "wiki") {
    return BookOpen;
  }
  if (item.viewType === "node" && item.nodeType === "folder") {
    return Folder;
  }
  return FileText;
}

// ノードの一番上のフォルダ（"a/b/c.txt" -> "a"、"c.txt" -> ""）
function topFolder(path: string) {
  const index = path.indexOf("/");
  return index === -1 ? "" : path.slice(0, index);
}

// お気に入り・最近開いたものを先に出す（FN0201-BR12）。0 お気に入り、1 最近開いた、2 そのほか
type Boost = { favorites: Set<string>; recent: Set<string> };

function itemKey(item: SearchItem) {
  if (item.viewType === "note") {
    return `note:${item.noteId}`;
  }
  if (item.viewType === "wiki") {
    return `wiki:${item.wikiId}`;
  }
  return `node:${item.name}`;
}

function rankOf(item: SearchItem, boost: Boost) {
  const key = itemKey(item);
  const favorite =
    (item.viewType === "note" && boost.favorites.has(`note:${item.noteId}`)) ||
    (item.viewType === "wiki" && boost.favorites.has(`wiki:${item.wikiId}`)) ||
    (item.viewType === "node" && boost.favorites.has(`nodeId:${item.nodeId}`));
  return favorite ? 0 : boost.recent.has(key) ? 1 : 2;
}

function useBoost(): Boost {
  const { user } = useApp();
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  useEffect(() => {
    getFavorites()
      .then((response) =>
        setFavorites(
          new Set(
            response.favoriteList.flatMap((favorite) => [
              ...(favorite.noteId ? [`note:${favorite.noteId}`] : []),
              ...(favorite.wikiId ? [`wiki:${favorite.wikiId}`] : []),
              ...(favorite.nodeId ? [`nodeId:${favorite.nodeId}`] : []),
            ]),
          ),
        ),
      )
      .catch((error: unknown) => console.error(error));
  }, []);
  const recent = useMemo(
    () => new Set(user ? readRecent(user.userId).map((entry) => recentKey(entry)) : []),
    [user],
  );
  return { favorites, recent };
}

// 場所ごとの件数の並び（結果の viewType と、探す場所）
const AREA_COUNTS: { viewType: string; area: SearchArea; label: string }[] = [
  { viewType: "node", area: "folder", label: "Folder" },
  { viewType: "wiki", area: "wiki", label: "Wiki" },
  { viewType: "note", area: "note", label: "Note" },
];

function SearchResult({ area, onAreaChange, keyword, period, items, truncated }: Props) {
  const boost = useBoost();
  // Ctrl・中ボタン・Shift のクリックは新しいタブ・ウィンドウで開く（FN0301-BR42）
  const navigate = useGuardedNavigate();
  // ファイル・フォルダを場所（一番上のフォルダ）で絞り込む（FN0201-BR08）。null はすべて
  const [place, setPlace] = useState<string | null>(null);
  const places = useMemo(
    () =>
      [...new Set(items.filter((item) => item.viewType === "node").map((item) => topFolder(item.name)))].sort(
        (a, b) => a.localeCompare(b, "ja"),
      ),
    [items],
  );
  const shown = items.filter(
    (item) => item.viewType !== "node" || place === null || topFolder(item.name) === place,
  );

  // 「〇〇」（期間: 1 週間以内）のように、何で探したかを出す
  const condition = [keyword && `「${keyword}」`, period && `更新日: ${period}`].filter(Boolean).join("・");

  if (items.length === 0) {
    return (
      <EmptyState
        icon={SearchX}
        title={`${condition}に一致するものはありません`}
        description="Note・Wiki はタイトルと本文、ファイル・フォルダは名前と中身（Excel・Word・PowerPoint・PDF・テキストなど）から探します。中身は数分前までに置いた・更新したファイルが対象です"
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
        <p>
          {condition}の検索結果 {items.length} 件{truncated && " 以上"}
        </p>
        {area === "all" && (
          <div role="group" aria-label="場所ごとの件数" className="flex flex-wrap items-center gap-1.5 text-xs">
            {AREA_COUNTS.map((item) => {
              const count = items.filter((found) => found.viewType === item.viewType).length;
              return count === 0 ? null : (
                <button
                  key={item.area}
                  type="button"
                  title={`${item.label} だけで探し直す`}
                  onClick={() => onAreaChange(item.area)}
                  className="rounded-full border border-border px-2.5 py-0.5 hover:bg-accent"
                >
                  {item.label} {count} 件
                </button>
              );
            })}
          </div>
        )}
      </div>
      {truncated && (
        <p role="status" className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground">
          見つかったものが多いため、先頭の分だけを出しています。語を足すか、種類・期間で絞り込んでください
        </p>
      )}

      {places.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label="場所で絞り込み">
          <span className="text-muted-foreground">ファイルの場所:</span>
          {[null, ...places].map((value) => (
            <button
              key={value ?? "*"}
              type="button"
              aria-pressed={place === value}
              onClick={() => setPlace(value)}
              className={`rounded-full border px-2.5 py-0.5 ${
                place === value ? "border-brand bg-brand/10 text-brand" : "border-border hover:bg-accent"
              }`}
            >
              {value === null ? "すべて" : value === "" ? "folder 直下" : value}
            </button>
          ))}
        </div>
      )}

      {GROUPS.map((group) => {
        // 同じ種類の中で、お気に入り・最近開いたものを先に（そのほかはサーバーの並びのまま）
        const groupItems = shown
          .filter((item) => item.viewType === group.viewType)
          .map((item, index) => ({ item, index, rank: rankOf(item, boost) }))
          .sort((a, b) => a.rank - b.rank || a.index - b.index)
          .map(({ item }) => item);
        if (groupItems.length === 0) {
          return null;
        }
        return (
          <section key={group.viewType}>
            <h2 className="mb-2 flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground">
              {group.label}
              <span className="rounded-full bg-muted px-1.5 py-0.5 text-[0.6875rem]">
                {groupItems.length}
              </span>
            </h2>
            <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
              {groupItems.map((item) => {
                const Icon = iconOf(item);
                const [name, parent] =
                  item.viewType === "node" ? splitPath(item.name) : [item.name, ""];
                const target = targetOf(item);
                return (
                  <li key={`${item.viewType}-${item.nodeId}-${item.noteId}-${item.wikiId}-${item.name}`}>
                    <button
                      type="button"
                      {...linkHandlers((event) => target && void navigate(target[0], target[1], event))}
                      className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                    >
                      <Icon size={18} className="shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate font-medium">{name}</span>
                          {rankOf(item, boost) === 0 && (
                            <Star size={12} className="shrink-0 fill-warning text-warning" aria-label="お気に入り" />
                          )}
                          {rankOf(item, boost) === 1 && (
                            <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[0.6875rem] text-muted-foreground">
                              最近開いた
                            </span>
                          )}
                          {item.matchType === "content" && (
                            <span className="shrink-0 rounded bg-brand/10 px-1.5 py-0.5 text-[0.6875rem] text-brand">
                              中身に一致
                            </span>
                          )}
                        </span>
                        {parent && (
                          <span className="block truncate text-xs text-muted-foreground">
                            folder/{parent}
                          </span>
                        )}
                      </span>
                      {item.updatedAt && (
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums" title="更新日時">
                          {item.updatedAt}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

export default SearchResult;

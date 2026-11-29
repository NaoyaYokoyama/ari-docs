import { BookOpen, Eye, Folder, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { twMerge } from "tailwind-merge";

import { getWatchChanges, setWatchSeen, type WatchChanges } from "@/api/audit";
import { useApp } from "@/app/AppContext";
import { linkHandlers } from "@/app/tabs";
import { useGuardedNavigate } from "@/app/useGuardedNavigate";
import { changeText, toggleWatch, useWatches } from "@/app/watches";
import { auditOpenTarget } from "@/lib/auditActions";
import { errorMessage, formatRelative } from "@/lib/format";

// 1 回に出す変更の数
const LIMIT = 8;

// 見張っているものの変更（FN0603。共有サーバーだけ）。ほかの人が見張っている Wiki・フォルダを変えたら、ホームに並べる。
// まだ見ていないものに印を付け、「見た」で消す。見張っているものの一覧から外せる
export default function HomeWatches() {
  const { user, showMessage } = useApp();
  const shared = user?.mode === "shared";
  const watches = useWatches(shared);
  const navigate = useGuardedNavigate();
  const [changes, setChanges] = useState<WatchChanges | null>(null);
  const [listOpen, setListOpen] = useState(false);

  const load = useCallback(() => {
    getWatchChanges()
      .then(setChanges)
      .catch((error: unknown) => console.error(error));
  }, []);

  useEffect(() => {
    if (!shared || watches.length === 0) {
      return;
    }
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [shared, watches.length, load]);

  if (!shared || watches.length === 0) {
    return null;
  }
  const items = changes?.items ?? [];
  const seenId = changes?.seenId ?? 0;

  const markSeen = () => {
    const newest = items[0]?.logId;
    if (!newest) {
      return;
    }
    setWatchSeen(newest)
      .then(load)
      .catch((error) => showMessage("error", errorMessage(error, "既読にできませんでした")));
  };

  return (
    <section className="mx-auto mt-10 max-w-2xl">
      <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground">
        <Eye size={14} />
        見張っているものの変更
        {(changes?.unread ?? 0) > 0 && (
          <span className="rounded-full bg-brand px-1.5 py-0.5 text-[0.625rem] font-medium text-brand-foreground">
            新しい {changes?.unread}
          </span>
        )}
        <span className="flex-1" />
        {(changes?.unread ?? 0) > 0 && (
          <button type="button" onClick={markSeen} className="font-normal hover:text-foreground">
            すべて見た
          </button>
        )}
        <button
          type="button"
          aria-expanded={listOpen}
          onClick={() => setListOpen((open) => !open)}
          className="ml-2 font-normal hover:text-foreground"
        >
          見張っているもの（{watches.length}）
        </button>
      </h2>

      {listOpen && (
        <ul className="mb-3 flex flex-wrap gap-1.5">
          {watches.map((watch) => {
            const Icon = watch.kind === "wiki" ? BookOpen : Folder;
            const name = watch.name || (watch.kind === "wiki" ? "（消えた Wiki）" : watch.target || "folder");
            return (
              <li
                key={`${watch.kind}-${watch.target}`}
                className="flex items-center gap-1 rounded-full border border-border py-0.5 pr-1 pl-2 text-xs"
                title={watch.kind === "folder" ? `folder/${watch.target}` : undefined}
              >
                <Icon size={12} className="text-muted-foreground" />
                <span className="max-w-48 truncate">{name}</span>
                <button
                  type="button"
                  aria-label={`「${name}」の見張りをやめる`}
                  title="見張りをやめる"
                  onClick={() =>
                    void toggleWatch(watch.kind, watch.target, false).catch((error: unknown) =>
                      showMessage("error", errorMessage(error, "見張りをやめられませんでした")),
                    )
                  }
                  className="flex size-4 items-center justify-center rounded-full hover:bg-accent"
                >
                  <X size={10} />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
          {changes ? "ほかの人の変更はまだありません" : "読み込んでいます…"}
        </p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
          {items.slice(0, LIMIT).map((item) => {
            const open = auditOpenTarget(item);
            const fresh = item.logId > seenId;
            const body = (
              <>
                <span
                  className={twMerge("size-1.5 shrink-0 rounded-full", fresh ? "bg-brand" : "bg-transparent")}
                  aria-label={fresh ? "新しい" : undefined}
                />
                <span className={twMerge("min-w-0 flex-1 truncate text-sm", fresh && "font-medium")}>
                  {changeText(item)}
                </span>
                {item.detail && (
                  <span className="hidden max-w-48 truncate text-xs text-muted-foreground sm:inline">{item.detail}</span>
                )}
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatRelative(item.at)}</span>
              </>
            );
            return (
              <li key={item.logId}>
                {open ? (
                  <button
                    type="button"
                    {...linkHandlers((event) => void navigate(open[0], open[1], event))}
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                  >
                    {body}
                  </button>
                ) : (
                  <div className="flex items-center gap-2.5 px-3 py-2">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

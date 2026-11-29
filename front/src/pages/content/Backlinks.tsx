import { BookOpen, FileText, Link2 } from "lucide-react";
import { useEffect, useState } from "react";

import { type Backlink, getBacklinks } from "@/api/backlink";
import { linkHandlers } from "@/app/tabs";
import { useGuardedNavigate } from "@/app/useGuardedNavigate";

// このページへのリンク（FN0404-BR10）。本文に ari:// のリンクでこのページを書いた Note・Wiki を、本文の下に並べる。
// 無ければ何も出さない。押すとそのページへ（Ctrl・中ボタンで新しいタブ）
export default function Backlinks({ kind, id }: { kind: "note" | "wiki"; id: string }) {
  const [items, setItems] = useState<Backlink[]>([]);
  const navigate = useGuardedNavigate();

  useEffect(() => {
    let alive = true;
    const load = () =>
      getBacklinks(kind, id)
        .then((found) => alive && setItems(found))
        .catch((error: unknown) => console.error(error));
    load();
    // ほかの画面・ウィンドウで書き換えたあとに戻ってきたら読み直す
    window.addEventListener("focus", load);
    return () => {
      alive = false;
      window.removeEventListener("focus", load);
    };
  }, [kind, id]);

  if (items.length === 0) {
    return null;
  }
  return (
    <div className="flex max-h-24 shrink-0 flex-wrap items-center gap-1.5 overflow-y-auto border-t border-border px-4 py-2 text-xs">
      <span className="flex items-center gap-1 text-muted-foreground">
        <Link2 size={13} />
        このページへのリンク（{items.length}）
      </span>
      {items.map((item) => {
        const Icon = item.kind === "wiki" ? BookOpen : FileText;
        return (
          <button
            key={`${item.kind}-${item.id}`}
            type="button"
            title={`${item.kind === "wiki" ? "Wiki" : "Note"}「${item.title}」を開く（Ctrl+クリックで新しいタブ）`}
            {...linkHandlers((event) =>
              void navigate(
                `/${item.kind}`,
                { state: item.kind === "wiki" ? { wikiId: item.id } : { noteId: item.id } },
                event,
              ),
            )}
            className="flex max-w-56 items-center gap-1 rounded-full border border-border px-2 py-0.5 hover:bg-accent"
          >
            <Icon size={12} className="shrink-0 text-muted-foreground" />
            <span className="truncate">{item.title}</span>
          </button>
        );
      })}
    </div>
  );
}

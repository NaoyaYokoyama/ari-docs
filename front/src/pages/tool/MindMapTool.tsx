import { Network, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { twMerge } from "tailwind-merge";

import { useApp } from "@/app/AppContext";
import { linkHandlers } from "@/app/tabs";
import { useGuardedNavigate } from "@/app/useGuardedNavigate";
import Button from "@/components/common/Button";
import Input from "@/components/common/Input";
import { errorMessage, formatDateTime } from "@/lib/format";
import { type ContentItem, type ContentKind, NOTE, WIKI } from "@/pages/content/contentKinds";

// 一覧に出す数（多ければ名前で絞ってもらう）
const LIST_LIMIT = 50;

type Entry = ContentItem & { kind: ContentKind };

// マインドマップ（FN1002）の入口。マップは Note・Wiki の本文（箇条書き）に残すので、ここでは作る・選ぶだけで、
// 組み立てるのは Note・Wiki の画面の「マップ」の表示
export default function MindMapTool() {
  const { showMessage } = useApp();
  const navigate = useGuardedNavigate();
  const [kind, setKind] = useState<ContentKind>(NOTE);
  const [title, setTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    let cancelled = false;
    Promise.all([NOTE.list(), WIKI.list()])
      .then(([notes, wikis]) => {
        if (!cancelled) {
          setEntries([
            ...notes.map((item) => ({ ...item, kind: NOTE })),
            ...wikis.map((item) => ({ ...item, kind: WIKI })),
          ]);
        }
      })
      .catch((error: unknown) => {
        console.error(error);
        if (!cancelled) {
          setEntries([]);
          showMessage("error", "Note・Wiki の一覧を読めませんでした");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [showMessage]);

  const shown = useMemo(() => {
    const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (entries ?? [])
      .filter((entry) => words.every((word) => entry.title.toLowerCase().includes(word)))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, LIST_LIMIT);
  }, [entries, filter]);

  const open = (target: ContentKind, id: string, event?: React.MouseEvent) =>
    void navigate(`/${target.kind}`, { state: { [target.stateKey]: id, map: true } }, event);

  const create = async () => {
    const name = title.trim();
    if (!name || creating) {
      return;
    }
    setCreating(true);
    try {
      const created = await kind.create(name);
      open(kind, created.id);
    } catch (error) {
      showMessage("error", errorMessage(error, `${kind.label}を作れませんでした`));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="flex flex-col gap-8">
      <section>
        <h2 className="text-sm font-semibold">新しいマップ</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          テーマ（中心に置く言葉）がタイトルになります。自分だけのものは Note、みんなで広げるものは Wiki に作ります
        </p>
        <form
          className="mt-3 flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <div role="radiogroup" aria-label="作る場所" className="flex rounded-lg bg-muted p-0.5">
            {[NOTE, WIKI].map((item) => (
              <button
                key={item.kind}
                type="button"
                role="radio"
                aria-checked={kind === item}
                onClick={() => setKind(item)}
                className={twMerge(
                  "rounded-md px-3 py-1 text-xs font-medium",
                  kind === item ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
          <Input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={kind.createMaxLength}
            placeholder="テーマ（例: 新しい企画）"
            aria-label="テーマ"
            className="min-w-48 flex-1"
          />
          <Button type="submit" disabled={!title.trim() || creating}>
            <Plus size={16} />
            作って開く
          </Button>
        </form>
      </section>

      <section>
        <h2 className="text-sm font-semibold">Note・Wiki をマップで開く</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          本文の箇条書きをマップで見ます。箇条書きだけの本文なら、マップの上で組み立てられます。Note・Wiki の画面の「マップ」でも切り替えられます
        </p>
        <Input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="タイトルで絞り込む"
          aria-label="タイトルで絞り込む"
          className="mt-3 w-full"
        />
        <ul className="mt-2 divide-y divide-border rounded-lg border border-border">
          {entries === null ? (
            <li className="px-3 py-3 text-sm text-muted-foreground">読み込んでいます…</li>
          ) : shown.length === 0 ? (
            <li className="px-3 py-3 text-sm text-muted-foreground">
              {entries.length === 0 ? "Note・Wiki がまだありません" : "当てはまるものがありません"}
            </li>
          ) : (
            shown.map((entry) => (
              <li key={`${entry.kind.kind}:${entry.id}`}>
                <button
                  type="button"
                  data-vim-item
                  {...linkHandlers((event) => open(entry.kind, entry.id, event))}
                  className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-accent"
                >
                  <Network size={15} className="shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                  <span className="shrink-0 rounded bg-muted px-1.5 text-[11px] text-muted-foreground">
                    {entry.kind.label}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">{formatDateTime(entry.updatedAt)}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      </section>
    </div>
  );
}

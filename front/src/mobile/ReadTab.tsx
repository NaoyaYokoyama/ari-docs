import { ChevronLeft } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { twMerge } from "tailwind-merge";

import { getNote, getNotes } from "@/api/note";
import { getWiki, getWikis } from "@/api/wiki";
import Input from "@/components/common/Input";
import Spinner from "@/components/common/Spinner";
import { errorMessage, formatDateTime, normalizeText } from "@/lib/format";
import { LazyMarkdown } from "@/mobile/LazyMarkdown";
import { useMobileToast } from "@/mobile/mobileToast";

type Kind = "wiki" | "note";
type Item = { id: string; title: string; updatedAt: string };

const KINDS: { value: Kind; label: string }[] = [
  { value: "wiki", label: "Wiki" },
  { value: "note", label: "Note" },
];

// スマホ用の画面の「読む」（FN1201-BR06）。Wiki・Note の一覧（新しく変えた順）から開いて読む。書き換えは PC でする
export default function ReadTab() {
  const showMessage = useMobileToast();
  const [params, setParams] = useSearchParams();
  const kind: Kind = params.get("kind") === "note" ? "note" : "wiki";
  const [items, setItems] = useState<Item[] | null>(null);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    setItems(null);
    const load =
      kind === "wiki"
        ? getWikis().then(({ wikis }) => wikis.map((wiki) => ({ id: wiki.wikiId, title: wiki.title, updatedAt: wiki.updatedAt })))
        : getNotes().then(({ notes }) => notes.map((note) => ({ id: note.noteId, title: note.title, updatedAt: note.updatedAt })));
    load
      .then((loaded) => setItems(loaded.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))))
      .catch((e) => showMessage("error", errorMessage(e, "一覧を読めませんでした")));
  }, [kind]);

  const word = normalizeText(filter.trim());
  const shown = items?.filter((item) => !word || normalizeText(item.title).includes(word));

  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-2 border-b border-border p-3">
        <div role="group" aria-label="種類" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
          {KINDS.map((item) => (
            <button
              key={item.value}
              type="button"
              aria-pressed={kind === item.value}
              onClick={() => setParams({ kind: item.value }, { replace: true })}
              className={twMerge("h-8 rounded-md text-sm", kind === item.value && "bg-background font-semibold shadow-sm")}
            >
              {item.label}
            </button>
          ))}
        </div>
        <Input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="タイトルでしぼる"
          aria-label="タイトルでしぼる"
          className="h-10 text-base"
        />
      </div>
      {!shown ? (
        <Spinner />
      ) : shown.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">ありません</p>
      ) : (
        <ul aria-label={`${kind === "wiki" ? "Wiki" : "Note"}の一覧`}>
          {shown.map((item) => (
            <li key={item.id} className="border-b border-border">
              <Link to={`/read/${kind}/${item.id}`} className="flex flex-col px-4 py-3 active:bg-accent">
                <span className="truncate text-[15px]">{item.title || "（無題）"}</span>
                <span className="text-xs text-muted-foreground">{formatDateTime(item.updatedAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// 1 つの Wiki・Note を読む
export function Reader() {
  const { kind, id = "" } = useParams();
  const navigate = useNavigate();
  const showMessage = useMobileToast();
  const [page, setPage] = useState<{ title: string; content: string; updatedAt: string; updatedBy?: string } | null>(null);

  useEffect(() => {
    setPage(null);
    const load = kind === "note" ? getNote(id) : getWiki(id);
    load
      .then(setPage)
      .catch((e) => showMessage("error", errorMessage(e, "開けませんでした")));
  }, [kind, id]);

  return (
    <article className="flex flex-col">
      <div className="sticky top-0 z-10 flex items-center gap-1 border-b border-border bg-background px-1 py-1">
        <button
          type="button"
          onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(`/read?kind=${kind}`))}
          aria-label="戻る"
          className="flex size-10 shrink-0 items-center justify-center rounded-md active:bg-accent"
        >
          <ChevronLeft size={20} />
        </button>
        <h2 className="min-w-0 flex-1 truncate font-semibold">{page?.title || (page ? "（無題）" : "")}</h2>
      </div>
      {!page ? (
        <Spinner />
      ) : (
        <div className="px-4 py-3">
          <p className="mb-3 text-xs text-muted-foreground">
            更新: {formatDateTime(page.updatedAt)}
            {page.updatedBy && `（${page.updatedBy}）`}
          </p>
          <LazyMarkdown source={page.content} />
        </div>
      )}
    </article>
  );
}

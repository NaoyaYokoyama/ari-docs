import { BookOpen, FileText, Folder, NotebookPen, Search } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { Link } from "react-router-dom";
import { twMerge } from "tailwind-merge";

import { getBaseUrl } from "@/api/client";
import { search } from "@/api/home";
import Button from "@/components/common/Button";
import Input from "@/components/common/Input";
import Spinner from "@/components/common/Spinner";
import { errorMessage } from "@/lib/format";
import { SEARCH_AREAS, type SearchArea, searchTypesFor } from "@/lib/searchArea";
import { useMobileToast } from "@/mobile/mobileToast";
import type { SearchItem } from "@/types/searchItem";

// スマホ用の画面の検索（FN1201-BR08）。PC と同じ検索（Wiki・Note・ファイルの名前と中身）。
// Wiki・Note はこの画面で読み、ファイルはダウンロードしてスマホで開く（サーバーの設定で止められる。BR10）。フォルダは場所を出すだけ
export default function SearchTab({ canDownload }: { canDownload: boolean }) {
  const showMessage = useMobileToast();
  const [keyword, setKeyword] = useState("");
  const [result, setResult] = useState<{ items: SearchItem[]; truncated: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  // 探す場所（PC のホームと同じ 4 つ。FN0201-BR09。スマホでは覚えない）
  const [area, setArea] = useState<SearchArea>("all");

  const run = async (target: SearchArea) => {
    if (!keyword.trim()) {
      return;
    }
    setBusy(true);
    try {
      const response = await search(keyword.trim(), searchTypesFor(target, []));
      setResult({ items: response.searchItems, truncated: response.truncated });
    } catch (e) {
      showMessage("error", errorMessage(e, "探せませんでした"));
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(area);
  };

  return (
    <div className="flex flex-col">
      <form onSubmit={submit} className="flex flex-wrap gap-2 border-b border-border p-3">
        <Input
          type="search"
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
          placeholder="ことばで探す"
          aria-label="探すことば"
          enterKeyHint="search"
          className="h-11 min-w-0 flex-1 text-base"
        />
        <Button type="submit" size="lg" className="px-3" aria-label="探す" disabled={busy || !keyword.trim()}>
          <Search size={18} />
        </Button>
        <div role="group" aria-label="探す場所" className="grid w-full grid-cols-4 gap-1 rounded-lg bg-muted p-1">
          {SEARCH_AREAS.map((item) => (
            <button
              key={item.value}
              type="button"
              aria-pressed={area === item.value}
              onClick={() => {
                setArea(item.value);
                // 探した結果を出しているときは、その場所で探し直す
                if (result) {
                  void run(item.value);
                }
              }}
              className={twMerge("h-8 rounded-md text-sm", area === item.value && "bg-background font-semibold shadow-sm")}
            >
              {item.label}
            </button>
          ))}
        </div>
      </form>
      {busy ? (
        <Spinner label="探しています..." />
      ) : result === null ? null : result.items.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">見つかりませんでした</p>
      ) : (
        <>
          <p className="px-4 pt-2 text-xs text-muted-foreground">
            {result.items.length} 件{result.truncated && "（多いので一部だけ）"}
          </p>
          <ul aria-label="検索の結果">
            {result.items.map((item) => (
              <li key={`${item.viewType}:${item.noteId || item.wikiId || item.nodeId || item.name}`} className="border-b border-border">
                <ResultRow item={item} canDownload={canDownload} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function ResultRow({ item, canDownload }: { item: SearchItem; canDownload: boolean }) {
  const body = (icon: ReactNode, title: string, sub: string) => (
    <>
      <span className="mt-0.5 shrink-0 text-muted-foreground">{icon}</span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-[15px]">{title || "（無題）"}</span>
        <span className="truncate text-xs text-muted-foreground">{sub}</span>
      </span>
    </>
  );
  const row = "flex gap-3 px-4 py-3 active:bg-accent";
  if (item.viewType === "wiki" || item.viewType === "note") {
    const wiki = item.viewType === "wiki";
    return (
      <Link to={`/read/${item.viewType}/${wiki ? item.wikiId : item.noteId}`} className={row}>
        {body(wiki ? <BookOpen size={18} /> : <NotebookPen size={18} />, item.name, `${wiki ? "Wiki" : "Note"}・${item.updatedAt}`)}
      </Link>
    );
  }
  const name = item.name.split("/").pop() ?? item.name;
  const folder = item.name.split("/").slice(0, -1).join("/") || "folder";
  if (item.nodeType === "folder") {
    return <div className={row}>{body(<Folder size={18} />, name, `フォルダ・${folder}`)}</div>;
  }
  if (!canDownload) {
    return <div className={row}>{body(<FileText size={18} />, name, `${folder}・PC で開いてください`)}</div>;
  }
  // ログインの Cookie つきで開く（このサーバーから出した画面なので届く）。ファイルはダウンロードになる
  return (
    <a href={`${getBaseUrl()}/api/nodes/download?path=${encodeURIComponent(item.name)}`} className={row}>
      {body(<FileText size={18} />, name, `${folder}${item.matchType === "content" ? "・中身に一致" : ""}`)}
    </a>
  );
}

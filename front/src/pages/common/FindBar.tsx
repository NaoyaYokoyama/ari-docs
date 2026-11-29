import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";

// ページの中を探す（FN0701-BR18。Ctrl+F）。画面の中身（root）の文字を探し、合ったところに色を付けて順に移る。
// 色は CSS のハイライト（Custom Highlight API）で付け、画面の部品（DOM）は書き換えない。
// 入力欄・隠れているもの・この欄の中は探さない。大文字と小文字は区別しない

const ALL = "ari-find";
const CURRENT = "ari-find-current";

type HighlightRegistry = { set: (name: string, value: unknown) => void; delete: (name: string) => void };
type HighlightCtor = new (...ranges: Range[]) => unknown;

function registry(): HighlightRegistry | null {
  const css = (globalThis as { CSS?: { highlights?: HighlightRegistry } }).CSS;
  return css?.highlights ?? null;
}

function highlightCtor(): HighlightCtor | null {
  return (globalThis as { Highlight?: HighlightCtor }).Highlight ?? null;
}

function clearHighlights() {
  registry()?.delete(ALL);
  registry()?.delete(CURRENT);
}

// 見えている文字だけ（隠した領域・入力欄・この欄の中は除く）
function visibleText(node: Node, skip: Element | null) {
  const parent = node.parentElement;
  if (!parent || (skip && skip.contains(parent))) {
    return false;
  }
  if (parent.closest("input, textarea, script, style, [aria-hidden='true'], [data-find-skip]")) {
    return false;
  }
  return parent.getClientRects().length > 0;
}

export function findRanges(root: Element, query: string, skip: Element | null): Range[] {
  const needle = query.toLowerCase();
  if (!needle) {
    return [];
  }
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (visibleText(node, skip) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? "";
    const lower = text.toLowerCase();
    // 小文字にすると長さが変わる文字があれば、その文字の並びのまま探す（位置がずれないように）
    const haystack = lower.length === text.length ? lower : text;
    const target = lower.length === text.length ? needle : query;
    for (let at = haystack.indexOf(target); at !== -1; at = haystack.indexOf(target, at + target.length)) {
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + target.length);
      ranges.push(range);
    }
  }
  return ranges;
}

type Props = {
  // 探す範囲（画面の中身）
  root: RefObject<HTMLElement | null>;
  // 開く合図（Ctrl+F のたびに増える）。0 は閉じている
  request: number;
  onClose: () => void;
};

export default function FindBar({ root, request, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [ranges, setRanges] = useState<Range[]>([]);
  const [index, setIndex] = useState(0);
  // DOM が変わったら探し直す（読み込みの途中・ほかの画面へ移ったとき）
  const [version, setVersion] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const open = request > 0;

  // 開いたとき（Ctrl+F をもう一度押したときも）: 選んでいる文字があれば入れ、入力欄を選ぶ
  useEffect(() => {
    if (!open) {
      return;
    }
    const selected = window.getSelection()?.toString().trim();
    if (selected && !selected.includes("\n") && selected.length <= 100) {
      setQuery(selected);
    }
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, [open, request]);

  useEffect(() => {
    const target = root.current;
    if (!open || !target) {
      return;
    }
    let timer = 0;
    const observer = new MutationObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setVersion((value) => value + 1), 250);
    });
    observer.observe(target, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [open, root]);

  // 探して、すべてに色を付ける
  useEffect(() => {
    const target = root.current;
    if (!open || !target) {
      clearHighlights();
      setRanges([]);
      return;
    }
    const found = findRanges(target, query, barRef.current);
    setRanges(found);
    setIndex((current) => (current < found.length ? current : 0));
    const Highlight = highlightCtor();
    if (Highlight && registry()) {
      registry()!.set(ALL, new Highlight(...found));
    }
  }, [open, query, version, root]);

  // 今のものに別の色を付けて、見える所へ
  const current = ranges[index];
  useEffect(() => {
    if (!open || !current) {
      registry()?.delete(CURRENT);
      return;
    }
    const Highlight = highlightCtor();
    if (Highlight && registry()) {
      registry()!.set(CURRENT, new Highlight(current));
    } else {
      // ハイライトの無い環境は、選んだ状態で見せる
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(current);
    }
    current.startContainer.parentElement?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [open, current]);

  useEffect(() => () => clearHighlights(), []);

  const step = useCallback(
    (delta: number) => {
      if (ranges.length > 0) {
        setIndex((value) => (value + delta + ranges.length) % ranges.length);
      }
    },
    [ranges.length],
  );

  if (!open) {
    return null;
  }

  return (
    <div
      ref={barRef}
      role="search"
      aria-label="ページの中を探す"
      className="fixed top-14 right-4 z-40 flex items-center gap-1 rounded-lg border border-border bg-background p-1.5 shadow-lg"
    >
      <Search size={14} className="ml-1 text-muted-foreground" />
      <input
        ref={inputRef}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setIndex(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === "F3") {
            event.preventDefault();
            step(event.shiftKey ? -1 : 1);
          } else if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
        }}
        placeholder="ページの中を探す"
        aria-label="ページの中を探す文字"
        className="w-52 bg-transparent px-1 text-sm outline-none"
      />
      <span className="min-w-14 text-right text-xs text-muted-foreground tabular-nums" aria-live="polite">
        {query ? (ranges.length > 0 ? `${index + 1} / ${ranges.length}` : "0 件") : ""}
      </span>
      <button
        type="button"
        aria-label="前へ（Shift+Enter）"
        title="前へ（Shift+Enter）"
        disabled={ranges.length === 0}
        onClick={() => step(-1)}
        className="flex size-7 items-center justify-center rounded hover:bg-accent disabled:opacity-40"
      >
        <ChevronUp size={15} />
      </button>
      <button
        type="button"
        aria-label="次へ（Enter）"
        title="次へ（Enter）"
        disabled={ranges.length === 0}
        onClick={() => step(1)}
        className="flex size-7 items-center justify-center rounded hover:bg-accent disabled:opacity-40"
      >
        <ChevronDown size={15} />
      </button>
      <button
        type="button"
        aria-label="閉じる（Esc）"
        title="閉じる（Esc）"
        onClick={onClose}
        className="flex size-7 items-center justify-center rounded hover:bg-accent"
      >
        <X size={15} />
      </button>
    </div>
  );
}

import { autocompletion, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";

import { quickOpen, type QuickOpenItem } from "@/api/quickOpen";
import { getPreferences } from "@/app/preferences";
import { type AriLink, toAriLink } from "@/lib/ariLink";
import {
  type Change,
  DIAGRAM_GUIDE_EVENT,
  type DiagramKind,
  DIAGRAMS,
  insertBlock,
  type MarkdownCommandId,
  runMarkdownCommand,
  type Selection,
} from "@/pages/content/markdown/commands";

// 見たまま書ける編集（FN0404-BR11）のメニュー。
//   /  見出し・箇条書き・表・注意書き・たたみ・図などを入れる（行の頭か空白の後で打つ）
//   @  Note・Wiki・ファイル・フォルダへのリンク（ari://）と日付を入れる

type Insert = (selection: Selection) => Change | null;

type SlashItem = { label: string; detail: string; keywords: string; section: string; insert: Insert };

function readSelection(view: EditorView): Selection {
  const { from, to } = view.state.selection.main;
  return { text: view.state.doc.toString(), from, to };
}

function applyChange(view: EditorView, change: Change) {
  view.dispatch({
    changes: { from: change.from, to: change.to, insert: change.insert },
    selection: { anchor: change.selectFrom, head: change.selectTo },
    scrollIntoView: true,
    userEvent: "input",
  });
}

// 行の頭の記号（見出し・箇条書きなど）を置き換える
function linePrefix(prefix: string): Insert {
  return ({ text, from }) => {
    const start = text.lastIndexOf("\n", from - 1) + 1;
    const end = text.indexOf("\n", from) === -1 ? text.length : text.indexOf("\n", from);
    const current = text.slice(start, end);
    const body = current.replace(/^\s*(#{1,6}\s+|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+|>\s?)/, "");
    const insert = prefix + body;
    return { from: start, to: end, insert, selectFrom: start + insert.length, selectTo: start + insert.length };
  };
}

const command = (id: MarkdownCommandId): Insert => (selection) => runMarkdownCommand(id, selection);

function block(text: string, select: string): Insert {
  return (selection) => {
    const start = text.indexOf(select);
    return insertBlock(selection, text, [start, start + select.length]);
  };
}

function today(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const text = (value: () => string): Insert => ({ from, to }) => {
  const insert = value();
  return { from, to, insert, selectFrom: from + insert.length, selectTo: from + insert.length };
};

// 注意書きの囲み（GitHub と同じ書き方。プレビューでも色の付いた囲みになる）
const CALLOUTS = [
  { type: "NOTE", label: "補足", keywords: "note hosoku chuui" },
  { type: "TIP", label: "ヒント", keywords: "tip hint" },
  { type: "IMPORTANT", label: "大事なこと", keywords: "important daiji" },
  { type: "WARNING", label: "注意", keywords: "warning chuui" },
  { type: "CAUTION", label: "危険", keywords: "caution kiken" },
];

// 図の名前の読み（/ のあとにローマ字で打っても探せるように）
const DIAGRAM_KEYWORDS: Record<DiagramKind, string> = {
  flowchart: "nagarezu flow",
  sequence: "shi-kensu sequence",
  mindmap: "maindomappu mindmap",
  er: "er",
  gantt: "gantochart gantt",
  state: "joutai state",
};

const SLASH_ITEMS: SlashItem[] = [
  { label: "見出し（大）", detail: "#", keywords: "h1 heading midashi", section: "書式", insert: linePrefix("# ") },
  { label: "見出し（中）", detail: "##", keywords: "h2 heading midashi", section: "書式", insert: linePrefix("## ") },
  { label: "見出し（小）", detail: "###", keywords: "h3 heading midashi", section: "書式", insert: linePrefix("### ") },
  { label: "本文に戻す", detail: "", keywords: "text paragraph honbun", section: "書式", insert: linePrefix("") },
  { label: "箇条書き", detail: "-", keywords: "list bullet kajou", section: "書式", insert: linePrefix("- ") },
  { label: "番号付きの箇条書き", detail: "1.", keywords: "number ordered bangou kajou", section: "書式", insert: linePrefix("1. ") },
  { label: "チェックリスト", detail: "- [ ]", keywords: "todo task check yarukoto", section: "書式", insert: linePrefix("- [ ] ") },
  { label: "引用", detail: ">", keywords: "quote inyou", section: "書式", insert: linePrefix("> ") },
  { label: "表", detail: "3 列", keywords: "table hyou", section: "部品", insert: command("table") },
  ...CALLOUTS.map((callout) => ({
    label: `注意書き（${callout.label}）`,
    detail: "囲み",
    keywords: `callout kakomi ${callout.keywords}`,
    section: "部品",
    insert: block(`> [!${callout.type}]\n> ここに書きます`, "ここに書きます"),
  })),
  {
    label: "たたみ",
    detail: "押すと開く",
    keywords: "details toggle fold tatami",
    section: "部品",
    insert: block("<details>\n<summary>見出し</summary>\n\nここに書きます\n\n</details>", "見出し"),
  },
  { label: "コードブロック", detail: "```", keywords: "code block ko-do", section: "部品", insert: command("codeBlock") },
  { label: "区切り線", detail: "---", keywords: "hr line divider kugiri", section: "部品", insert: command("hr") },
  { label: "今日の日付", detail: today(), keywords: "date today hiduke kyou", section: "部品", insert: text(() => today()) },
  ...(Object.keys(DIAGRAMS) as DiagramKind[]).map((kind) => ({
    label: `図: ${DIAGRAMS[kind].label}`,
    detail: DIAGRAMS[kind].hint,
    keywords: `diagram mermaid zu ${DIAGRAM_KEYWORDS[kind]}`,
    section: "図",
    insert: command(`diagram:${kind}`),
  })),
  {
    label: "図の書き方を見る",
    detail: "手引き",
    keywords: "diagram mermaid zu guide help kakikata tebiki",
    section: "図",
    insert: () => {
      window.dispatchEvent(new Event(DIAGRAM_GUIDE_EVENT));
      return null;
    },
  },
];

const SECTIONS = { 書式: { name: "書式", rank: 0 }, 部品: { name: "部品", rank: 1 }, 図: { name: "図", rank: 2 } };

function slashSource(context: CompletionContext): CompletionResult | null {
  const match = context.matchBefore(/(?:^|\s)\/[^\s/]*$/);
  if (!match) {
    return null;
  }
  const from = match.from + match.text.indexOf("/");
  const query = context.state.sliceDoc(from + 1, context.pos).toLowerCase();
  const options: Completion[] = SLASH_ITEMS.filter(
    (item) => !query || item.label.toLowerCase().includes(query) || item.keywords.split(" ").some((word) => word.startsWith(query)),
  ).map((item) => ({
    label: item.label,
    detail: item.detail,
    section: SECTIONS[item.section as keyof typeof SECTIONS],
    apply: (view, _completion, applyFrom, applyTo) => {
      // 打った「/…」を消してから入れる
      view.dispatch({ changes: { from: applyFrom, to: applyTo }, selection: { anchor: applyFrom }, userEvent: "delete" });
      const change = item.insert(readSelection(view));
      if (change) {
        applyChange(view, change);
      }
    },
  }));
  return options.length > 0 ? { from, options, filter: false } : null;
}

const KIND_LABELS: Record<QuickOpenItem["kind"], string> = { note: "Note", wiki: "Wiki", folder: "フォルダ", file: "ファイル" };

function linkOf(item: QuickOpenItem): AriLink {
  return item.kind === "note" || item.kind === "wiki" ? { kind: item.kind, id: item.id } : { kind: item.kind, path: item.path };
}

// 「12/5」「2026-12-05」のように書いた日付
function typedDate(query: string) {
  const match = /^(?:(\d{4})[-/])?(\d{1,2})[-/](\d{1,2})$/.exec(query);
  if (!match) {
    return null;
  }
  const year = match[1] ? Number(match[1]) : new Date().getFullYear();
  const date = new Date(year, Number(match[2]) - 1, Number(match[3]));
  if (date.getMonth() !== Number(match[2]) - 1) {
    return null;
  }
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const dateOption = (label: string, value: string): Completion => ({
  label,
  detail: value,
  section: { name: "日付", rank: 0 },
  apply: value,
});

async function mentionSource(context: CompletionContext): Promise<CompletionResult | null> {
  const match = context.matchBefore(/(?:^|[\s(（])@[^\s@]*$/);
  if (!match) {
    return null;
  }
  const from = match.from + match.text.indexOf("@");
  const query = context.state.sliceDoc(from + 1, context.pos);
  const lower = query.toLowerCase();
  const dates = [
    { label: "今日", value: today(), keywords: "kyou today" },
    { label: "明日", value: today(1), keywords: "asita ashita tomorrow" },
    { label: "あさって", value: today(2), keywords: "asatte" },
    { label: "1 週間後", value: today(7), keywords: "isshuukan week" },
  ]
    .filter((item) => !query || item.label.includes(query) || item.keywords.split(" ").some((word) => word.startsWith(lower)))
    .map((item) => dateOption(item.label, item.value));
  const typed = typedDate(query);
  if (typed) {
    dates.unshift(dateOption(typed, typed));
  }
  let pages: Completion[] = [];
  if (query) {
    try {
      const { items } = await quickOpen(query, getPreferences().showHidden);
      if (context.aborted) {
        return null;
      }
      pages = items.slice(0, 20).map((item) => ({
        label: item.name,
        detail: `${KIND_LABELS[item.kind]}${item.location ? `・${item.location}` : ""}`,
        type: item.kind,
        section: { name: "リンク", rank: 1 },
        apply: `[${item.name.replace(/[[\]]/g, "")}](${toAriLink(linkOf(item))})`,
      }));
    } catch (error) {
      console.error(error);
    }
  }
  const options = [...dates, ...pages];
  return options.length > 0 ? { from, options, filter: false } : null;
}

export function insertMenu() {
  return autocompletion({
    override: [slashSource, mentionSource],
    icons: false,
    defaultKeymap: true,
    closeOnBlur: true,
    maxRenderedOptions: 60,
  });
}

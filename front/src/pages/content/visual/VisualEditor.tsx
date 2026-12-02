import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { deleteMarkupBackward, insertNewlineContinueMarkupCommand, markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { Compartment, EditorState } from "@codemirror/state";
import { drawSelection, EditorView, keymap, placeholder } from "@codemirror/view";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { useOpenAriLink } from "@/app/useAriLink";
import { parseAriLink } from "@/lib/ariLink";
import ContentMarkdown from "@/pages/content/ContentMarkdown";
import type { MarkdownEditorHandle } from "@/pages/content/markdown/editorHandle";
import { insertMenu } from "@/pages/content/visual/insertMenu";
import { linkOpener, livePreview, RenderRegistry } from "@/pages/content/visual/livePreview";

// Note・Wiki の本文を見たまま書くエディタ（FN0404-BR11）。中身は Markdown のまま保存する。
// 記号を隠して仕上がりの見た目で出し（livePreview.ts）、/ と @ のメニューで部品・リンクを入れる（insertMenu.ts）
type Props = {
  value: string;
  onChange: (value: string) => void;
  colorMode: "light" | "dark";
  // 書式のボタン・Ctrl+B など・画像の貼り付けで本文を書き換えるための窓口（FN0404）
  onHandle?: (handle: MarkdownEditorHandle | null) => void;
};

const SANS = 'var(--font-sans, "Inter Variable"), "Noto Sans JP", "Hiragino Sans", "Yu Gothic UI", "Meiryo", sans-serif';
const MONO = 'ui-monospace, SFMono-Regular, "Cascadia Code", Menlo, Consolas, "Noto Sans Mono CJK JP", monospace';

// 空の引用の行（「> 」だけ）で Enter を押したら引用を終える（CodeMirror の既定は空の行が 2 つ続いたとき）
function exitEmptyQuote(view: EditorView) {
  const range = view.state.selection.main;
  const line = view.state.doc.lineAt(range.head);
  if (!range.empty || range.head !== line.to || !/^\s*>\s*$/.test(line.text)) {
    return false;
  }
  view.dispatch({ changes: { from: line.from, to: line.to }, selection: { anchor: line.from }, userEvent: "delete" });
  return true;
}

// 色は画面の変数を使い、配色（ライト・ダーク）に合わせる。見出しなどの大きさはプレビュー（ContentMarkdown）に近づける
function theme(dark: boolean) {
  return EditorView.theme(
    {
      "&": { height: "100%", fontSize: "1rem", color: "var(--foreground)", backgroundColor: "var(--background)" },
      "&.cm-focused": { outline: "none" },
      ".cm-scroller": { fontFamily: SANS, lineHeight: "1.75" },
      ".cm-content": { padding: "1rem 0 4rem", caretColor: "var(--foreground)", maxWidth: "56rem" },
      ".cm-line": { padding: "0 1.5rem" },
      "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
        backgroundColor: "color-mix(in oklch, var(--brand) 25%, transparent) !important",
      },
      ".cm-placeholder": { color: "var(--muted-foreground)" },
      ".cm-v-h": { fontWeight: "700", lineHeight: "1.4" },
      ".cm-v-h1": { fontSize: "1.75em", paddingTop: "0.6em !important", paddingBottom: "0.2em !important" },
      ".cm-v-h2": { fontSize: "1.45em", paddingTop: "0.5em !important", paddingBottom: "0.15em !important" },
      ".cm-v-h3": { fontSize: "1.2em", paddingTop: "0.4em !important" },
      ".cm-v-h4, .cm-v-h5, .cm-v-h6": { fontSize: "1.05em" },
      ".cm-v-strong": { fontWeight: "700" },
      ".cm-v-em": { fontStyle: "italic" },
      ".cm-v-strike, .cm-v-done": { textDecoration: "line-through", color: "var(--muted-foreground)" },
      ".cm-v-code": {
        fontFamily: MONO,
        fontSize: "0.9em",
        backgroundColor: "var(--muted)",
        borderRadius: "0.25rem",
        padding: "0.1em 0.3em",
      },
      ".cm-v-link": { color: "var(--brand)", textDecoration: "underline", textUnderlineOffset: "2px", cursor: "text" },
      ".cm-v-listmark": { color: "var(--muted-foreground)" },
      ".cm-v-bullet": { display: "inline-block", width: "1em", color: "var(--muted-foreground)", fontWeight: "700" },
      ".cm-v-checkbox": {
        width: "1rem",
        height: "1rem",
        margin: "0 0.45em 0 0",
        verticalAlign: "-0.15em",
        accentColor: "var(--brand)",
        cursor: "pointer",
      },
      // 左の線は行の余白の内側に引く（行の端に border を付けると画面の端に出る）
      ".cm-v-quote": {
        color: "var(--muted-foreground)",
        paddingLeft: "calc(1.5rem + 0.9em) !important",
        backgroundImage: "linear-gradient(var(--border), var(--border))",
        backgroundSize: "3px 100%",
        backgroundPosition: "1.5rem 0",
        backgroundRepeat: "no-repeat",
      },
      ".cm-v-codeblock": { fontFamily: MONO, fontSize: "0.9em", backgroundColor: "var(--muted)" },
      ".cm-v-fence": { color: "var(--muted-foreground)", fontSize: "0.75em" },
      ".cm-v-hr": {
        backgroundImage: "linear-gradient(var(--border), var(--border))",
        backgroundSize: "calc(100% - 3rem) 1px",
        backgroundPosition: "center",
        backgroundRepeat: "no-repeat",
      },
      ".cm-v-rendered": {
        // エディタの「空白をそのまま出す」を当てない（表の中の改行が表の上に空の行として出てしまう）
        whiteSpace: "normal",
        lineHeight: "1.6",
        padding: "0.25rem 1.5rem",
        cursor: "text",
        borderRadius: "0.375rem",
      },
      ".cm-v-rendered:hover": { outline: "1px dashed var(--border)", outlineOffset: "-1px" },
      ".cm-v-rendered .wmde-markdown": { fontSize: "1rem" },
      // / と @ のメニュー
      ".cm-tooltip.cm-tooltip-autocomplete": {
        border: "1px solid var(--border)",
        borderRadius: "0.5rem",
        backgroundColor: "var(--popover, var(--background))",
        color: "var(--foreground)",
        boxShadow: "0 8px 24px rgb(0 0 0 / 0.15)",
        overflow: "hidden",
      },
      ".cm-tooltip-autocomplete > ul": { fontFamily: SANS, maxHeight: "20rem", minWidth: "16rem" },
      ".cm-tooltip-autocomplete > ul > li": { padding: "0.3rem 0.75rem !important", lineHeight: "1.4" },
      ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
        backgroundColor: "var(--accent) !important",
        color: "var(--foreground) !important",
      },
      ".cm-tooltip-autocomplete > ul > completion-section": {
        padding: "0.35rem 0.75rem 0.15rem",
        fontSize: "0.75rem",
        color: "var(--muted-foreground)",
        borderBottom: "none",
      },
      ".cm-completionDetail": { marginLeft: "0.75rem", fontStyle: "normal", fontSize: "0.8em", color: "var(--muted-foreground)" },
    },
    { dark },
  );
}

export default function VisualEditor({ value, onChange, colorMode, onHandle }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeRef = useRef(new Compartment());
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  const openAriLink = useOpenAriLink();
  // ari:// はこのアプリの中で開き、ほかは http・https・メールだけを外のブラウザなどで開く
  const openLink = (href: string) => {
    const link = parseAriLink(href);
    if (link) {
      openAriLink(link);
    } else if (/^(https?|mailto):/i.test(href)) {
      window.open(href, "_blank", "noopener");
    }
  };
  const openRef = useRef(openLink);
  openRef.current = openLink;
  const [registry] = useState(() => new RenderRegistry());
  const blocks = useSyncExternalStore(registry.subscribe, registry.getSnapshot);

  // 作るのは 1 回だけ（Note・Wiki を切り替えたときは key で作り直す。元に戻すの履歴を混ぜないため）
  useEffect(() => {
    const view = new EditorView({
      parent: hostRef.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          history(),
          drawSelection(),
          insertMenu(),
          keymap.of([
            // Enter で箇条書き・引用を続け、空の項目で押すと終える（間に空の行を入れない）
            { key: "Enter", run: exitEmptyQuote },
            { key: "Enter", run: insertNewlineContinueMarkupCommand({ nonTightLists: false }) },
            { key: "Backspace", run: deleteMarkupBackward },
            ...defaultKeymap,
            ...historyKeymap,
            indentWithTab,
          ]),
          // GitHub と同じ書き方（表・チェック・取り消し線）
          markdown({ base: markdownLanguage, addKeymap: false }),
          livePreview(registry),
          linkOpener((href) => openRef.current(href)),
          EditorView.lineWrapping,
          placeholder("ここに書きます。/ で見出し・表・注意書きなど、@ でリンク・日付を入れられます"),
          themeRef.current.of(theme(colorMode === "dark")),
          EditorView.contentAttributes.of({ "aria-label": "本文", spellcheck: "false" }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              changeRef.current(update.state.doc.toString());
            }
          }),
        ],
      }),
    });
    viewRef.current = view;
    onHandle?.({
      read: () => {
        const { from, to } = view.state.selection.main;
        return { text: view.state.doc.toString(), from, to };
      },
      apply: (change) => {
        view.dispatch({
          changes: { from: change.from, to: change.to, insert: change.insert },
          selection: { anchor: change.selectFrom, head: change.selectTo },
          scrollIntoView: true,
          userEvent: "input",
        });
        view.focus();
      },
      acceptsShortcuts: () => true,
    });
    return () => {
      viewRef.current = null;
      onHandle?.(null);
      view.destroy();
    };
  }, []);

  // 外から本文が変わったとき（変更履歴の版を読み込んだときなど）。元に戻すで戻せる
  useEffect(() => {
    const view = viewRef.current;
    if (view && view.state.doc.toString() !== value) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
    }
  }, [value]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: themeRef.current.reconfigure(theme(colorMode === "dark")) });
  }, [colorMode]);

  return (
    <>
      <div ref={hostRef} className="h-full min-h-0 overflow-hidden" />
      {/* 表・図・注意書き・たたみ・画像は、プレビューと同じ部品で描く（画面の文脈を使えるよう portal で） */}
      {blocks.map((block) => createPortal(<ContentMarkdown source={block.source} />, block.element, block.id))}
    </>
  );
}

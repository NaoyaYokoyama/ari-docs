import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { type EditorState, Facet, type Range, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, keymap, WidgetType } from "@codemirror/view";

// 見たまま書ける編集（FN0404-BR11）の見た目。中身は Markdown のまま、カーソルの無い所だけ記号を隠して仕上がりの見た目で出す。
// カーソル（選んでいる範囲）がある行・部品では記号を出し、そのまま Markdown で直せる（Obsidian の Live Preview と同じ考え方）
//
// - 見出し・太字・斜体・取り消し線・コード・引用・リンク: 記号を隠し、文字の見た目を変える
// - 箇条書きの「-」は点に、チェック（- [ ]）は押せるチェックボックスにする
// - 表・図（mermaid）・注意書きの囲み（> [!NOTE]）・たたみ（<details>）・画像だけの行: プレビューと同じ部品で描く（下の RenderedBlock）。
//   押すとカーソルが入り、Markdown に戻る

// 描いた部品の置き場所。中身（React）は VisualEditor がこの要素へ描く（画面の文脈を使えるよう、portal で描く）
export type RenderedBlock = { id: number; element: HTMLElement; source: string };

export class RenderRegistry {
  private blocks = new Map<HTMLElement, { id: number; source: string }>();
  private nextId = 0;
  private listeners = new Set<() => void>();
  private snapshot: RenderedBlock[] = [];

  add(element: HTMLElement, source: string) {
    this.nextId += 1;
    this.blocks.set(element, { id: this.nextId, source });
    this.changed();
  }

  remove(element: HTMLElement) {
    if (this.blocks.delete(element)) {
      this.changed();
    }
  }

  private changed() {
    this.snapshot = [...this.blocks].map(([element, block]) => ({ element, ...block }));
    this.listeners.forEach((listener) => listener());
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.snapshot;
}

export const renderRegistry = Facet.define<RenderRegistry, RenderRegistry | null>({
  combine: (values) => values[0] ?? null,
});

// 押したら、その部品の頭にカーソルを置いて Markdown に戻す。リンク・たたみの見出し・チェックボックスはそのまま使える
function focusBlockOnClick(view: EditorView, dom: HTMLElement) {
  dom.addEventListener("mousedown", (event) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("a, summary, input, button, img")) {
      return;
    }
    event.preventDefault();
    view.dispatch({ selection: { anchor: view.posAtDOM(dom) }, scrollIntoView: true });
    view.focus();
  });
}

// destroy では view を受け取れないので、要素から置き場所を引けるようにする
const registryOf = new WeakMap<HTMLElement, RenderRegistry>();

class RenderedWidget extends WidgetType {
  readonly source: string;

  constructor(source: string) {
    super();
    this.source = source;
  }

  eq(other: RenderedWidget) {
    return other.source === this.source;
  }

  toDOM(view: EditorView) {
    const dom = document.createElement("div");
    dom.className = "cm-v-rendered";
    dom.title = "押すと Markdown で直せます";
    focusBlockOnClick(view, dom);
    const registry = view.state.facet(renderRegistry);
    if (registry) {
      registryOf.set(dom, registry);
      registry.add(dom, this.source);
    }
    return dom;
  }

  destroy(dom: HTMLElement) {
    // 消えた部品の React を片付ける
    registryOf.get(dom)?.remove(dom);
  }

  ignoreEvent() {
    return true;
  }

  get estimatedHeight() {
    return 80;
  }
}


// 押せるチェックボックス（- [ ] / - [x]）。押すと [ ] と [x] を入れ替える
class CheckboxWidget extends WidgetType {
  readonly checked: boolean;

  constructor(checked: boolean) {
    super();
    this.checked = checked;
  }

  eq(other: CheckboxWidget) {
    return other.checked === this.checked;
  }

  toDOM(view: EditorView) {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = "cm-v-checkbox";
    box.checked = this.checked;
    box.setAttribute("aria-label", this.checked ? "済み（押すと未済に戻す）" : "未済（押すと済みにする）");
    box.addEventListener("mousedown", (event) => event.preventDefault());
    box.addEventListener("click", (event) => {
      event.preventDefault();
      const from = view.posAtDOM(box);
      const text = view.state.sliceDoc(from, from + 3);
      if (!/^\[[ xX]\]$/.test(text)) {
        return;
      }
      view.dispatch({ changes: { from: from + 1, to: from + 2, insert: text[1] === " " ? "x" : " " }, userEvent: "input" });
    });
    return box;
  }

  ignoreEvent() {
    return true;
  }
}

class BulletWidget extends WidgetType {
  eq() {
    return true;
  }

  toDOM() {
    const dot = document.createElement("span");
    dot.className = "cm-v-bullet";
    dot.textContent = "•";
    return dot;
  }
}

const hidden = Decoration.replace({});
const line = (className: string) => Decoration.line({ class: className });
const mark = (className: string, attributes?: Record<string, string>) => Decoration.mark({ class: className, attributes });

const CALLOUT = /^\s*>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i;
// 行が画像（と空白）だけ
const IMAGE_ONLY = /^\s*(!\[[^\]\n]*\]\([^)\n]*\)\s*)+$/;

type Built = { decorations: DecorationSet; blocks: { from: number; to: number }[] };

function build(state: EditorState): Built {
  const ranges: Range<Decoration>[] = [];
  const blocks: { from: number; to: number }[] = [];
  const selection = state.selection.ranges;
  const touches = (from: number, to: number) => selection.some((range) => range.from <= to && range.to >= from);
  const lineActive = (pos: number) => {
    const current = state.doc.lineAt(pos);
    return touches(current.from, current.to);
  };
  // 行ごと描く部品。行の頭から終わりまでを 1 つの部品に置き換える
  const renderLines = (from: number, to: number) => {
    const start = state.doc.lineAt(from).from;
    const end = state.doc.lineAt(to).to;
    if (touches(start, end) || blocks.some((block) => block.from <= end && block.to >= start)) {
      return false;
    }
    blocks.push({ from: start, to: end });
    ranges.push(
      Decoration.replace({ widget: new RenderedWidget(state.sliceDoc(start, end)), block: true }).range(start, end),
    );
    return true;
  };
  // 記号の後ろの空白 1 つまで隠す（「# 見出し」の「# 」）
  const hideWithSpace = (from: number, to: number) => {
    const end = state.sliceDoc(to, to + 1) === " " ? to + 1 : to;
    if (end > from) {
      ranges.push(hidden.range(from, end));
    }
  };

  // たたみ（<details> 〜 </details>）。間に空の行があると Markdown の木では切れるので、文字で探す
  for (let number = 1; number <= state.doc.lines; number += 1) {
    const current = state.doc.line(number);
    if (!/^\s*<details[\s>]/i.test(current.text)) {
      continue;
    }
    for (let end = number; end <= state.doc.lines; end += 1) {
      const closing = state.doc.line(end);
      if (/<\/details>\s*$/i.test(closing.text)) {
        renderLines(current.from, closing.to);
        number = end;
        break;
      }
    }
  }
  const inBlock = (from: number, to: number) => blocks.some((block) => block.from <= from && block.to >= to);

  const tree = ensureSyntaxTree(state, state.doc.length, 200) ?? syntaxTree(state);
  tree.iterate({
    enter(node) {
      if (inBlock(node.from, node.to)) {
        return false;
      }
      const name = node.name;
      const heading = /^ATXHeading(\d)$/.exec(name) ?? /^SetextHeading(\d)$/.exec(name);
      if (heading) {
        ranges.push(line(`cm-v-h cm-v-h${heading[1]}`).range(state.doc.lineAt(node.from).from));
        return;
      }
      switch (name) {
        case "HeaderMark": {
          if (node.node.parent?.name.startsWith("ATXHeading") && !lineActive(node.from)) {
            // 頭の # と、終わりに付けた # の前の空白
            const before = state.sliceDoc(node.from - 1, node.from) === " " ? node.from - 1 : node.from;
            if (state.doc.lineAt(node.from).from === node.from) {
              hideWithSpace(node.from, node.to);
            } else {
              ranges.push(hidden.range(before, node.to));
            }
          }
          return;
        }
        case "Table":
          renderLines(node.from, node.to);
          return false;
        case "FencedCode": {
          const info = node.node.getChild("CodeInfo");
          if (info && state.sliceDoc(info.from, info.to).trim().toLowerCase() === "mermaid" && renderLines(node.from, node.to)) {
            return false;
          }
          const first = state.doc.lineAt(node.from);
          const last = state.doc.lineAt(node.to);
          for (let number = first.number; number <= last.number; number += 1) {
            const current = state.doc.line(number);
            const fence = (number === first.number || number === last.number) && !touches(node.from, node.to);
            ranges.push(line(fence ? "cm-v-codeblock cm-v-fence" : "cm-v-codeblock").range(current.from));
          }
          return false;
        }
        case "Blockquote": {
          if (CALLOUT.test(state.doc.lineAt(node.from).text) && renderLines(node.from, node.to)) {
            return false;
          }
          const first = state.doc.lineAt(node.from);
          const last = state.doc.lineAt(node.to);
          for (let number = first.number; number <= last.number; number += 1) {
            ranges.push(line("cm-v-quote").range(state.doc.line(number).from));
          }
          return;
        }
        case "QuoteMark":
          if (!lineActive(node.from)) {
            hideWithSpace(node.from, node.to);
          }
          return;
        case "Paragraph": {
          // 画像だけの段落は画像を描く
          const text = state.sliceDoc(node.from, node.to);
          if (IMAGE_ONLY.test(text.replace(/\n/g, " ")) && renderLines(node.from, node.to)) {
            return false;
          }
          return;
        }
        case "StrongEmphasis":
          ranges.push(mark("cm-v-strong").range(node.from, node.to));
          return;
        case "Emphasis":
          ranges.push(mark("cm-v-em").range(node.from, node.to));
          return;
        case "Strikethrough":
          ranges.push(mark("cm-v-strike").range(node.from, node.to));
          return;
        case "InlineCode":
          ranges.push(mark("cm-v-code").range(node.from, node.to));
          return;
        case "EmphasisMark":
        case "StrikethroughMark":
        case "CodeMark": {
          const parent = node.node.parent;
          if (parent && !touches(parent.from, parent.to)) {
            ranges.push(hidden.range(node.from, node.to));
          }
          return;
        }
        case "Link": {
          const marks = node.node.getChildren("LinkMark");
          const url = node.node.getChild("URL");
          if (marks.length < 2) {
            return false;
          }
          const textFrom = marks[0].to;
          const textTo = marks[1].from;
          const href = url ? state.sliceDoc(url.from, url.to) : "";
          if (textTo > textFrom) {
            ranges.push(
              mark("cm-v-link", href ? { "data-href": href, title: "Ctrl+クリックで開く" } : undefined).range(textFrom, textTo),
            );
          }
          if (!touches(node.from, node.to) && url) {
            ranges.push(hidden.range(node.from, textFrom), hidden.range(textTo, node.to));
          }
          return false;
        }
        case "URL":
        case "Autolink": {
          const href = state.sliceDoc(node.from, node.to).replace(/^<|>$/g, "");
          ranges.push(mark("cm-v-link", { "data-href": href, title: "Ctrl+クリックで開く" }).range(node.from, node.to));
          return false;
        }
        case "ListMark": {
          const item = node.node.parent;
          const list = item?.parent;
          if (!item || lineActive(node.from)) {
            ranges.push(mark("cm-v-listmark").range(node.from, node.to));
            return;
          }
          const task = item.getChild("Task");
          if (task && state.doc.lineAt(task.from).number === state.doc.lineAt(node.from).number) {
            hideWithSpace(node.from, node.to);
          } else if (list?.name === "BulletList") {
            ranges.push(Decoration.replace({ widget: new BulletWidget() }).range(node.from, node.to));
          } else {
            ranges.push(mark("cm-v-listmark").range(node.from, node.to));
          }
          return;
        }
        case "TaskMarker": {
          const checked = /x/i.test(state.sliceDoc(node.from, node.to));
          if (checked) {
            const current = state.doc.lineAt(node.from);
            if (node.to < current.to) {
              ranges.push(mark("cm-v-done").range(node.to, current.to));
            }
          }
          if (!touches(node.from, node.to)) {
            ranges.push(Decoration.replace({ widget: new CheckboxWidget(checked) }).range(node.from, node.to));
          }
          return;
        }
        case "HorizontalRule":
          if (!lineActive(node.from)) {
            ranges.push(line("cm-v-hr").range(state.doc.lineAt(node.from).from), hidden.range(node.from, node.to));
          }
          return;
        case "HTMLBlock":
        case "CommentBlock":
          return false;
      }
    },
  });
  return { decorations: Decoration.set(ranges, true), blocks };
}

const livePreviewField = StateField.define<Built>({
  create: build,
  update(value, transaction) {
    if (
      transaction.docChanged ||
      transaction.selection ||
      syntaxTree(transaction.startState) !== syntaxTree(transaction.state)
    ) {
      return build(transaction.state);
    }
    return value;
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
});

// 上下の矢印で、描いた部品（表など）を飛び越さず中へ入る（入ると Markdown に戻る）
function enterBlock(forward: boolean) {
  return (view: EditorView) => {
    const { state } = view;
    const range = state.selection.main;
    if (!range.empty) {
      return false;
    }
    const current = state.doc.lineAt(range.head);
    const { blocks } = state.field(livePreviewField);
    const block = forward
      ? blocks.find((item) => item.from === current.to + 1)
      : blocks.find((item) => item.to === current.from - 1);
    if (!block) {
      return false;
    }
    view.dispatch({ selection: { anchor: forward ? block.from : state.doc.lineAt(block.to).from }, scrollIntoView: true });
    return true;
  };
}

// Ctrl+クリック（Mac は ⌘+クリック）でリンクを開く。普通のクリックは書き直すためにカーソルを置く
export function linkOpener(open: (href: string) => void) {
  return EditorView.domEventHandlers({
    mousedown(event) {
      const target = (event.target as HTMLElement).closest<HTMLElement>("[data-href]");
      if (!target || event.button !== 0 || !(event.ctrlKey || event.metaKey)) {
        return false;
      }
      event.preventDefault();
      open(target.dataset.href ?? "");
      return true;
    },
  });
}

export function livePreview(registry: RenderRegistry) {
  return [
    renderRegistry.of(registry),
    livePreviewField,
    keymap.of([
      { key: "ArrowDown", run: enterBlock(true) },
      { key: "ArrowUp", run: enterBlock(false) },
    ]),
  ];
}

import { useEffect, useRef, useState } from "react";
import { twMerge } from "tailwind-merge";

import {
  addChild,
  addSibling,
  contains,
  findNode,
  indent,
  type MapNode,
  moveAmongSiblings,
  outdent,
  parseOutline,
  removeNode,
  reparent,
  serializeOutline,
  setText,
} from "@/pages/tool/mindmap/outline";

// 根（Note・Wiki のタイトル）の id
const ROOT = "root";
// マップの中で運ぶ項目の種類（Folder の行・OS のファイルと分ける）
const NODE_DRAG_TYPE = "text/x-ari-map-node";
// 元に戻せる数
const UNDO_LIMIT = 100;

type Props = {
  title: string;
  source: string;
  // ほかの人が書いている Wiki など。選ぶ・たたむだけ
  readOnly: boolean;
  titleMaxLength: number;
  onChange: (source: string) => void;
  onTitleChange: (title: string) => void;
};

type Editing = { id: string; text: string; isNew: boolean };

// マインドマップ（FN1002）。Note・Wiki の本文の箇条書きを、タイトルを根にした木で見て組み立てる。
// 左から右へ広げる形（XMind の「ロジック図」と同じ）。キーは Freeplane に合わせる（Tab 子・Enter 兄弟・F2 書き換え・Space たたむ）
export default function MindMap({ title, source, readOnly, titleMaxLength, onChange, onTitleChange }: Props) {
  const [outline, setOutline] = useState(() => parseOutline(source));
  const [selectedId, setSelectedId] = useState(ROOT);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editing, setEditingState] = useState<Editing | null>(null);
  // 書き終える処理を 1 回にする（Enter のあとの blur でもう一度呼ばれないように）
  const editingRef = useRef<Editing | null>(null);
  const setEditing = (value: Editing | null) => {
    editingRef.current = value;
    setEditingState(value);
  };
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropId, setDropId] = useState<string | null>(null);
  const undo = useRef<MapNode[][]>([]);
  const redo = useRef<MapNode[][]>([]);
  // 自分が書き出した本文（外から変わったとき＝変更履歴の版を読み込んだときなど、だけ読み直す）
  const emitted = useRef(source);
  const treeRef = useRef<HTMLDivElement>(null);

  const tree = outline.nodes;
  const canEdit = outline.editable && !readOnly;

  useEffect(() => {
    if (source !== emitted.current) {
      emitted.current = source;
      setOutline(parseOutline(source));
      setSelectedId(ROOT);
      setEditing(null);
      undo.current = [];
      redo.current = [];
    }
  }, [source]);

  // 選んだ項目を見えるところへ
  useEffect(() => {
    treeRef.current
      ?.querySelector(`[data-map-node="${selectedId}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selectedId]);

  // 木を変える。record が false なら元に戻すの区切りにしない（足した項目に名前を書いたときなど）
  const commit = (next: MapNode[], record = true) => {
    if (record) {
      undo.current = [...undo.current.slice(-(UNDO_LIMIT - 1)), tree];
      redo.current = [];
    }
    setOutline({ nodes: next, editable: true });
    const text = serializeOutline(next);
    emitted.current = text;
    onChange(text);
  };

  const restore = (from: typeof undo, to: typeof undo) => {
    const previous = from.current.pop();
    if (!previous) {
      return;
    }
    to.current = [...to.current, tree];
    setOutline({ nodes: previous, editable: true });
    const text = serializeOutline(previous);
    emitted.current = text;
    onChange(text);
    if (selectedId !== ROOT && !findNode(previous, selectedId)) {
      setSelectedId(ROOT);
    }
  };

  const focusTree = () => requestAnimationFrame(() => treeRef.current?.focus());

  const startEdit = (id: string, isNew = false) => {
    if (!canEdit) {
      return;
    }
    const text = id === ROOT ? title : (findNode(tree, id)?.node.text ?? "");
    setSelectedId(id);
    setEditing({ id, text, isNew });
  };

  const finishEdit = (save: boolean) => {
    const editing = editingRef.current;
    if (!editing) {
      return;
    }
    const text = editing.text.replace(/\s*\r?\n\s*/g, " ").trim();
    setEditing(null);
    focusTree();
    if (editing.id === ROOT) {
      if (save && text && text !== title) {
        onTitleChange(text.slice(0, titleMaxLength));
      }
      return;
    }
    // 足したばかりの項目を空のまま・やめるで終えたら、足さなかったことにする
    if (editing.isNew && (!save || !text)) {
      const [next, nextId] = removeNode(tree, editing.id);
      commit(next, false);
      undo.current = undo.current.slice(0, -1);
      setSelectedId(nextId ?? ROOT);
      return;
    }
    if (save && text !== findNode(tree, editing.id)?.node.text) {
      commit(setText(tree, editing.id, text), !editing.isNew);
    }
  };

  const expand = (id: string) => {
    if (collapsed.has(id)) {
      const next = new Set(collapsed);
      next.delete(id);
      setCollapsed(next);
    }
  };

  const toggle = (id: string) => {
    const next = new Set(collapsed);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setCollapsed(next);
  };

  const add = (kind: "child" | "sibling") => {
    const [next, node] =
      kind === "child" || selectedId === ROOT
        ? addChild(tree, selectedId === ROOT ? null : selectedId)
        : addSibling(tree, selectedId);
    if (kind === "child") {
      expand(selectedId);
    }
    commit(next);
    setSelectedId(node.id);
    setEditing({ id: node.id, text: "", isNew: true });
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (editing || event.nativeEvent.isComposing) {
      return;
    }
    const found = selectedId === ROOT ? null : findNode(tree, selectedId);
    const ctrl = event.ctrlKey || event.metaKey;
    const run = (action: () => void) => {
      event.preventDefault();
      event.stopPropagation();
      action();
    };
    // 選ぶ・たたむ（読むだけでも使える）
    if (!event.altKey && !ctrl) {
      switch (event.key) {
        case "ArrowLeft":
          return run(() => setSelectedId(found?.parent?.id ?? ROOT));
        case "ArrowRight":
          return run(() => {
            expand(selectedId);
            const first = selectedId === ROOT ? tree[0] : found?.node.children[0];
            if (first) {
              setSelectedId(first.id);
            }
          });
        case "ArrowUp":
        case "ArrowDown":
          return run(() => {
            if (!found) {
              return;
            }
            const sibling = found.siblings[found.index + (event.key === "ArrowUp" ? -1 : 1)];
            if (sibling) {
              setSelectedId(sibling.id);
            }
          });
        case " ":
          return run(() => {
            if (found && found.node.children.length > 0) {
              toggle(selectedId);
            }
          });
      }
    }
    if (!canEdit) {
      return;
    }
    if (ctrl && !event.altKey) {
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) {
        return run(() => restore(undo, redo));
      }
      if (key === "y" || (key === "z" && event.shiftKey)) {
        return run(() => restore(redo, undo));
      }
      return;
    }
    if (event.altKey && found) {
      switch (event.key) {
        case "ArrowUp":
          return run(() => commit(moveAmongSiblings(tree, selectedId, -1)));
        case "ArrowDown":
          return run(() => commit(moveAmongSiblings(tree, selectedId, 1)));
        case "ArrowLeft":
          return run(() => commit(outdent(tree, selectedId)));
        case "ArrowRight":
          return run(() => {
            if (found.index > 0) {
              expand(found.siblings[found.index - 1].id);
            }
            commit(indent(tree, selectedId));
          });
      }
      return;
    }
    switch (event.key) {
      case "Tab":
        return run(() => {
          if (event.shiftKey) {
            if (found) {
              commit(outdent(tree, selectedId));
            }
            return;
          }
          add("child");
        });
      case "Insert":
        return run(() => add("child"));
      case "Enter":
        return run(() => add("sibling"));
      case "F2":
        return run(() => startEdit(selectedId));
      case "Delete":
      case "Backspace":
        return run(() => {
          if (!found) {
            return;
          }
          const [next, nextId] = removeNode(tree, selectedId);
          commit(next);
          setSelectedId(nextId ?? ROOT);
        });
    }
  };

  const canDropOn = (targetId: string) => {
    if (!dragId || dragId === targetId) {
      return false;
    }
    if (targetId === ROOT) {
      return true;
    }
    const dragged = findNode(tree, dragId)?.node;
    return !!dragged && !contains(dragged, targetId);
  };

  const box = (id: string, text: string, root = false) => {
    const isEditing = editing?.id === id;
    const node = root ? null : findNode(tree, id)?.node;
    const hasChildren = root ? tree.length > 0 : !!node && node.children.length > 0;
    return (
      <div className="flex items-center">
        <div
          data-map-node={id}
          role="treeitem"
          aria-selected={selectedId === id}
          aria-expanded={hasChildren ? !collapsed.has(id) : undefined}
          draggable={canEdit && !root && !isEditing}
          onClick={(event) => {
            event.stopPropagation();
            setSelectedId(id);
            treeRef.current?.focus();
          }}
          onDoubleClick={() => startEdit(id)}
          onDragStart={(event) => {
            event.dataTransfer.setData(NODE_DRAG_TYPE, id);
            event.dataTransfer.effectAllowed = "move";
            setDragId(id);
          }}
          onDragEnd={() => {
            setDragId(null);
            setDropId(null);
          }}
          onDragOver={(event) => {
            if (event.dataTransfer.types.includes(NODE_DRAG_TYPE) && canDropOn(id)) {
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              setDropId(id);
            }
          }}
          onDragLeave={() => setDropId((current) => (current === id ? null : current))}
          onDrop={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (dragId && canDropOn(id)) {
              expand(id);
              commit(reparent(tree, dragId, id === ROOT ? null : id));
              setSelectedId(dragId);
            }
            setDragId(null);
            setDropId(null);
          }}
          className={twMerge(
            "max-w-72 cursor-default rounded-lg border px-3 py-1.5 text-sm break-words whitespace-pre-wrap select-none",
            root
              ? "border-brand bg-brand px-4 py-2 text-base font-semibold text-white"
              : "border-border bg-background shadow-sm",
            selectedId === id && "ring-2 ring-brand ring-offset-2 ring-offset-background",
            dropId === id && "outline-2 outline-dashed outline-brand",
            dragId === id && "opacity-50",
          )}
        >
          {isEditing ? (
            <input
              autoFocus
              value={editing.text}
              maxLength={root ? titleMaxLength : undefined}
              aria-label={root ? "タイトル" : "項目"}
              onChange={(event) => setEditing({ ...editing, text: event.target.value })}
              onKeyDown={(event) => {
                // 書いている間のキーは、マップ・画面のショートカットに渡さない
                event.stopPropagation();
                if (event.nativeEvent.isComposing) {
                  return;
                }
                if (event.key === "Enter" || event.key === "Tab") {
                  event.preventDefault();
                  finishEdit(true);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  finishEdit(false);
                }
              }}
              onBlur={() => finishEdit(true)}
              className="min-w-24 bg-transparent outline-none [field-sizing:content]"
            />
          ) : (
            text || <span className="text-muted-foreground">（空）</span>
          )}
        </div>
        {hasChildren && !root && (
          <button
            type="button"
            tabIndex={-1}
            aria-label={collapsed.has(id) ? "広げる" : "たたむ"}
            onClick={(event) => {
              event.stopPropagation();
              toggle(id);
            }}
            className="ml-1 flex h-5 min-w-5 items-center justify-center rounded-full border border-border bg-background px-1 text-[10px] text-muted-foreground hover:bg-accent"
          >
            {collapsed.has(id) ? node?.children.length : "−"}
          </button>
        )}
      </div>
    );
  };

  const branch = (node: MapNode) => (
    <div key={node.id} className="mm-item">
      <div className="flex items-center">
        {box(node.id, node.text)}
        {node.children.length > 0 && !collapsed.has(node.id) && (
          <div role="group" className="mm-children">
            {node.children.map(branch)}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {!outline.editable ? (
        <p role="status" className="border-b border-border bg-muted/60 px-5 py-1.5 text-xs text-muted-foreground">
          本文に見出し・文章・表などがあるため、マップでは見るだけです。マップで組み立てるのは、箇条書きだけの本文です（「編集」で書き換えられます）
        </p>
      ) : (
        canEdit && (
          <p className="border-b border-border px-5 py-1.5 text-xs text-muted-foreground">
            Tab 子を足す・Enter 隣に足す・F2（ダブルクリック）書き換え・Delete 消す・Space たたむ・Alt+矢印 動かす・ドラッグで付け替え・Ctrl+Z 元に戻す・Ctrl+S 保存
          </p>
        )
      )}
      <div
        ref={treeRef}
        role="tree"
        aria-label="マインドマップ"
        tabIndex={0}
        onKeyDown={handleKeyDown}
        onClick={() => treeRef.current?.focus()}
        className="min-h-0 flex-1 overflow-auto p-8 outline-none"
      >
        <div className="flex w-max min-w-full items-center">
          {box(ROOT, title, true)}
          {tree.length > 0 && (
            <div role="group" className="mm-children">
              {tree.map(branch)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

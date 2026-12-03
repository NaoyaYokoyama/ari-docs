import { Check, ChevronRight, FileText, Folder, FolderRoot } from "lucide-react";
import { useEffect, useState } from "react";
import { twMerge } from "tailwind-merge";

import { downloadNode, getNodes } from "@/api/node";
import { useApp } from "@/app/AppContext";
import { useDesktop } from "@/app/DesktopContext";
import { personalSettingsChanged } from "@/app/personalSettings";
import Button from "@/components/common/Button";
import Dialog from "@/components/common/Dialog";
import Spinner from "@/components/common/Spinner";
import { formatSize } from "@/lib/fileType";
import { errorMessage } from "@/lib/format";
import { readStorage, writeStorage } from "@/lib/storage";
import type { Node } from "@/types/node";
import { NodeType } from "@/types/nodeType";

type Props = {
  open: boolean;
  title: string;
  // 選べるファイル（名前で見る）。無ければ全部
  accept?: RegExp;
  multiple?: boolean;
  onClose: () => void;
  // ファイルを選ぶとき: 選んだファイルを読み込んで渡す
  onChoose?: (files: File[]) => void;
  // 保存先を選ぶとき（saveName を渡す）: 開いているフォルダ（folder/ からのパス。一番上は空）を渡す
  saveName?: string;
  onChooseFolder?: (path: string) => void;
};

// 前に開いたフォルダを場所ごとに覚える（この PC の中だけ）
const KEY = "ari-works-tool-folder";

function readLast(key: string) {
  return readStorage(key) ?? "";
}

function writeLast(key: string, path: string) {
  writeStorage(key, path);
  personalSettingsChanged();
}

// Tool で使うファイルを ari-works の Folder から選ぶ・作ったものの保存先を選ぶ（FN1001-BR04）
export default function FolderFileDialog({
  open,
  title,
  accept,
  multiple = false,
  onClose,
  onChoose,
  saveName,
  onChooseFolder,
}: Props) {
  const { showMessage } = useApp();
  const desktop = useDesktop();
  const key = `${KEY}:${desktop?.place.id ?? "browser"}`;
  const saving = saveName !== undefined;
  const [current, setCurrent] = useState("");
  const [nodes, setNodes] = useState<Node[] | null>(null);
  const [selected, setSelected] = useState<Node[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open) {
      setCurrent(readLast(key));
      setSelected([]);
    }
  }, [open, key]);

  useEffect(() => {
    if (!open) {
      return;
    }
    let alive = true;
    setNodes(null);
    getNodes(current)
      .then((response) => {
        if (alive) {
          setNodes(
            response.nodes
              .filter((node) => node.nodeType === NodeType.Folder || !accept || accept.test(node.name))
              .sort(
                (a, b) =>
                  Number(b.nodeType === NodeType.Folder) - Number(a.nodeType === NodeType.Folder) ||
                  a.name.localeCompare(b.name, "ja"),
              ),
          );
          writeLast(key, current);
        }
      })
      .catch(() => {
        if (alive) {
          // 前のフォルダが消えていたら一番上から
          if (current) {
            setCurrent("");
          } else {
            setNodes([]);
          }
        }
      });
    return () => {
      alive = false;
    };
  }, [open, current, accept, key]);

  const toggle = (node: Node) => {
    if (!multiple) {
      setSelected([node]);
      return;
    }
    setSelected((items) =>
      items.some((item) => item.path === node.path) ? items.filter((item) => item.path !== node.path) : [...items, node],
    );
  };

  const choose = async (picked: Node[]) => {
    if (picked.length === 0 || loading) {
      return;
    }
    setLoading(true);
    try {
      const files: File[] = [];
      for (const node of picked) {
        const blob = await downloadNode(node.path);
        files.push(new File([blob], node.name, { type: blob.type }));
      }
      onClose();
      onChoose?.(files);
    } catch (error) {
      console.error(error);
      showMessage("error", errorMessage(error, "ファイルを読み込めませんでした"));
    } finally {
      setLoading(false);
    }
  };

  const crumbs = current ? current.split("/") : [];
  const where = current ? `folder/${current}` : "folder";

  return (
    <Dialog
      open={open}
      title={title}
      description={
        saving
          ? `「${saveName}」を保存するフォルダを開いて、「ここに保存」を押します`
          : multiple
            ? "ari-works の Folder から選びます。いくつでも選べます"
            : "ari-works の Folder から選びます"
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            キャンセル
          </Button>
          {saving ? (
            <Button disabled={nodes === null} onClick={() => onChooseFolder?.(current)}>
              ここに保存
            </Button>
          ) : (
            <Button disabled={selected.length === 0 || loading} onClick={() => void choose(selected)}>
              {loading ? <Spinner /> : null}
              {multiple && selected.length > 0 ? `${selected.length} 件を使う` : "使う"}
            </Button>
          )}
        </>
      }
    >
      <div className="rounded-md border border-border text-sm">
        <nav aria-label="開いているフォルダ" className="flex flex-wrap items-center gap-0.5 border-b border-border px-2 py-1.5 text-xs">
          <button
            type="button"
            className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-accent"
            onClick={() => setCurrent("")}
          >
            <FolderRoot size={13} />
            folder
          </button>
          {crumbs.map((name, index) => (
            <span key={index} className="flex items-center gap-0.5">
              <ChevronRight size={12} className="text-muted-foreground" />
              <button
                type="button"
                className={twMerge("rounded px-1.5 py-0.5 hover:bg-accent", index === crumbs.length - 1 && "font-medium")}
                onClick={() => setCurrent(crumbs.slice(0, index + 1).join("/"))}
              >
                {name}
              </button>
            </span>
          ))}
        </nav>
        <ul aria-label="フォルダの中" className="max-h-72 overflow-y-auto p-1">
          {nodes === null ? (
            <li className="px-2 py-1.5 text-xs text-muted-foreground">読み込んでいます…</li>
          ) : nodes.length === 0 ? (
            <li className="px-2 py-1.5 text-xs text-muted-foreground">
              {saving ? "空のフォルダです" : "使えるファイルはありません"}
            </li>
          ) : (
            nodes.map((node) => {
              const folder = node.nodeType === NodeType.Folder;
              const checked = selected.some((item) => item.path === node.path);
              // 保存先を選ぶときのファイルは、同じ名前が無いか見るためだけに出す
              if (saving && !folder) {
                return (
                  <li key={node.path} className="flex h-8 items-center gap-2 px-2 text-muted-foreground">
                    <FileText size={15} className="shrink-0" />
                    <span className="truncate">{node.name}</span>
                  </li>
                );
              }
              return (
                <li key={node.path}>
                  <button
                    type="button"
                    aria-pressed={folder ? undefined : checked}
                    className={twMerge(
                      "flex h-8 w-full items-center gap-2 rounded px-2 text-left hover:bg-accent",
                      checked && "bg-brand/10",
                    )}
                    onClick={() => (folder ? setCurrent(node.path) : toggle(node))}
                    onDoubleClick={() => !folder && !multiple && void choose([node])}
                  >
                    {folder ? (
                      <Folder size={15} className="shrink-0 text-muted-foreground" />
                    ) : checked ? (
                      <Check size={15} className="shrink-0 text-brand" />
                    ) : (
                      <FileText size={15} className="shrink-0 text-muted-foreground" />
                    )}
                    <span className="truncate">{node.name}</span>
                    {folder ? (
                      <ChevronRight size={14} className="ml-auto shrink-0 text-muted-foreground" />
                    ) : (
                      <span className="ml-auto shrink-0 text-xs text-muted-foreground">{formatSize(node.size)}</span>
                    )}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </div>
      {saving && <p className="mt-2 truncate text-xs text-muted-foreground">保存先: {where}</p>}
    </Dialog>
  );
}

import { FolderPlus, LayoutTemplate } from "lucide-react";
import { useEffect, useState } from "react";
import { twMerge } from "tailwind-merge";

import { copyNodes, createNode, getNodes, renameNode } from "@/api/node";
import { useApp } from "@/app/AppContext";
import Button from "@/components/common/Button";
import Dialog from "@/components/common/Dialog";
import Input from "@/components/common/Input";
import Spinner from "@/components/common/Spinner";
import { errorMessage } from "@/lib/format";
import type { Node } from "@/types/node";
import { NodeType } from "@/types/nodeType";

// フォルダのテンプレート（FN0301-BR43）。一番上の「ひな形」フォルダの中のフォルダを、中のフォルダ・ファイルごと今のフォルダへ写す。
// フォルダの名前は、前の版から使っている人のフォルダをそのまま使えるよう「ひな形」のまま
export const FOLDER_TEMPLATE_ROOT = "ひな形";

type Props = {
  open: boolean;
  // 作る場所（今のフォルダ）
  currentPath: string;
  onClose: () => void;
  // 作ったフォルダの名前
  onCreated: (name: string) => void;
};

export default function FolderTemplateDialog({ open, currentPath, onClose, onCreated }: Props) {
  const { showMessage } = useApp();
  const [templates, setTemplates] = useState<Node[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [chosen, setChosen] = useState<Node | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    setTemplates(null);
    setChosen(null);
    setName("");
    setMissing(false);
    getNodes(FOLDER_TEMPLATE_ROOT)
      .then((response) => setTemplates(response.nodes.filter((node) => node.nodeType === NodeType.Folder)))
      .catch(() => {
        setMissing(true);
        setTemplates([]);
      });
  }, [open]);

  const choose = (node: Node) => {
    setChosen(node);
    setName(node.name);
  };

  const create = async () => {
    const target = name.trim();
    if (!chosen || !target) {
      return;
    }
    setBusy(true);
    try {
      // 写してから、選んだ名前に変える（同じ名前があれば写すときに別の名前になる）
      const { names } = await copyNodes([chosen.path], currentPath);
      const copied = names[0];
      if (copied && copied !== target) {
        await renameNode(currentPath, copied, target);
      }
      showMessage("info", `テンプレート「${chosen.name}」から「${target}」を作りました`);
      onCreated(target);
    } catch (error) {
      showMessage("error", errorMessage(error, "テンプレートから作れませんでした"));
    } finally {
      setBusy(false);
    }
  };

  // テンプレートを置くフォルダが無ければ作る
  const createRoot = async () => {
    try {
      await createNode("", NodeType.Folder, FOLDER_TEMPLATE_ROOT);
      showMessage("info", `一番上に「${FOLDER_TEMPLATE_ROOT}」フォルダを作りました。中に、テンプレートにしたいフォルダを作ってください`);
      onClose();
    } catch (error) {
      showMessage("error", errorMessage(error, `「${FOLDER_TEMPLATE_ROOT}」フォルダを作れませんでした`));
    }
  };

  return (
    <Dialog
      open={open}
      title="テンプレートから作る"
      description={`一番上の「${FOLDER_TEMPLATE_ROOT}」フォルダの中のフォルダを、中のフォルダ・ファイルごと「folder/${currentPath}」へ写します`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            キャンセル
          </Button>
          <Button disabled={!chosen || !name.trim() || busy} onClick={() => void create()}>
            <FolderPlus size={15} />
            作る
          </Button>
        </>
      }
    >
      {!templates ? (
        <Spinner />
      ) : templates.length === 0 ? (
        <div className="space-y-3 text-sm text-muted-foreground">
          <p>
            {missing
              ? `一番上に「${FOLDER_TEMPLATE_ROOT}」フォルダがありません。`
              : `「${FOLDER_TEMPLATE_ROOT}」フォルダの中にフォルダがありません。`}
            「{FOLDER_TEMPLATE_ROOT}」の中に、テンプレートにしたいフォルダ（例: 案件/見積・契約・納品）を作ると、ここに出ます。
          </p>
          {missing && (
            <Button variant="secondary" size="sm" onClick={() => void createRoot()}>
              「{FOLDER_TEMPLATE_ROOT}」フォルダを作る
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <ul className="max-h-60 space-y-1 overflow-y-auto" role="listbox" aria-label="テンプレート">
            {templates.map((node) => (
              <li key={node.path}>
                <button
                  type="button"
                  role="option"
                  aria-selected={chosen?.path === node.path}
                  onClick={() => choose(node)}
                  className={twMerge(
                    "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent",
                    chosen?.path === node.path && "bg-selected",
                  )}
                >
                  <LayoutTemplate size={15} className="shrink-0 text-muted-foreground" />
                  <span className="truncate">{node.name}</span>
                  {node.description && <span className="truncate text-xs text-muted-foreground">{node.description}</span>}
                </button>
              </li>
            ))}
          </ul>
          {chosen && (
            <label className="block text-sm">
              <span className="mb-1 block text-xs text-muted-foreground">作るフォルダの名前</span>
              <Input
                autoFocus
                value={name}
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void create();
                  }
                }}
                className="w-full"
              />
            </label>
          )}
        </div>
      )}
    </Dialog>
  );
}

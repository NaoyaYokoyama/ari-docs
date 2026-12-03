import { FolderOpen } from "lucide-react";
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { getNodes, uploadNode } from "@/api/node";
import { useApp } from "@/app/AppContext";
import Button from "@/components/common/Button";
import { saveBlob } from "@/lib/download";
import { uniqueName } from "@/lib/fileType";
import { errorMessage } from "@/lib/format";
import { joinPath } from "@/pages/node/nodePath";
import UploadConflictDialog, { type ConflictChoice } from "@/pages/node/UploadConflictDialog";
import FolderFileDialog from "@/pages/tool/FolderFileDialog";

type Pending = { name: string; blob: Blob; resolve: (path: string | null) => void };

// Tool で作ったものの保存（FN1001-BR04）。基本は ari-works の Folder（保存先のフォルダを選ぶ）、PC にも保存できる。
// 同じ名前があれば Folder のアップロードと同じく、置き換えるか両方残す（名前に (2) などを付ける）かを聞く
export function useToolSave() {
  const { showMessage } = useApp();
  const navigate = useNavigate();
  const [pending, setPending] = useState<Pending | null>(null);
  const [conflict, setConflict] = useState<string[] | null>(null);
  const conflictResolve = useRef<(choice: ConflictChoice) => void>(() => {});
  // 最後に Folder に保存したもの（folder/ からのパス）
  const [saved, setSaved] = useState<string | null>(null);

  const askConflict = (name: string) =>
    new Promise<ConflictChoice>((resolve) => {
      conflictResolve.current = resolve;
      setConflict([name]);
    });

  const upload = async ({ name, blob, resolve }: Pending, folder: string) => {
    setPending(null);
    try {
      const taken = new Set((await getNodes(folder)).nodes.map((node) => node.name));
      let target = name;
      if (taken.has(name)) {
        const choice = await askConflict(name);
        setConflict(null);
        if (choice === "cancel") {
          resolve(null);
          return;
        }
        if (choice === "keepBoth") {
          target = uniqueName(name, taken);
        }
      }
      await uploadNode([{ file: new File([blob], target, { type: blob.type }), relativePath: target }], folder);
      const path = joinPath(folder, target);
      setSaved(path);
      showMessage("info", `folder/${path} に保存しました`);
      resolve(path);
    } catch (error) {
      console.error(error);
      showMessage("error", errorMessage(error, "Folder に保存できませんでした"));
      resolve(null);
    }
  };

  // 保存先のフォルダを選んで Folder に保存する。保存したパスを返す（やめたら null）
  const toFolder = (name: string, blob: Blob) =>
    new Promise<string | null>((resolve) => setPending({ name, blob, resolve }));

  // PC に保存する（保存先は OS の画面で選ぶ）。やめたら false
  const toPc = async (name: string, blob: Blob) => {
    try {
      return await saveBlob(name, blob);
    } catch (error) {
      showMessage("error", errorMessage(error, "保存できませんでした"));
      return false;
    }
  };

  const dialogs = (
    <>
      <FolderFileDialog
        open={!!pending}
        title="Folder に保存"
        saveName={pending?.name ?? ""}
        onClose={() => {
          pending?.resolve(null);
          setPending(null);
        }}
        onChooseFolder={(folder) => pending && void upload(pending, folder)}
      />
      <UploadConflictDialog names={conflict} onChoose={(choice) => conflictResolve.current(choice)} />
    </>
  );

  // 保存したものを Folder で開くための一文
  const notice = saved ? (
    <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span className="break-all">folder/{saved} に保存しました</span>
      <Button variant="ghost" size="sm" onClick={() => navigate("/folder", { state: { nodePath: saved } })}>
        <FolderOpen size={14} />
        Folder で開く
      </Button>
    </p>
  ) : null;

  return { toFolder, toPc, dialogs, notice };
}

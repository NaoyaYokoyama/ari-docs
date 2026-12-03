import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";

import { useApp } from "@/app/AppContext";
import { baseName, parentPath } from "@/pages/node/nodePath";
import { forgetOpened } from "@/quickOpen/recent";
import type { Node as NodeItem } from "@/types/node";
import { NodeType } from "@/types/nodeType";

// 探して開く（FN0003）から来たときの動き。open: フォルダは中を開き、ファイルはアプリで開く。select: 選ぶだけ（場所を示す）。
// 無ければ（お気に入り・検索から）フォルダは中を開き、ファイルは詳細を開く
// go: 場所の入力（FN0301-BR40）。フォルダは中へ、ファイルは選ぶ
export type NodeAction = "open" | "select" | "go";

type Options = {
  // 画面を開いたときに選んでいるもの（親フォルダは画面が開いておく）
  initialPath: string;
  initialAction?: NodeAction;
  nodes: NodeItem[];
  loading: boolean;
  currentPath: string;
  navigateTo: (path: string) => void;
  setSelected: (selected: Set<string>) => void;
  open: (node: NodeItem) => void;
  openDetails: (node: NodeItem) => void;
};

// 開いたあとに選ぶ・開くもの（探して開く・お気に入り・検索・場所の入力から）。
// 親フォルダを開き、読み込んだあとでフォルダなら中を開き、ファイルなら action に従う（FN0201 の 5.2）。
// 渡したパスへ移る関数を返す
export function useNodeTarget({
  initialPath,
  initialAction,
  nodes,
  loading,
  currentPath,
  navigateTo,
  setSelected,
  open,
  openDetails,
}: Options) {
  const { user, showMessage } = useApp();
  const location = useLocation();
  const [targetPath, setTargetPath] = useState(initialPath);
  const [targetAction, setTargetAction] = useState<NodeAction | undefined>(initialAction);

  const goTo = (path: string, action?: NodeAction) => {
    navigateTo(parentPath(path));
    setSelected(new Set([path]));
    setTargetPath(path);
    setTargetAction(action);
  };

  // 同じ画面のまま、探して開く（FN0003）などからほかのものを開いたとき。最初に開いたときは上の初期値で済んでいる
  const firstKey = useRef(location.key);
  useEffect(() => {
    const nodePath = location.state?.nodePath;
    if (location.key === firstKey.current || typeof nodePath !== "string") {
      return;
    }
    // folder の先頭へのリンク（FN0004）
    if (!nodePath) {
      navigateTo("");
      return;
    }
    goTo(nodePath, location.state?.nodeAction);
  }, [location.key]);

  // 親フォルダを読み終わってから扱う（前のフォルダの一覧で探さない）
  useEffect(() => {
    if (!targetPath || loading || currentPath !== parentPath(targetPath)) {
      return;
    }
    const target = nodes.find((node) => node.path === targetPath);
    setTargetPath("");
    if (!target) {
      if (targetAction) {
        showMessage("error", `「${baseName(targetPath)}」が見つかりません（移動・削除された可能性があります）`);
        forgetOpened(user?.userId, { kind: "file", id: "", path: targetPath });
        setSelected(new Set());
      }
      return;
    }
    if (targetAction === "select" || (targetAction === "go" && target.nodeType !== NodeType.Folder)) {
      requestAnimationFrame(() =>
        document.querySelector(`[data-path="${CSS.escape(target.path)}"]`)?.scrollIntoView({ block: "center" }),
      );
    } else if (target.nodeType === NodeType.Folder) {
      navigateTo(target.path);
    } else if (targetAction === "open") {
      open(target);
    } else {
      openDetails(target);
    }
  }, [nodes, targetPath, loading, currentPath, navigateTo, openDetails]);

  return goTo;
}

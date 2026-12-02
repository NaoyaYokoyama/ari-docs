import { useCallback, useEffect, useState } from "react";

import { getNodes } from "@/api/node";
import { errorMessage } from "@/lib/format";
import type { Node } from "@/types/node";

export function useNodes(path: string) {
  const [currentPath, setCurrentPath] = useState(path);
  const [nodes, setNodes] = useState<Node[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // 一度でも読み終えたフォルダ（読み直しの間は、読み込み中の表示に入れ替えないため）
  const [loadedPath, setLoadedPath] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    return getNodes(path)
      .then((response) => {
        setCurrentPath(response.currentPath);
        setNodes(response.nodes);
        setError("");
      })
      .catch((e) => {
        console.error(e);
        setCurrentPath(path);
        setNodes([]);
        setError(errorMessage(e, "フォルダを読み込めませんでした"));
      })
      .finally(() => {
        setLoading(false);
        setLoadedPath(path);
      });
  }, [path]);

  useEffect(() => {
    void load();
  }, [load]);

  return {
    currentPath,
    nodes,
    loading,
    // そのフォルダを初めて読んでいる間だけ true。ほかのウィンドウの変更・ウィンドウに戻ったときの読み直しでは false のまま
    // （空のフォルダの表示が読み込み中に入れ替わると、ドラッグの途中で落とす先が消え、落としても何も起きず枠も残っていた。2026-12-02）
    firstLoading: loading && loadedPath !== path,
    error,
    reload: load,
  };
}

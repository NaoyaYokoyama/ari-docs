import { type Dispatch, type SetStateAction, useEffect, useRef } from "react";

import type { useNodeActions } from "@/pages/node/useNodeActions";
import { isTyping } from "@/shortcut/shortcut";
import type { Node as NodeItem } from "@/types/node";
import { inSidebar } from "@/vim/panes";

type Actions = Pick<ReturnType<typeof useNodeActions>, "copyToClipboard" | "remove">;

// Vim モードの範囲選択（V。FN0702）の間は y・d・x・D をそのまま操作にする（Vim のビジュアルモードと同じ。yy などを待たない）。
// Esc・V で範囲選択だけやめる（選んだものは残すので、続けて yy・メニューなどを使える）。一覧のキーを使えなくなったらやめる
export function useVisualKeys(
  visual: boolean,
  setVisual: Dispatch<SetStateAction<boolean>>,
  listKeys: boolean,
  selectedNodes: NodeItem[],
  actions: Actions,
) {
  const latest = useRef({ selectedNodes, actions });
  latest.current = { selectedNodes, actions };
  useEffect(() => {
    if (!visual || !listKeys) {
      if (!listKeys) {
        setVisual(false);
      }
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || isTyping(event) || inSidebar()) {
        return;
      }
      const { selectedNodes: targets, actions: current } = latest.current;
      const run: Record<string, () => void> = {
        y: () => current.copyToClipboard("copy", targets),
        d: () => current.copyToClipboard("cut", targets),
        x: () => current.copyToClipboard("cut", targets),
        D: () => void current.remove(targets),
        Escape: () => undefined,
        V: () => undefined,
        v: () => undefined,
      };
      const action = run[event.key];
      if (!action) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      setVisual(false);
      action();
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [visual, listKeys]);
}

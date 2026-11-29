import { useCallback } from "react";
import { type NavigateOptions, useLocation, useNavigate } from "react-router-dom";

import { useApp } from "@/app/AppContext";
import { useDesktop } from "@/app/DesktopContext";
import { openElsewhere, openTargetOf } from "@/app/tabs";

// 未保存の変更があれば確認してから画面を移動する（FN0001-BR05。ヘッダーとショートカットで使う）。
// クリックを渡すと、Ctrl・中ボタン・Shift のクリックは新しいタブ・ウィンドウで開く（今の画面はそのまま。FN0301-BR42）
export function useGuardedNavigate() {
  const { isDirty, setIsDirty, showConfirm } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const placeId = useDesktop()?.place.id;

  return useCallback(
    async (
      path: string,
      options?: NavigateOptions,
      event?: Pick<MouseEvent, "button" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey"> | null,
    ) => {
      const elsewhere = openElsewhere(openTargetOf(event), path, options?.state, placeId);
      if (elsewhere) {
        await elsewhere.catch((error: unknown) => console.error(error));
        return;
      }
      if (location.pathname === path && !options?.state) {
        return;
      }
      if (isDirty) {
        const confirmed = await showConfirm(
          "未保存の変更があります。破棄して移動しますか？",
        );
        if (!confirmed) {
          return;
        }
        setIsDirty(false);
      }
      navigate(path, options);
    },
    [isDirty, location.pathname, navigate, placeId, setIsDirty, showConfirm],
  );
}

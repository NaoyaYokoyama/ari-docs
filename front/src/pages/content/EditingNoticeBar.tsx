import { Lock, Users } from "lucide-react";

import { useApp } from "@/app/AppContext";
import { errorMessage } from "@/lib/format";
import type { useEditingNotice } from "@/pages/content/useEditingNotice";

type Props = {
  notice: ReturnType<typeof useEditingNotice>;
  isDirty: boolean;
};

// 同時編集のお知らせとロック（Wiki だけ。FN0501-BR11・BR12）。だれかが書いている・保存したことを本文の上に出す
export default function EditingNoticeBar({ notice, isDirty }: Props) {
  const { user, showMessage } = useApp();
  if (notice.lockedBy) {
    return (
      <p role="status" className="flex flex-wrap items-center gap-2 border-b border-border bg-warning/10 px-5 py-1.5 text-xs">
        <Lock size={14} className="shrink-0 text-warning" />
        {notice.lockedBy} さんが書いています
        {notice.lockedSince && `（${notice.lockedSince} から）`}。
        {isDirty ? "書き終わるまで保存できません" : "書き終わる（保存する）まで読むだけです"}
        {user?.isAdmin && (
          <button
            type="button"
            onClick={() =>
              void notice
                .release()
                .then(() => showMessage("info", "ロックを外しました"))
                .catch((error) => showMessage("error", errorMessage(error, "ロックを外せませんでした")))
            }
            className="ml-auto rounded border border-border bg-background px-2 py-0.5 hover:bg-accent"
          >
            ロックを外す
          </button>
        )}
      </p>
    );
  }
  if (notice.editors.length === 0 && !notice.savedBy) {
    return null;
  }
  return (
    <p role="status" className="flex items-center gap-2 border-b border-border bg-warning/10 px-5 py-1.5 text-xs">
      <Users size={14} className="shrink-0 text-warning" />
      {[
        notice.editors.length > 0 && `${notice.editors.join("・")} さん${isDirty ? "も" : "が"}この Wiki を書いています`,
        notice.savedBy && `${notice.savedBy} さんが保存しました`,
      ]
        .filter(Boolean)
        .join("。")}
      。保存すると、上書きするか確かめます
    </p>
  );
}

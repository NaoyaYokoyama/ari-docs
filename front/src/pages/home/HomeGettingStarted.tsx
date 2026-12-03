import { CircleCheck, DatabaseBackup, FolderUp, Laptop, Users, X } from "lucide-react";
import { useState } from "react";

import { useApp } from "@/app/AppContext";
import { personalSettingsChanged } from "@/app/personalSettings";
import { linkHandlers } from "@/app/tabs";
import { useGuardedNavigate } from "@/app/useGuardedNavigate";
import { readStorage, writeStorage } from "@/lib/storage";

// はじめにすること（FN0201-BR13）。共有サーバーの管理者に、最初に何をすればよいかをホームに出す。「閉じる」で出さない（この PC）
const DISMISS_KEY = "getting-started-dismissed";

function dismissed() {
  return readStorage(DISMISS_KEY) === "1";
}

export default function HomeGettingStarted() {
  const { user } = useApp();
  const navigate = useGuardedNavigate();
  const [hidden, setHidden] = useState(dismissed);
  if (hidden || user?.mode !== "shared" || !user.isAdmin) {
    return null;
  }
  const close = () => {
    writeStorage(DISMISS_KEY, "1");
    personalSettingsChanged();
    setHidden(true);
  };
  const steps = [
    { icon: Users, label: "使う人を登録する", description: "ユーザー ID と最初のパスワードを決めて伝えます", path: "/setting?section=users" },
    { icon: FolderUp, label: "ファイルを入れる", description: "Folder にフォルダ・ファイルをドラッグして入れます。中身も検索できるようになります", path: "/folder" },
    { icon: DatabaseBackup, label: "バックアップを決める", description: "毎日など、自動のバックアップの時刻と置き場所を決めます", path: "/setting?section=backup" },
    { icon: Laptop, label: "使う人の PC をつなぐ", description: "それぞれの PC にアプリを入れ、このサーバーの URL を登録します（説明書「導入と運用の手引き」）", path: "" },
  ];
  return (
    <section className="mx-auto mt-10 max-w-2xl rounded-lg border border-brand/30 bg-brand/5 p-4">
      <h2 className="mb-3 flex items-center gap-1.5 text-sm font-semibold">
        <CircleCheck size={16} className="text-brand" />
        はじめにすること
        <span className="flex-1" />
        <button
          type="button"
          aria-label="はじめにすることを閉じる"
          title="閉じる（もう出しません）"
          onClick={close}
          className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent"
        >
          <X size={14} />
        </button>
      </h2>
      <ol className="space-y-1">
        {steps.map((step, index) => {
          const Icon = step.icon;
          const body = (
            <>
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-brand text-[0.6875rem] font-medium text-brand-foreground">
                {index + 1}
              </span>
              <Icon size={16} className="shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{step.label}</span>
                <span className="block text-xs text-muted-foreground">{step.description}</span>
              </span>
            </>
          );
          return (
            <li key={step.label}>
              {step.path ? (
                <button
                  type="button"
                  {...linkHandlers((event) => void navigate(step.path, undefined, event))}
                  className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-accent"
                >
                  {body}
                </button>
              ) : (
                <div className="flex items-center gap-2.5 px-2 py-1.5">{body}</div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

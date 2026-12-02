import { Timer } from "lucide-react";
import { twMerge } from "tailwind-merge";

import { formatRemaining, isActive, isRunning, PHASE_LABELS, usePomodoro, useRemaining } from "@/app/pomodoro";
import { useGuardedNavigate } from "@/app/useGuardedNavigate";

// ヘッダーのポモドーロタイマーの残り（FN1004）。始めたあとだけ出す。押すと Tool のタイマーへ
export default function PomodoroBadge() {
  const current = usePomodoro();
  const remaining = useRemaining(current);
  const navigate = useGuardedNavigate();
  if (!isActive(current)) {
    return null;
  }
  const running = isRunning(current);
  const label = `${PHASE_LABELS[current.phase]} ${formatRemaining(remaining)}`;
  return (
    <button
      type="button"
      onClick={(event) => void navigate("/tool?tool=pomodoro", undefined, event)}
      title={`ポモドーロタイマー（${running ? "動いています" : "止めています"}）。押すとタイマーを開きます`}
      aria-label={`ポモドーロタイマー ${label}${running ? "" : "（止めています）"}`}
      className={twMerge(
        "mr-1 flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs font-medium tabular-nums",
        current.phase === "work"
          ? "border-brand/40 bg-brand/10 text-brand hover:bg-brand/20"
          : "border-success/40 bg-success/10 text-success hover:bg-success/20",
        !running && "opacity-60",
      )}
    >
      <Timer size={14} />
      {label}
    </button>
  );
}

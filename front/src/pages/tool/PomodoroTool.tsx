import { isTauri } from "@tauri-apps/api/core";
import { Pause, Play, RotateCcw, SkipForward } from "lucide-react";
import { useState } from "react";
import { twMerge } from "tailwind-merge";

import { requestChimePermission } from "@/app/chime";
import {
  applyPomodoroSettings,
  choosePhase,
  formatRemaining,
  pausePomodoro,
  type Phase,
  PHASE_LABELS,
  phaseMs,
  resetPomodoro,
  skipPomodoro,
  startPomodoro,
  todayCount,
  usePomodoro,
  useRemaining,
} from "@/app/pomodoro";
import { type PomodoroSettings, setPreference, usePreferences } from "@/app/preferences";
import Button from "@/components/common/Button";
import Input from "@/components/common/Input";

const PHASES: Phase[] = ["work", "short", "long"];

const NUMBER_FIELDS: { key: "work" | "short" | "long" | "rounds"; label: string; unit: string; max: number }[] = [
  { key: "work", label: "集中", unit: "分", max: 180 },
  { key: "short", label: "休憩", unit: "分", max: 60 },
  { key: "long", label: "長い休憩", unit: "分", max: 120 },
  { key: "rounds", label: "長い休憩までの回数", unit: "回", max: 12 },
];

// ポモドーロタイマー（FN1004）。集中と休憩を交互に計る。ほかの画面へ移っても止まらない（app/pomodoro.ts）
export default function PomodoroTool() {
  const current = usePomodoro();
  const { pomodoro: settings } = usePreferences();
  const remaining = useRemaining(current);
  const running = current.endsAt !== null;
  const total = phaseMs(current.phase, settings);
  const progress = total > 0 ? 1 - remaining / total : 0;
  const count = todayCount(current);
  const [permission, setPermission] = useState(() =>
    typeof Notification === "undefined" ? "unsupported" : Notification.permission,
  );

  const change = (changes: Partial<PomodoroSettings>) => {
    const previous = settings;
    setPreference("pomodoro", { ...settings, ...changes });
    applyPomodoroSettings(previous);
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col items-center gap-4 rounded-xl border border-border px-6 py-8">
        <div role="group" aria-label="段" className="flex rounded-lg bg-muted p-0.5">
          {PHASES.map((phase) => (
            <button
              key={phase}
              type="button"
              aria-pressed={current.phase === phase}
              onClick={() => choosePhase(phase)}
              className={twMerge(
                "rounded-md px-3 py-1 text-xs font-medium",
                current.phase === phase
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {PHASE_LABELS[phase]}
            </button>
          ))}
        </div>
        <div
          role="timer"
          aria-label={`${PHASE_LABELS[current.phase]}の残り`}
          className={twMerge(
            "text-6xl font-semibold tabular-nums",
            current.phase === "work" ? "text-foreground" : "text-success",
          )}
        >
          {formatRemaining(remaining)}
        </div>
        <div className="h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-muted">
          <div
            className={twMerge("h-full rounded-full", current.phase === "work" ? "bg-brand" : "bg-success")}
            style={{ width: `${Math.min(100, Math.max(0, progress * 100))}%` }}
          />
        </div>
        <div className="flex items-center gap-2">
          {running ? (
            <Button onClick={pausePomodoro}>
              <Pause size={16} />
              止める
            </Button>
          ) : (
            <Button onClick={startPomodoro}>
              <Play size={16} />
              {remaining < total ? "続ける" : "始める"}
            </Button>
          )}
          <Button variant="secondary" onClick={resetPomodoro} title="今の段を初めから">
            <RotateCcw size={16} />
            やり直す
          </Button>
          <Button variant="secondary" onClick={skipPomodoro} title="今の段を終えて次へ（集中を飛ばしたら回数に数えません）">
            <SkipForward size={16} />
            飛ばす
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          今日の集中 <span className="font-semibold text-foreground">{count}</span> 回
          {count > 0 && <span className="ml-1" aria-hidden>{"🍅".repeat(Math.min(count, 12))}</span>}
          ・長い休憩まであと {Math.max(settings.rounds - current.round, 1)} 回
        </p>
      </section>

      {!isTauri() && permission !== "granted" && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          {permission === "default"
            ? "時間が来たときの知らせを出すには、ブラウザの通知を許可してください"
            : "ブラウザの通知が使えないため、時間が来ても知らせは出ません（この画面の時間は進みます）"}
          {permission === "default" && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void requestChimePermission().then((result) => setPermission(result))}
            >
              ブラウザの通知を許可
            </Button>
          )}
        </div>
      )}

      <section>
        <h2 className="text-sm font-semibold">設定</h2>
        <div className="mt-3 flex flex-wrap items-end gap-4">
          {NUMBER_FIELDS.map((field) => (
            <label key={field.key} className="flex flex-col gap-1 text-xs text-muted-foreground">
              {field.label}
              <span className="flex items-center gap-1">
                <Input
                  type="number"
                  min={1}
                  max={field.max}
                  value={settings[field.key]}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    if (Number.isInteger(value) && value >= 1 && value <= field.max) {
                      change({ [field.key]: value });
                    }
                  }}
                  className="w-20"
                />
                {field.unit}
              </span>
            </label>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={settings.sound}
              onChange={(event) => change({ sound: event.target.checked })}
              className="size-4 accent-brand"
            />
            知らせで音を鳴らす
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={settings.autoStart}
              onChange={(event) => change({ autoStart: event.target.checked })}
              className="size-4 accent-brand"
            />
            終わったら次を自分で始める
          </label>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          時間が来たら画面の右下に知らせます。動いている間はヘッダーに残りの時間を出します（押すとこの画面へ）。設定はこの PC だけに残ります
        </p>
      </section>
    </div>
  );
}

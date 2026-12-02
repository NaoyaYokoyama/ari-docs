import { isTauri } from "@tauri-apps/api/core";
import { BellRing, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { twMerge } from "tailwind-merge";

import { useApp } from "@/app/AppContext";
import { requestChimePermission, showChime } from "@/app/chime";
import { type Chime, CHIME_MAX, setPreference, usePreferences } from "@/app/preferences";
import Button from "@/components/common/Button";
import IconButton from "@/components/common/IconButton";
import Input from "@/components/common/Input";
import { errorMessage } from "@/lib/format";

const DAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"];
const WEEKDAYS = [1, 2, 3, 4, 5];

function newChimeId() {
  return `chime-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

// 次の正時（今が 9:20 なら 10:00）
function nextHour() {
  const hour = (new Date().getHours() + 1) % 24;
  return `${String(hour).padStart(2, "0")}:00`;
}

// 時報（FN1003）の設定。時刻ごとに一言・曜日・音・使う／使わないを決める。個人の設定（この PC・preferences.json）に残す
export default function ChimeTool() {
  const { showMessage } = useApp();
  const { chimes } = usePreferences();
  const desktop = isTauri();
  const [permission, setPermission] = useState(() =>
    typeof Notification === "undefined" ? "unsupported" : Notification.permission,
  );

  const save = (next: Chime[]) => setPreference("chimes", next);
  const update = (id: string, changes: Partial<Chime>) =>
    save(chimes.map((chime) => (chime.id === id ? { ...chime, ...changes } : chime)));
  const sorted = [...chimes].sort((a, b) => a.time.localeCompare(b.time));

  const add = () => {
    if (chimes.length >= CHIME_MAX) {
      showMessage("error", `時報は ${CHIME_MAX} 個までです`);
      return;
    }
    save([...chimes, { id: newChimeId(), time: nextHour(), label: "", days: WEEKDAYS, sound: true, enabled: true }]);
  };

  const test = (chime: Chime) =>
    void showChime(chime)
      .then(() => showMessage("info", "知らせを出しました。画面の右下を見てください"))
      .catch((error: unknown) => showMessage("error", errorMessage(error, "知らせを出せませんでした")));

  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs text-muted-foreground">
        {desktop
          ? "ari-works を開いている間、決めた時刻に画面の右下（OS の通知）へ知らせます。ウィンドウを最小化していても出ます。Windows の「集中モード（応答不可）」の間は、OS が知らせを止めます。"
          : "このブラウザで ari-works を開いている間、決めた時刻にブラウザの通知で知らせます。"}
        設定はこの PC だけに残ります。
      </p>
      {!desktop && permission !== "granted" && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          {permission === "unsupported"
            ? "このブラウザは通知を出せません。デスクトップアプリで使ってください"
            : permission === "denied"
              ? "ブラウザの通知が止められています。ブラウザのサイトの設定で通知を許可してください"
              : "知らせを出すには、ブラウザの通知を許可してください"}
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

      {sorted.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
          まだありません。「時刻を足す」で、知らせる時刻を決めます（例: 12:00「昼休み」、17:30「日報を書く」）
        </p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="時報の一覧">
          {sorted.map((chime) => (
            <li
              key={chime.id}
              className={twMerge(
                "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border px-3 py-2",
                !chime.enabled && "opacity-60",
              )}
            >
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={chime.enabled}
                  onChange={(event) => update(chime.id, { enabled: event.target.checked })}
                  aria-label={`${chime.time} の時報を使う`}
                  className="size-4 accent-brand"
                />
                使う
              </label>
              <Input
                type="time"
                value={chime.time}
                onChange={(event) => event.target.value && update(chime.id, { time: event.target.value })}
                aria-label="時刻"
                className="w-28"
              />
              <Input
                value={chime.label}
                maxLength={50}
                onChange={(event) => update(chime.id, { label: event.target.value })}
                placeholder="一言（例: 昼休み）"
                aria-label="一言"
                className="min-w-40 flex-1"
              />
              <div role="group" aria-label="曜日" className="flex gap-0.5">
                {DAY_LABELS.map((label, day) => {
                  const on = chime.days.includes(day);
                  return (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        update(chime.id, {
                          days: on ? chime.days.filter((item) => item !== day) : [...chime.days, day].sort(),
                        })
                      }
                      className={twMerge(
                        "size-7 rounded-md text-xs",
                        on ? "bg-brand font-medium text-white" : "bg-muted text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <label className="flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={chime.sound}
                  onChange={(event) => update(chime.id, { sound: event.target.checked })}
                  className="size-4 accent-brand"
                />
                音を鳴らす
              </label>
              <div className="ml-auto flex items-center gap-1">
                <IconButton label="試しに知らせる" onClick={() => test(chime)}>
                  <BellRing size={16} />
                </IconButton>
                <IconButton
                  label="消す"
                  onClick={() => save(chimes.filter((item) => item.id !== chime.id))}
                  className="hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 size={16} />
                </IconButton>
              </div>
              {chime.days.length === 0 && (
                <p className="w-full text-xs text-warning">曜日を選んでいないので、知らせません</p>
              )}
            </li>
          ))}
        </ul>
      )}

      <div>
        <Button variant="secondary" onClick={add}>
          <Plus size={16} />
          時刻を足す
        </Button>
      </div>
    </div>
  );
}

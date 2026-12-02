import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useState, useSyncExternalStore } from "react";

import { showNotice } from "@/app/chime";
import { getPreferences, type PomodoroSettings } from "@/app/preferences";

// ポモドーロタイマー（FN1004）。集中と休憩を交互に計り、時間が来たら画面の右下（OS の通知）へ知らせる。
// 動いている状態は localStorage に置く（ほかの画面へ移っても・ほかのタブでも同じタイマーを見る。アプリを閉じても終わる時刻は残る）
export type Phase = "work" | "short" | "long";

export type PomodoroState = {
  phase: Phase;
  // 動いているときの終わる時刻（ミリ秒）。止まっているときは null
  endsAt: number | null;
  // 止まっているときの残り（ミリ秒）
  remainingMs: number;
  // 長い休憩までに終えた集中の回数
  round: number;
  // 今日終えた集中の回数
  doneDate: string;
  doneCount: number;
};

export const PHASE_LABELS: Record<Phase, string> = { work: "集中", short: "休憩", long: "長い休憩" };

const STATE_KEY = "pomodoro-state";
const CHECK_MS = 1000;

function today() {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function phaseMs(phase: Phase, settings: PomodoroSettings = getPreferences().pomodoro) {
  const minutes = phase === "work" ? settings.work : phase === "short" ? settings.short : settings.long;
  return minutes * 60 * 1000;
}

function initial(): PomodoroState {
  return { phase: "work", endsAt: null, remainingMs: phaseMs("work"), round: 0, doneDate: today(), doneCount: 0 };
}

function read(): PomodoroState {
  try {
    const value = JSON.parse(localStorage.getItem(STATE_KEY) ?? "null") as Partial<PomodoroState> | null;
    if (value && (value.phase === "work" || value.phase === "short" || value.phase === "long")) {
      return {
        phase: value.phase,
        endsAt: typeof value.endsAt === "number" ? value.endsAt : null,
        remainingMs: typeof value.remainingMs === "number" ? value.remainingMs : phaseMs(value.phase),
        round: typeof value.round === "number" ? value.round : 0,
        doneDate: typeof value.doneDate === "string" ? value.doneDate : today(),
        doneCount: typeof value.doneCount === "number" ? value.doneCount : 0,
      };
    }
  } catch {
    // 読めなければ初めから
  }
  return initial();
}

let state = read();
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function write(next: PomodoroState) {
  state = next;
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(next));
  } catch {
    // 残せなくても、この画面の中では動かす
  }
  emit();
}

// ほかのタブ・ウィンドウで変えたら読み直す
window.addEventListener("storage", (event) => {
  if (event.key === STATE_KEY) {
    state = read();
    emit();
  }
});

// 今日の回数（日が変わったら 0）
export function todayCount(current: PomodoroState) {
  return current.doneDate === today() ? current.doneCount : 0;
}

export function remainingMs(current: PomodoroState, now = Date.now()) {
  return current.endsAt === null ? current.remainingMs : Math.max(0, current.endsAt - now);
}

export function isRunning(current: PomodoroState) {
  return current.endsAt !== null;
}

// 始めた・止めたことがある（ヘッダーに出す）
export function isActive(current: PomodoroState) {
  return isRunning(current) || current.remainingMs !== phaseMs(current.phase);
}

export function startPomodoro() {
  if (!isRunning(state)) {
    write({ ...state, endsAt: Date.now() + state.remainingMs });
  }
}

export function pausePomodoro() {
  if (isRunning(state)) {
    write({ ...state, endsAt: null, remainingMs: remainingMs(state) });
  }
}

// 今の段を初めから（止める）
export function resetPomodoro() {
  write({ ...state, endsAt: null, remainingMs: phaseMs(state.phase) });
}

// 段を選ぶ（止めて、その段の初めにする）
export function choosePhase(phase: Phase) {
  write({ ...state, phase, endsAt: null, remainingMs: phaseMs(phase) });
}

// 次の段。集中を終えたら回数を数え、決めた回数ごとに長い休憩
function nextState(current: PomodoroState, finished: boolean): PomodoroState {
  const settings = getPreferences().pomodoro;
  const date = today();
  let { round, doneCount } = current;
  if (current.doneDate !== date) {
    doneCount = 0;
  }
  let phase: Phase;
  if (current.phase === "work") {
    if (finished) {
      doneCount += 1;
    }
    round += 1;
    phase = round >= settings.rounds ? "long" : "short";
    if (phase === "long") {
      round = 0;
    }
  } else {
    phase = "work";
  }
  const auto = finished && settings.autoStart;
  return {
    phase,
    endsAt: auto ? Date.now() + phaseMs(phase, settings) : null,
    remainingMs: phaseMs(phase, settings),
    round,
    doneDate: date,
    doneCount,
  };
}

// 今の段を飛ばして次へ（集中を飛ばしたら回数に数えない）
export function skipPomodoro() {
  write(nextState(state, false));
}

// 設定の分を変えたとき、まだ始めていない段（止まっていて残りが前の設定の長さのまま）の残りを新しい長さにする
export function applyPomodoroSettings(previous: PomodoroSettings) {
  if (!isRunning(state) && state.remainingMs === phaseMs(state.phase, previous)) {
    write({ ...state, remainingMs: phaseMs(state.phase) });
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePomodoro() {
  return useSyncExternalStore(subscribe, () => state);
}

// 残り（動いている間は 4 分の 1 秒ごとに描き直す）
export function useRemaining(current: PomodoroState) {
  const [now, setNow] = useState(() => Date.now());
  const running = current.endsAt !== null;
  useEffect(() => {
    if (!running) {
      return;
    }
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [running]);
  return remainingMs(current, running ? now : undefined);
}

function noticeText(finished: Phase, next: PomodoroState) {
  const minutes = Math.round(next.remainingMs / 60000);
  return finished === "work"
    ? { title: "集中の時間が終わりました", body: `${PHASE_LABELS[next.phase]}しましょう（${minutes} 分）` }
    : { title: "休憩が終わりました", body: `次の集中を始めましょう（${minutes} 分）` };
}

let checking = false;

// 時間が来たら次の段にして知らせる。デスクトップアプリはアプリで 1 つのタブだけが行う（tabs.rs の is_primary_tab）
async function check() {
  const current = read();
  if (current.endsAt === null || current.endsAt > Date.now() || checking) {
    return;
  }
  checking = true;
  try {
    if (isTauri() && !(await invoke<boolean>("is_primary_tab"))) {
      return;
    }
    // ほかのタブがもう次へ進めていれば何もしない
    const latest = read();
    if (latest.endsAt !== current.endsAt) {
      return;
    }
    const next = nextState(latest, true);
    write(next);
    await showNotice(noticeText(latest.phase, next), getPreferences().pomodoro.sound).catch((error: unknown) =>
      console.error(error),
    );
  } finally {
    checking = false;
  }
}

// ログインしたあとに呼ぶ。止めるための関数を返す
export function startPomodoroWatch() {
  const run = () => void check().catch(console.error);
  run();
  const timer = window.setInterval(run, CHECK_MS);
  return () => window.clearInterval(timer);
}

// 残りを「12:34」にする
export function formatRemaining(ms: number) {
  const total = Math.ceil(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

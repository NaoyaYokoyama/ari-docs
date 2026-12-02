import { invoke, isTauri } from "@tauri-apps/api/core";

import { type Chime, getPreferences } from "@/app/preferences";

// 時報（FN1003）。決めた時刻・曜日に、画面の右下（OS の通知）へ知らせる。音を鳴らすかは時報ごとに決める。
// デスクトップアプリはアプリで 1 つのタブ（tabs.rs の is_primary_tab）だけが出す。ブラウザはブラウザの通知を許可したときだけ
const CHECK_MS = 15 * 1000;
// スリープ・画面を閉じていた間などで気づくのが遅れても、5 分までなら出す（それより前のものは出さない）
const LATE_MINUTES = 5;
const FIRED_KEY = "chime-fired";

function localDate(now: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function minutesOf(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

// 今日もう出したもの（日付・時報・時刻。時刻を変えたらもう一度出す）
function firedKey(chime: Chime, date: string) {
  return `${date} ${chime.id} ${chime.time}`;
}

function readFired(date: string): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(FIRED_KEY) ?? "null") as { date?: string; keys?: unknown } | null;
    return value?.date === date && Array.isArray(value.keys) ? value.keys.filter((key) => typeof key === "string") : [];
  } catch {
    return [];
  }
}

function writeFired(date: string, keys: string[]) {
  try {
    localStorage.setItem(FIRED_KEY, JSON.stringify({ date, keys }));
  } catch {
    // 覚えられなくても知らせは出す（同じ分の間にもう一度出ることがあるだけ）
  }
}

// 今知らせるもの
export function dueChimes(chimes: Chime[], now: Date, fired: string[]) {
  const date = localDate(now);
  const minutes = now.getHours() * 60 + now.getMinutes();
  return chimes.filter((chime) => {
    const at = minutesOf(chime.time);
    return (
      chime.enabled &&
      chime.days.includes(now.getDay()) &&
      at <= minutes &&
      minutes - at < LATE_MINUTES &&
      !fired.includes(firedKey(chime, date))
    );
  });
}

export function chimeText(chime: Pick<Chime, "label" | "time">) {
  return { title: chime.label.trim() || "時報", body: `${chime.time} になりました（ari-works の時報）` };
}

// 知らせる（試しに出すボタンからも呼ぶ）。出せなければ例外（画面に出す文言）
export function showChime(chime: Pick<Chime, "label" | "time" | "sound">) {
  return showNotice(chimeText(chime), chime.sound);
}

// 画面の右下（OS の通知）に知らせる（時報・ポモドーロタイマー）。ブラウザはブラウザの通知を許可したときだけ。
// 出せなければ例外（画面に出す文言）
export async function showNotice(text: { title: string; body: string }, sound: boolean) {
  if (isTauri()) {
    await invoke("notify", { ...text, sound });
    return;
  }
  if (typeof Notification === "undefined") {
    throw new Error("このブラウザは通知を出せません");
  }
  if (Notification.permission !== "granted") {
    throw new Error("ブラウザの通知が許可されていません。「ブラウザの通知を許可」を押してください");
  }
  new Notification(text.title, { body: text.body, silent: !sound });
}

// ブラウザで使うとき、通知を許可してもらう
export async function requestChimePermission() {
  if (typeof Notification === "undefined") {
    return "unsupported";
  }
  return Notification.requestPermission();
}

async function check() {
  const chimes = getPreferences().chimes;
  if (chimes.length === 0) {
    return;
  }
  const now = new Date();
  const date = localDate(now);
  const fired = readFired(date);
  const due = dueChimes(chimes, now, fired);
  if (due.length === 0) {
    return;
  }
  if (isTauri() && !(await invoke<boolean>("is_primary_tab"))) {
    return;
  }
  if (!isTauri() && (typeof Notification === "undefined" || Notification.permission !== "granted")) {
    return;
  }
  // 先に覚えてから出す（ブラウザのほかのタブと重ねて出さないように）
  writeFired(date, [...fired, ...due.map((chime) => firedKey(chime, date))]);
  for (const chime of due) {
    await showChime(chime);
  }
}

// ログインしたあとに呼ぶ。止めるための関数を返す
export function startChime() {
  const run = () => void check().catch(console.error);
  run();
  const timer = window.setInterval(run, CHECK_MS);
  return () => window.clearInterval(timer);
}

import { invoke, isTauri } from "@tauri-apps/api/core";
import { useSyncExternalStore } from "react";

import { personalSettingsChanged } from "@/app/personalSettings";
import { readStorage, writeStorage } from "@/lib/storage";

// 画面の配色。system は OS の設定に合わせる。選んだ値はこのブラウザ（PC）の localStorage に保存する
export type ThemePreference = "system" | "light" | "dark";

const STORAGE_KEY = "theme";
const media = window.matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();

function readPreference(): ThemePreference {
  const value = readStorage(STORAGE_KEY);
  return value === "light" || value === "dark" ? value : "system";
}

let preference = readPreference();

function resolve(value: ThemePreference): "light" | "dark" {
  if (value === "system") {
    return media.matches ? "dark" : "light";
  }
  return value;
}

function apply() {
  const dark = resolve(preference) === "dark";
  document.documentElement.classList.toggle("dark", dark);
  // デスクトップアプリのウィンドウ・新しいタブの下地も同じ色にする（描き終わるまでの暗転を防ぐ。tabs.rs）
  if (isTauri()) {
    void invoke("set_theme_dark", { dark }).catch(console.error);
  }
  listeners.forEach((listener) => listener());
}

media.addEventListener("change", apply);
apply();

export function setThemePreference(value: ThemePreference) {
  preference = value;
  writeStorage(STORAGE_KEY, value === "system" ? null : value);
  personalSettingsChanged();
  apply();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useTheme() {
  const current = useSyncExternalStore(subscribe, () => preference);
  const resolved = useSyncExternalStore(subscribe, () => resolve(preference));
  return {
    preference: current,
    // 実際に表示している配色（Markdown エディタ・mermaid の配色に使う）
    resolved,
    setPreference: setThemePreference,
  };
}

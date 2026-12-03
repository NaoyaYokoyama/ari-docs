import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useSyncExternalStore } from "react";

import { personalSettingsChanged } from "@/app/personalSettings";
import { setThemePreference, type ThemePreference } from "@/app/theme";
import { SEARCH_AREAS, type SearchArea } from "@/lib/searchArea";
import { getShortcutOverrides, replaceShortcutOverrides } from "@/shortcut/shortcut";
import { DEFAULT_VIM_SETTINGS, getVimSettings, replaceVimSettings, type VimSettings } from "@/vim/vimSettings";

// この PC（ブラウザの localStorage）だけに保存する、画面の使い方の設定（FN0701）。
// サーバーには送らないため、PC ごとに変えられる（家と会社で文字の大きさを変える、など）
export type FontSize = "small" | "normal" | "large" | "xlarge";
export type StartPage = "home" | "folder" | "note" | "wiki" | "task" | "tool" | "docs" | "last";
// system は OS の「アニメーションを減らす」（Windows の「アニメーション効果」など）に合わせる
export type ReduceMotion = "system" | "on" | "off";
export type UpdateCheck = "ask" | "on" | "off";
// Note・Wiki の書き方（FN0404-BR11）。visual は見たまま（記号を隠して仕上がりの見た目で書く）、markdown は記号のまま書く
export type EditorStyle = "visual" | "markdown";
// ホームの検索で探す種類（サーバーの back/src/search/kind.rs と同じ名前。FN0201-BR09）
export type SearchType =
  | "excel"
  | "word"
  | "powerpoint"
  | "pdf"
  | "text"
  | "image"
  | "other"
  | "folder"
  | "note"
  | "wiki";

// 時報（FN1003）。決めた時刻・曜日に画面の右下へ知らせる
export type Chime = {
  id: string;
  // HH:MM（24 時間）
  time: string;
  // 知らせの一言（空なら「時報」）
  label: string;
  // 知らせる曜日（0 が日曜。Date.getDay と同じ）
  days: number[];
  // 音を鳴らす
  sound: boolean;
  enabled: boolean;
};

// ポモドーロタイマー（FN1004）。分と回数
export type PomodoroSettings = {
  work: number;
  short: number;
  long: number;
  // 何回の集中ごとに長い休憩にするか
  rounds: number;
  // 終わったら知らせに音を付ける
  sound: boolean;
  // 終わったら次の段を自分で始める
  autoStart: boolean;
};

export const DEFAULT_POMODORO: PomodoroSettings = {
  work: 25,
  short: 5,
  long: 15,
  rounds: 4,
  sound: true,
  autoStart: false,
};

export type Preferences = {
  fontSize: FontSize;
  // 画面の動き（開く・閉じるの動きなど）を止める
  reduceMotion: ReduceMotion;
  // アプリを開いたときに出す画面。last は前回最後に開いていた画面
  startPage: StartPage;
  // Folder で削除する前に確かめる（ゴミ箱に移すだけなので、既定では確かめない）
  confirmDelete: boolean;
  // Folder で「.」で始まる名前（隠しファイル）を表示する
  showHidden: boolean;
  // Folder を開いたときに、一覧の右にプレビュー（選んだファイルの中身）を出す（FN0301-BR31）
  folderPreviewPane: boolean;
  // Note・Wiki の画面のボタンに、マウスを乗せたとき・キーで選んだときに一言の説明を出す
  buttonHints: boolean;
  // ヘッダーの下にお気に入りバーを出す（ブラウザのブックマークバーと同じ。Ctrl+Shift+B。FN0601-BR09）
  favoritesBar: boolean;
  // ホームの検索で探す場所（すべて・Folder・Wiki・Note。FN0201-BR09）
  searchArea: SearchArea;
  // 場所が Folder のときに探すファイルの種類（Note・Wiki は入れない）。空ならすべて
  searchTypes: SearchType[];
  // 場所が Folder のとき、ファイル名・フォルダ名だけで探す（FN0201-BR10）
  searchNameOnly: boolean;
  // 自分の PC の場所で、起動したときに GitHub で新しい版を調べるか（ask はまだ選んでいない。FN0904-BR04）
  updateCheck: UpdateCheck;
  // タスクの期限（今日・期限切れ）を OS の通知で知らせる（デスクトップアプリだけ。FN0602-BR13）
  taskNotify: boolean;
  // タスクの画面に WBS の表示を出す（FN0602-BR14）
  taskWbs: boolean;
  // 見張っている Wiki・フォルダのほかの人の変更を OS の通知で知らせる（デスクトップアプリ・共有サーバーだけ。FN0603）
  watchNotify: boolean;
  // 画面の拡大・縮小（%。デスクトップアプリだけ。Ctrl++・Ctrl+-・Ctrl+0。FN0701-BR17）
  zoom: number;
  // 時報（FN1003）
  chimes: Chime[];
  // ポモドーロタイマー（FN1004）
  pomodoro: PomodoroSettings;
  // Note・Wiki の書き方（FN0404-BR11）
  editorStyle: EditorStyle;
};

export const DEFAULT_PREFERENCES: Preferences = {
  fontSize: "normal",
  reduceMotion: "system",
  startPage: "home",
  confirmDelete: false,
  showHidden: true,
  folderPreviewPane: true,
  buttonHints: true,
  favoritesBar: false,
  searchArea: "all",
  searchTypes: [],
  searchNameOnly: false,
  updateCheck: "ask",
  taskNotify: true,
  taskWbs: true,
  watchNotify: true,
  zoom: 100,
  chimes: [],
  pomodoro: DEFAULT_POMODORO,
  // 初めて使う人は見たまま。前の版から使っている人は read() で markdown にする
  editorStyle: "visual",
};

function sanitizePomodoro(value: unknown): PomodoroSettings {
  const input = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const minutes = (key: "work" | "short" | "long" | "rounds", max: number) => {
    const number = Number(input[key]);
    return Number.isInteger(number) && number >= 1 && number <= max ? number : DEFAULT_POMODORO[key];
  };
  return {
    work: minutes("work", 180),
    short: minutes("short", 60),
    long: minutes("long", 120),
    rounds: minutes("rounds", 12),
    sound: input.sound !== false,
    autoStart: input.autoStart === true,
  };
}

// 時報は 50 個まで
export const CHIME_MAX = 50;
const CHIME_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function sanitizeChimes(value: unknown): Chime[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .filter((item) => typeof item.time === "string" && CHIME_TIME.test(item.time))
    .slice(0, CHIME_MAX)
    .map((item, index) => ({
      id: typeof item.id === "string" && item.id ? item.id : `chime-${index}`,
      time: item.time as string,
      label: typeof item.label === "string" ? item.label.slice(0, 50) : "",
      days: Array.isArray(item.days)
        ? [0, 1, 2, 3, 4, 5, 6].filter((day) => (item.days as unknown[]).includes(day))
        : [1, 2, 3, 4, 5],
      sound: item.sound !== false,
      enabled: item.enabled !== false,
    }));
}

// 拡大・縮小の段階（ブラウザと同じ刻み）
export const ZOOM_LEVELS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200];

export const SEARCH_TYPES: { value: SearchType; label: string; description: string }[] = [
  { value: "excel", label: "Excel・CSV", description: "xlsx・xlsm・xlsb・xls・ods・csv・tsv" },
  { value: "word", label: "Word", description: "docx・docm・doc・rtf・odt" },
  { value: "powerpoint", label: "PowerPoint", description: "pptx・pptm・ppt・odp" },
  { value: "pdf", label: "PDF", description: "pdf" },
  { value: "text", label: "テキスト", description: "txt・md・log・json・コードなど" },
  { value: "image", label: "画像", description: "png・jpg・gif・bmp・webp・svg・tif" },
  { value: "other", label: "その他のファイル", description: "上のどれにも当たらないファイル" },
  { value: "folder", label: "フォルダ", description: "名前で見つかったフォルダ" },
  { value: "note", label: "Note", description: "自分の Note" },
  { value: "wiki", label: "Wiki", description: "全員の Wiki" },
];

// 場所が Folder のときに選べる種類
export const FILE_SEARCH_TYPES = SEARCH_TYPES.filter((type) => type.value !== "note" && type.value !== "wiki");

export const FONT_SIZES: { value: FontSize; label: string; px: number }[] = [
  { value: "small", label: "小", px: 14 },
  { value: "normal", label: "標準", px: 16 },
  { value: "large", label: "大", px: 18 },
  { value: "xlarge", label: "特大", px: 20 },
];

export const REDUCE_MOTIONS: { value: ReduceMotion; label: string }[] = [
  { value: "system", label: "OS に合わせる" },
  { value: "on", label: "減らす" },
  { value: "off", label: "減らさない" },
];

export const START_PAGES: { value: StartPage; label: string; path?: string }[] = [
  { value: "home", label: "Home", path: "/" },
  { value: "folder", label: "Folder", path: "/folder" },
  { value: "note", label: "Note", path: "/note" },
  { value: "wiki", label: "Wiki", path: "/wiki" },
  { value: "task", label: "Task", path: "/task" },
  { value: "tool", label: "Tool", path: "/tool" },
  { value: "docs", label: "Docs", path: "/docs" },
  { value: "last", label: "前回の画面" },
];

const STORAGE_KEY = "preferences";
const LAST_PAGE_KEY = "last-page";
// ほかの画面が自分で覚えている設定（書き出し・読み込みに含める）
const EDITOR_MODE_KEY = "editor-mode";
const CONTENT_SORT_KEY = "content-sort";
const THEME_KEY = "theme";

const listeners = new Set<() => void>();

function read(): Preferences {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (value) {
      return sanitize(JSON.parse(value));
    }
    // 設定を変えたことは無いが、前の版から使っている人（開いた画面・表示を覚えている）は、今までと同じ Markdown のまま
    if (localStorage.getItem(LAST_PAGE_KEY) !== null || localStorage.getItem(EDITOR_MODE_KEY) !== null) {
      return { ...DEFAULT_PREFERENCES, editorStyle: "markdown" };
    }
    // 初めて使う人。次に開いたとき前の版からの人と取り違えないよう、すぐ残す
    localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_PREFERENCES));
  } catch {
    // 読めなければ既定の値
  }
  return DEFAULT_PREFERENCES;
}

// 検索の場所と種類（FN0201-BR09）。知らない種類・重なりは除き、すべて選んでいれば「すべて」（空）と同じ。
// 場所を選ぶ前の版の設定（種類に Note・Wiki も入っていた）は、近い場所に読み替える:
// Note だけ → Note、Wiki だけ → Wiki、ファイルの種類だけ・名前だけで探す → Folder（種類はそのまま）、ほか → すべて
function sanitizeSearch(input: Record<string, unknown>): Pick<Preferences, "searchArea" | "searchTypes" | "searchNameOnly"> {
  const known = SEARCH_TYPES.map((type) => type.value);
  const listed = Array.isArray(input.searchTypes)
    ? known.filter((type) => (input.searchTypes as unknown[]).includes(type))
    : [];
  const nameOnly = input.searchNameOnly === true;
  let area = SEARCH_AREAS.some((item) => item.value === input.searchArea) ? (input.searchArea as SearchArea) : null;
  if (area === null) {
    const files = listed.filter((type) => type !== "note" && type !== "wiki");
    const note = listed.includes("note");
    const wiki = listed.includes("wiki");
    area =
      nameOnly || (files.length > 0 && !note && !wiki)
        ? "folder"
        : note && !wiki && files.length === 0
          ? "note"
          : wiki && !note && files.length === 0
            ? "wiki"
            : "all";
  }
  const types = listed.filter((type) => type !== "note" && type !== "wiki");
  return {
    searchArea: area,
    searchTypes: types.length === FILE_SEARCH_TYPES.length ? [] : types,
    searchNameOnly: nameOnly,
  };
}

// 知らない値・壊れた値は既定の値にする（書き出したファイルを手で直した場合など）
function sanitize(value: unknown): Preferences {
  const input = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const pick = <T>(key: keyof Preferences, allowed: readonly T[]): T =>
    allowed.includes(input[key] as T) ? (input[key] as T) : (DEFAULT_PREFERENCES[key] as T);
  return {
    fontSize: pick("fontSize", FONT_SIZES.map((size) => size.value)),
    // 以前はオン・オフ（true / false）で保存していた
    reduceMotion:
      input.reduceMotion === true
        ? "on"
        : pick("reduceMotion", REDUCE_MOTIONS.map((motion) => motion.value)),
    startPage: pick("startPage", START_PAGES.map((page) => page.value)),
    confirmDelete: pick("confirmDelete", [true, false]),
    showHidden: pick("showHidden", [true, false]),
    folderPreviewPane: pick("folderPreviewPane", [true, false]),
    buttonHints: pick("buttonHints", [true, false]),
    favoritesBar: pick("favoritesBar", [true, false]),
    updateCheck: pick("updateCheck", ["ask", "on", "off"]),
    ...sanitizeSearch(input),
    taskNotify: pick("taskNotify", [true, false]),
    watchNotify: pick("watchNotify", [true, false]),
    taskWbs: pick("taskWbs", [true, false]),
    zoom: pick("zoom", ZOOM_LEVELS),
    chimes: sanitizeChimes(input.chimes),
    pomodoro: sanitizePomodoro(input.pomodoro),
    // 書き方を選ぶ前の版で保存した設定（今まで使っていた人）は Markdown のまま
    editorStyle: input.editorStyle === "visual" ? "visual" : "markdown",
  };
}

let preferences = read();
// デスクトップアプリの画面に当てた倍率（同じなら当て直さない）
let appliedZoom = 100;
const motionMedia = window.matchMedia("(prefers-reduced-motion: reduce)");

function apply() {
  const root = document.documentElement;
  const size = FONT_SIZES.find((item) => item.value === preferences.fontSize) ?? FONT_SIZES[1];
  // Tailwind の大きさは rem なので、根元の文字の大きさを変えると画面全体が大きくなる
  root.style.fontSize = `${size.px}px`;
  // 拡大・縮小は画面全体（文字・画像・アイコン）をそのまま大きくする。ブラウザではブラウザの拡大を使う
  if (isTauri() && preferences.zoom !== appliedZoom) {
    appliedZoom = preferences.zoom;
    getCurrentWebview()
      .setZoom(preferences.zoom / 100)
      .catch((error: unknown) => console.error("拡大できませんでした", error));
  }
  root.classList.toggle(
    "reduce-motion",
    preferences.reduceMotion === "on" ||
      (preferences.reduceMotion === "system" && motionMedia.matches),
  );
  listeners.forEach((listener) => listener());
}

motionMedia.addEventListener("change", apply);
apply();

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // 保存できなくても、開いている間は使う
  }
  personalSettingsChanged();
  apply();
}

export function setPreference<K extends keyof Preferences>(key: K, value: Preferences[K]) {
  preferences = { ...preferences, [key]: value };
  save();
}

// 拡大・縮小を 1 段階変える（1 で拡大、-1 で縮小、0 で 100% に戻す）。変えたあとの倍率を返す
export function stepZoom(direction: 1 | -1 | 0) {
  const index = ZOOM_LEVELS.indexOf(preferences.zoom);
  const next =
    direction === 0
      ? 100
      : ZOOM_LEVELS[Math.min(Math.max(index + direction, 0), ZOOM_LEVELS.length - 1)];
  if (next !== preferences.zoom) {
    setPreference("zoom", next);
  }
  return next;
}

export function getPreferences() {
  return preferences;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePreferences() {
  return useSyncExternalStore(subscribe, () => preferences);
}

function readKey(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeKey(key: string, value: string | null) {
  try {
    if (value === null) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, value);
    }
  } catch {
    // 保存できない環境では何もしない
  }
  personalSettingsChanged();
}

// 「前回の画面」で開ける画面（設定画面も含める。メニューは設定画面の URL の ?section= で覚える）
const LAST_PAGES = [...START_PAGES.flatMap((page) => (page.path ? [page.path] : [])), "/setting"];

// 前回の画面（startPage が last のとき使う）。パスと ?以降を覚える
export function rememberLastPage(pathname: string, search: string) {
  if (LAST_PAGES.includes(pathname)) {
    writeKey(LAST_PAGE_KEY, pathname + (pathname === "/setting" ? search : ""));
  }
}

// 起動したときに開く画面。前回の画面が無いとき・Docs を使わない設定で Docs のときは Home
export function startPath(docsEnabled: boolean) {
  const page = START_PAGES.find((item) => item.value === preferences.startPage);
  const last = readKey(LAST_PAGE_KEY) ?? "";
  const path = page?.path ?? (LAST_PAGES.includes(last.split("?")[0]) ? last : "/");
  return !docsEnabled && path === "/docs" ? "/" : path;
}

// Note・Wiki の表示（編集・分割・プレビュー）。画面でも切り替えるたびに覚える
export type EditorMode = "edit" | "live" | "preview";

export function getEditorMode(): EditorMode {
  const value = readKey(EDITOR_MODE_KEY);
  return value === "edit" || value === "live" ? value : "preview";
}

export function setEditorMode(mode: EditorMode) {
  writeKey(EDITOR_MODE_KEY, mode);
}

// 設定の書き出し・読み込み（別の PC に同じ設定を移す）
type ExportedSettings = {
  app: "ari-works";
  version: 1;
  preferences: Preferences;
  theme: ThemePreference;
  editorMode: EditorMode;
  contentSort: string;
  // Vim モード（FN0702）。無いファイル（以前に書き出したもの）は変えない
  vim?: VimSettings;
  // 変えたショートカットのキー（FN0701-BR16）。無いファイルは変えない
  shortcuts?: Record<string, unknown>;
};

export function exportSettings(theme: ThemePreference): string {
  const data: ExportedSettings = {
    app: "ari-works",
    version: 1,
    preferences,
    theme,
    editorMode: getEditorMode(),
    contentSort: readKey(CONTENT_SORT_KEY) === "title" ? "title" : "updated",
    vim: getVimSettings(),
    shortcuts: getShortcutOverrides(),
  };
  return JSON.stringify(data, null, 2);
}

// 読み込めなければ例外（画面にそのまま出す文言）
export function importSettings(text: string) {
  let data: Partial<ExportedSettings>;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("設定のファイルを読めません（JSON ではありません）");
  }
  if (data?.app !== "ari-works") {
    throw new Error("ari-works の設定のファイルではありません");
  }
  preferences = sanitize(data.preferences);
  save();
  if (data.theme === "light" || data.theme === "dark" || data.theme === "system") {
    setThemePreference(data.theme);
  }
  if (data.editorMode === "edit" || data.editorMode === "live" || data.editorMode === "preview") {
    setEditorMode(data.editorMode);
  }
  writeKey(CONTENT_SORT_KEY, data.contentSort === "title" ? "title" : null);
  if (data.vim) {
    replaceVimSettings(data.vim);
  }
  if (data.shortcuts) {
    replaceShortcutOverrides(data.shortcuts);
  }
}

// この PC の画面の設定をすべて初めの状態に戻す（ログインの情報は消さない）
export function resetSettings() {
  for (const key of [STORAGE_KEY, LAST_PAGE_KEY, EDITOR_MODE_KEY, CONTENT_SORT_KEY, THEME_KEY]) {
    writeKey(key, null);
  }
  preferences = DEFAULT_PREFERENCES;
  apply();
  setThemePreference("system");
  replaceVimSettings(DEFAULT_VIM_SETTINGS);
  replaceShortcutOverrides({});
}

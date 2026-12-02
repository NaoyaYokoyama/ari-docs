import { isTauri } from "@tauri-apps/api/core";
import { Minus, Monitor, Moon, Plus, Sun } from "lucide-react";
import { useState } from "react";
import { twMerge } from "tailwind-merge";

import { useApp } from "@/app/AppContext";
import {
  DEFAULT_PREFERENCES,
  type EditorMode,
  type EditorStyle,
  FONT_SIZES,
  getEditorMode,
  type Preferences,
  REDUCE_MOTIONS,
  setEditorMode,
  setPreference,
  START_PAGES,
  stepZoom,
  usePreferences,
  ZOOM_LEVELS,
} from "@/app/preferences";
import { type ThemePreference, useTheme } from "@/app/theme";
import {
  ResetButton,
  Segmented,
  SettingCard,
  SettingPanel,
  SettingRow,
  Toggle,
} from "@/pages/setting/SettingPanel";
import { SHORTCUT, shortcutLabel } from "@/shortcut/shortcut";

const THEMES: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "ライト", icon: Sun },
  { value: "dark", label: "ダーク", icon: Moon },
  { value: "system", label: "OS に合わせる", icon: Monitor },
];

const EDITOR_MODES: { value: EditorMode; label: string }[] = [
  { value: "preview", label: "プレビュー" },
  { value: "live", label: "分割" },
  { value: "edit", label: "編集" },
];

// Note・Wiki の書き方（FN0404-BR11）
const EDITOR_STYLES: { value: EditorStyle; label: string }[] = [
  { value: "visual", label: "見たまま" },
  { value: "markdown", label: "Markdown" },
];

const PC_ONLY = "この PC だけに保存します（ほかの PC には影響しません）";

function isDefault(preferences: Preferences, keys: (keyof Preferences)[]) {
  return keys.every((key) => preferences[key] === DEFAULT_PREFERENCES[key]);
}

function resetKeys(keys: (keyof Preferences)[]) {
  for (const key of keys) {
    setPreference(key, DEFAULT_PREFERENCES[key]);
  }
}

// 表示（配色・文字の大きさ・動き。FN0701）
export function AppearanceSetting() {
  const { preference, setPreference: setTheme } = useTheme();
  const preferences = usePreferences();
  const keys: (keyof Preferences)[] = ["fontSize", "reduceMotion", "zoom"];
  return (
    <SettingPanel title="表示" description={PC_ONLY} plain>
      <SettingCard title="配色">
        <div role="radiogroup" aria-label="配色" className="grid grid-cols-3 gap-3">
          {THEMES.map((theme) => {
            const Icon = theme.icon;
            const checked = preference === theme.value;
            return (
              <button
                key={theme.value}
                type="button"
                role="radio"
                aria-checked={checked}
                onClick={() => setTheme(theme.value)}
                className={twMerge(
                  "flex flex-col items-center gap-2 rounded-lg border px-3 py-4 text-sm transition-colors",
                  checked
                    ? "border-brand bg-brand/5 font-medium"
                    : "border-border text-muted-foreground hover:bg-accent",
                )}
              >
                <Icon size={20} className={checked ? "text-brand" : undefined} />
                {theme.label}
              </button>
            );
          })}
        </div>
      </SettingCard>

      <SettingCard>
        <SettingRow
          label="文字の大きさ"
          description="画面全体の文字とボタンの大きさを変えます。Note・Wiki の本文も大きくなります"
        >
          <Segmented
            label="文字の大きさ"
            value={preferences.fontSize}
            options={FONT_SIZES}
            onChange={(value) => setPreference("fontSize", value)}
          />
        </SettingRow>
        {isTauri() && (
          <SettingRow
            label="拡大・縮小"
            description="画面全体（文字・画像・アイコン）を大きく・小さくします。画面共有のときなどに。Ctrl++ で拡大、Ctrl+- で縮小、Ctrl+0 で 100% に戻せます"
          >
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="縮小"
                disabled={preferences.zoom === ZOOM_LEVELS[0]}
                onClick={() => stepZoom(-1)}
                className="flex size-8 items-center justify-center rounded-md border border-border hover:bg-accent disabled:opacity-40"
              >
                <Minus size={15} />
              </button>
              <button
                type="button"
                aria-label="100% に戻す"
                title="100% に戻す"
                onClick={() => stepZoom(0)}
                className="h-8 w-16 rounded-md border border-border text-sm tabular-nums hover:bg-accent"
              >
                {preferences.zoom}%
              </button>
              <button
                type="button"
                aria-label="拡大"
                disabled={preferences.zoom === ZOOM_LEVELS[ZOOM_LEVELS.length - 1]}
                onClick={() => stepZoom(1)}
                className="flex size-8 items-center justify-center rounded-md border border-border hover:bg-accent disabled:opacity-40"
              >
                <Plus size={15} />
              </button>
            </div>
          </SettingRow>
        )}
        <SettingRow
          label="画面の動きを減らす"
          description="ダイアログを開くときなどの動きを止めます。動きで酔いやすい方や、動作の遅い PC に。「OS に合わせる」は Windows の「アニメーション効果」などの設定に従います"
        >
          <Segmented
            label="画面の動きを減らす"
            value={preferences.reduceMotion}
            options={REDUCE_MOTIONS}
            onChange={(value) => setPreference("reduceMotion", value)}
          />
        </SettingRow>
      </SettingCard>

      <div className="flex justify-end">
        <ResetButton visible={!isDefault(preferences, keys)} onClick={() => resetKeys(keys)} />
      </div>
    </SettingPanel>
  );
}

// 操作（起動したときの画面・Note・Wiki の表示・Folder の動き。FN0701）
export function BehaviorSetting() {
  const preferences = usePreferences();
  const { user } = useApp();
  // エディタの表示は Note・Wiki の画面でも切り替えるため、開いたときの値を出す
  const [editorMode, setMode] = useState(getEditorMode);
  const keys: (keyof Preferences)[] = [
    "startPage",
    "editorStyle",
    "confirmDelete",
    "showHidden",
    "folderPreviewPane",
    "buttonHints",
    "favoritesBar",
    "taskNotify",
    "taskWbs",
    "watchNotify",
  ];
  return (
    <SettingPanel title="操作" description={PC_ONLY} plain>
      <SettingCard title="全体">
        <SettingRow
          label="起動したときに開く画面"
          description="「前回の画面」は、最後に開いていた画面（Home・Folder・Note・Wiki・Docs・設定）を開きます。URL で画面を指定して開いたときは、その画面を開きます。Docs を使わない設定のときは、Docs の代わりに Home を開きます"
          htmlFor="start-page"
        >
          <select
            id="start-page"
            value={preferences.startPage}
            onChange={(e) => setPreference("startPage", e.target.value as Preferences["startPage"])}
            className="h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
          >
            {START_PAGES.filter(
              (page) => page.value !== "docs" || user?.docsEnabled || preferences.startPage === "docs",
            ).map((page) => (
              <option key={page.value} value={page.value}>
                {page.label}
              </option>
            ))}
          </select>
        </SettingRow>
      </SettingCard>

      <SettingCard title="Note・Wiki">
        <SettingRow
          label="書き方"
          description="「見たまま」は、見出し・太字・表などを仕上がりの見た目のまま書きます（/ で部品、@ でリンク・日付を入れられます）。「Markdown」は # や ** などの記号のまま書きます。どちらで書いても中身は同じ Markdown で、あとから切り替えられます。Vim モードで本文も Vim で編集するときは Vim のエディタになります"
        >
          <Segmented
            label="書き方"
            value={preferences.editorStyle}
            options={EDITOR_STYLES}
            onChange={(value) => setPreference("editorStyle", value)}
          />
        </SettingRow>
        <SettingRow
          label="開いたときの表示"
          description="Note・Wiki の画面で切り替えたときも、最後に選んだものを覚えます"
        >
          <Segmented
            label="開いたときの表示"
            value={editorMode}
            options={EDITOR_MODES}
            onChange={(value) => {
              setMode(value);
              setEditorMode(value);
            }}
          />
        </SettingRow>
        <SettingRow
          label="ボタンの説明を出す"
          description="書式のボタン・表示の切り替え（編集・分割・プレビュー）などにマウスを乗せたとき・キーで選んだときに、何をするボタンかを一言で出します。慣れて邪魔になったらオフに"
          htmlFor="button-hints"
        >
          <Toggle
            id="button-hints"
            label="ボタンの説明を出す"
            checked={preferences.buttonHints}
            onChange={(value) => setPreference("buttonHints", value)}
          />
        </SettingRow>
        <SettingRow
          label="お気に入りバーを出す"
          description={`ヘッダーの下にお気に入りを並べます（ブラウザのブックマークバーと同じ。${shortcutLabel(SHORTCUT.FAVORITES_BAR)} でも出し入れできます）。ドラッグで並べ替え、Folder の行をドラッグして足せます`}
          htmlFor="favorites-bar"
        >
          <Toggle
            id="favorites-bar"
            label="お気に入りバーを出す"
            checked={preferences.favoritesBar}
            onChange={(value) => setPreference("favoritesBar", value)}
          />
        </SettingRow>
      </SettingCard>

      <SettingCard title="Folder">
        <SettingRow
          label="削除の前に確かめる"
          description="削除したものはゴミ箱に移り、あとで元に戻せます。うっかり消すのが心配なときはオンに"
          htmlFor="confirm-delete"
        >
          <Toggle
            id="confirm-delete"
            label="削除の前に確かめる"
            checked={preferences.confirmDelete}
            onChange={(value) => setPreference("confirmDelete", value)}
          />
        </SettingRow>
        <SettingRow
          label="隠しファイルを表示する"
          description="「.」で始まる名前のファイル・フォルダ（.git など）を一覧に出します"
          htmlFor="show-hidden"
        >
          <Toggle
            id="show-hidden"
            label="隠しファイルを表示する"
            checked={preferences.showHidden}
            onChange={(value) => setPreference("showHidden", value)}
          />
        </SettingRow>
        <SettingRow
          label="右にプレビューを出す"
          description="Folder を開いたときに、一覧の右に選んだファイルの中身を出します。Folder の画面の「プレビュー」のボタン（Alt+P）でも出し入れできます（そのときだけ）。画面の幅が狭いときは出しません"
          htmlFor="folder-preview-pane"
        >
          <Toggle
            id="folder-preview-pane"
            label="右にプレビューを出す"
            checked={preferences.folderPreviewPane}
            onChange={(value) => setPreference("folderPreviewPane", value)}
          />
        </SettingRow>
      </SettingCard>

      <SettingCard title="Task">
        <SettingRow
          label="WBS を使う"
          description="タスクの画面の表示に「WBS」（親子で分けた番号付きの木とガントチャート）を出します。使わなければオフに。オフにしても、タスクの親子と開始日は消えません"
          htmlFor="task-wbs"
        >
          <Toggle
            id="task-wbs"
            label="WBS を使う"
            checked={preferences.taskWbs}
            onChange={(value) => setPreference("taskWbs", value)}
          />
        </SettingRow>
        {isTauri() && (
          <SettingRow
            label="期限を通知で知らせる"
            description="アプリを起動したとき（開いたままなら毎朝 8 時すぎ）に、今日が期限のタスクと期限切れのタスクを OS の通知に出します。場所ごとに 1 日 1 回です"
            htmlFor="task-notify"
          >
            <Toggle
              id="task-notify"
              label="期限を通知で知らせる"
              checked={preferences.taskNotify}
              onChange={(value) => setPreference("taskNotify", value)}
            />
          </SettingRow>
        )}
        {isTauri() && user?.mode === "shared" && (
          <SettingRow
            label="見張っているものの変更を通知で知らせる"
            description="見張っている Wiki・フォルダを、ほかの人が変えたときに OS の通知に出します（数分ごとに確かめます）"
            htmlFor="watch-notify"
          >
            <Toggle
              id="watch-notify"
              label="見張っているものの変更を通知で知らせる"
              checked={preferences.watchNotify}
              onChange={(value) => setPreference("watchNotify", value)}
            />
          </SettingRow>
        )}
      </SettingCard>

      <div className="flex justify-end">
        <ResetButton visible={!isDefault(preferences, keys)} onClick={() => resetKeys(keys)} />
      </div>
    </SettingPanel>
  );
}

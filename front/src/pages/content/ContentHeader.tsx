import { CircleCheck, Clock, Eye, EyeOff, FileCode, FileDown, History, LayoutTemplate, Link2, Printer, Save, Star, Trash2 } from "lucide-react";
import type { RefObject } from "react";
import { twMerge } from "tailwind-merge";

import { useApp } from "@/app/AppContext";
import type { EditorMode } from "@/app/preferences";
import ContextMenu from "@/components/common/ContextMenu";
import Hint from "@/components/common/Hint";
import IconButton from "@/components/common/IconButton";
import { formatDateTime, staleDays } from "@/lib/format";
import type { ContentDetail, ContentKind } from "@/pages/content/contentKinds";
import { TEMPLATE_FOLDER } from "@/pages/content/contentTemplates";
import type { ExportMode } from "@/pages/content/useContentExport";
import { SHORTCUT, shortcutLabel } from "@/shortcut/shortcut";

// hint: 一言の説明（設定の「ボタンの説明を出す」）
const MODES: { value: EditorMode; label: string; hint: string }[] = [
  { value: "edit", label: "編集", hint: "本文を広く使って書きます（仕上がりは出しません）" },
  { value: "live", label: "分割", hint: "左で書き、右で仕上がりを見ながら書きます" },
  { value: "preview", label: "プレビュー", hint: "仕上がりだけを読みやすく出します。書き換えはできません（i・F2 で書き始める）" },
];

type Props = {
  kind: ContentKind;
  selected: ContentDetail;
  mode: EditorMode;
  // 見たまま書く（FN0404-BR11）。分割は出さない
  visual: boolean;
  // ほかの人が書いている Wiki（FN0501-BR12）。プレビューだけ
  locked: boolean;
  isDirty: boolean;
  saving: boolean;
  titleRef: RefObject<HTMLInputElement | null>;
  watching: boolean;
  inTemplateFolder: boolean;
  exportMenu: { x: number; y: number } | null;
  onTitleChange: (title: string) => void;
  // タイトルで Enter を押した（本文へ）
  onTitleEnter: () => void;
  onChangeMode: (mode: EditorMode) => void;
  onToggleFavorite: () => void;
  onToggleWatch: () => void;
  onSave: () => void;
  onCopyLink: () => void;
  onHistory: () => void;
  onExportMenu: (position: { x: number; y: number } | null) => void;
  onExport: (mode: ExportMode) => void;
  onExportMarkdown: () => void;
  onRegisterTemplate: () => void;
  onRemove: () => void;
};

// Note・Wiki の画面の上の段（タイトル・保存の状態・表示の切り替え・ボタン）
export default function ContentHeader({
  kind,
  selected,
  mode,
  visual,
  locked,
  isDirty,
  saving,
  titleRef,
  watching,
  inTemplateFolder,
  exportMenu,
  onTitleChange,
  onTitleEnter,
  onChangeMode,
  onToggleFavorite,
  onToggleWatch,
  onSave,
  onCopyLink,
  onHistory,
  onExportMenu,
  onExport,
  onExportMarkdown,
  onRegisterTemplate,
  onRemove,
}: Props) {
  const { user } = useApp();
  return (
    // 狭いとき（Windows で画面の半分に並べたときなど）はボタンを次の行へ回し、タイトルの幅を残す（2026-12-01）
    <div className="flex shrink-0 flex-wrap items-start gap-x-3 gap-y-1 border-b border-border px-5 pt-3 pb-2">
      <div className="min-w-60 flex-1">
        <input
          ref={titleRef}
          value={selected.title}
          // プレビューは読むだけ（本文と同じくタイトルも書けない）。フォーカスは移せるようにする（Alt+K など）
          readOnly={mode === "preview"}
          maxLength={kind.titleMaxLength}
          onChange={(e) => onTitleChange(e.target.value)}
          onKeyDown={(e) => {
            // タイトルで Enter を押したら本文へ
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onTitleEnter();
            }
          }}
          placeholder="タイトル"
          aria-label="タイトル"
          className={twMerge(
            "w-full truncate rounded-md bg-transparent px-1 py-1 text-xl font-semibold outline-none placeholder:text-muted-foreground",
            mode !== "preview" && "hover:bg-accent/50 focus:bg-accent/50",
          )}
        />
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 px-1 text-xs whitespace-nowrap text-muted-foreground">
          {isDirty ? (
            <span className="flex items-center gap-1 text-warning">
              <span className="size-1.5 rounded-full bg-warning" />
              未保存
            </span>
          ) : (
            <span className="flex items-center gap-1">
              <CircleCheck size={13} />
              保存済
            </span>
          )}
          <span>
            更新: {formatDateTime(selected.updatedAt)}
            {selected.updatedBy && `（${selected.updatedBy}）`}
          </span>
          {/* 長く更新していない Wiki（FN0501-BR13） */}
          {kind.kind === "wiki" && staleDays(selected.updatedAt, user?.wikiStaleDays) > 0 && (
            <span
              className="flex items-center gap-1 rounded bg-warning/15 px-1.5 text-amber-700 dark:text-amber-300"
              title="長く更新されていません。内容が今も正しいか見直してください"
            >
              <Clock size={12} />
              古いかも（{staleDays(selected.updatedAt, user?.wikiStaleDays)} 日更新なし）
            </span>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1 pt-1">
        <div role="group" aria-label="表示" className="mr-2 flex rounded-lg bg-muted p-0.5">
          {MODES.filter((item) => !visual || item.value !== "live").map((item) => (
            <Hint
              key={item.value}
              title={item.label}
              text={visual && item.value === "edit" ? "仕上がりの見た目のまま書きます。/ で部品、@ でリンク・日付を入れます" : item.hint}
            >
              <button
                type="button"
                onClick={() => onChangeMode(item.value)}
                aria-pressed={mode === item.value}
                disabled={locked && item.value !== "preview"}
                className={twMerge(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                  mode === item.value
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            </Hint>
          ))}
        </div>

        <IconButton
          label={selected.favoriteId ? "お気に入り解除" : "お気に入り登録"}
          active={!!selected.favoriteId}
          hint={selected.favoriteId ? "お気に入りから外します" : "お気に入りに入れると、ホームの一覧からすぐ開けます"}
          onClick={onToggleFavorite}
        >
          <Star size={17} className={selected.favoriteId ? "fill-warning text-warning" : undefined} />
        </IconButton>
        {/* 見張る（FN0603。共有サーバーの Wiki だけ） */}
        {kind.kind === "wiki" && user?.mode === "shared" && (
          <IconButton
            label={watching ? "見張りをやめる" : "見張る"}
            active={watching}
            hint={watching ? "見張りをやめます" : "ほかの人がこの Wiki を変えたら、ホームと通知で知らせます"}
            onClick={onToggleWatch}
          >
            {watching ? <Eye size={17} className="text-brand" /> : <EyeOff size={17} />}
          </IconButton>
        )}
        <IconButton
          label={`保存（${shortcutLabel(SHORTCUT.SAVE)}）`}
          hint="変更を保存します。保存するたびに版が変更履歴に残ります"
          onClick={onSave}
          disabled={saving}
          className={isDirty ? "text-foreground" : undefined}
        >
          <Save size={17} />
        </IconButton>
        <IconButton
          label="リンクをコピー"
          hint={`ほかの人が ari-works の探して開く（Ctrl+P）に貼ると、この${kind.label}を開けます${
            kind.kind === "note" ? "（Note は自分しか開けません）" : ""
          }`}
          onClick={onCopyLink}
        >
          <Link2 size={17} />
        </IconButton>
        <IconButton label="変更履歴" hint="これまでに保存した版を見て、前の版に戻せます" onClick={onHistory}>
          <History size={17} />
        </IconButton>
        <IconButton
          label="印刷・書き出し"
          hint={`この${kind.label}をブラウザで開いて印刷します（PDF にも保存できます）。HTML・Markdown のファイルでも保存できます`}
          aria-haspopup="menu"
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            onExportMenu({ x: rect.right - 240, y: rect.bottom + 4 });
          }}
        >
          <Printer size={17} />
        </IconButton>
        <ContextMenu
          position={exportMenu}
          onClose={() => onExportMenu(null)}
          items={[
            { label: "ブラウザで開いて印刷（PDF にも保存できます）", icon: Printer, onSelect: () => onExport("print") },
            { label: "HTML のファイルで保存", icon: FileCode, onSelect: () => onExport("save") },
            { label: "Markdown のファイルで保存", icon: FileDown, onSelect: onExportMarkdown },
          ]}
        />
        {!inTemplateFolder && (
          <IconButton
            label="テンプレートとして登録"
            hint={`この${kind.label}の写しを「${TEMPLATE_FOLDER}」フォルダに作り、新しい${kind.label}を作るときに選べるようにします${
              kind.kind === "note" ? "（自分だけ）" : "（全員が使えます）"
            }。{{日付}} と書いた所は作る日の日付になります`}
            onClick={onRegisterTemplate}
          >
            <LayoutTemplate size={17} />
          </IconButton>
        )}
        <IconButton
          label="削除"
          hint={`この${kind.label}を削除します。ゴミ箱は無いので元に戻せません`}
          onClick={onRemove}
          className="hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2 size={17} />
        </IconButton>
      </div>
    </div>
  );
}

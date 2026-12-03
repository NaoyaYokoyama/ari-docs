import MDEditor from "@uiw/react-md-editor";
import { Plus } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { twMerge } from "tailwind-merge";

import { HttpError } from "@/api/client";
import { createContentFolder, moveToContentFolder } from "@/api/contentFolder";
import { deleteFavorite } from "@/api/favorite";
import { useApp } from "@/app/AppContext";
import { type EditorMode, getEditorMode, setEditorMode, usePreferences } from "@/app/preferences";
import { usePageTitle } from "@/app/tabs";
import { useTheme } from "@/app/theme";
import { useCopyAriLink } from "@/app/useAriLink";
import { isWatching, toggleWatch, useWatches } from "@/app/watches";
import Button from "@/components/common/Button";
import EmptyState from "@/components/common/EmptyState";
import Kbd from "@/components/common/Kbd";
import Spinner from "@/components/common/Spinner";
import { type AriLink, parseAriLink } from "@/lib/ariLink";
import { errorMessage, formatDateTime } from "@/lib/format";
import Backlinks from "@/pages/content/Backlinks";
import ContentHeader from "@/pages/content/ContentHeader";
import type { ContentDetail, ContentItem, ContentKind } from "@/pages/content/contentKinds";
import ContentMarkdown, { contentMarkdownOptions, ImageResizeContext } from "@/pages/content/ContentMarkdown";
import ContentSidebar, { type MoveTarget } from "@/pages/content/ContentSidebar";
import { TEMPLATE_FOLDER } from "@/pages/content/contentTemplates";
import { folderPath } from "@/pages/content/contentTree";
import CreateContentDialog from "@/pages/content/CreateContentDialog";
import DiagramGuideDialog from "@/pages/content/DiagramGuideDialog";
import EditingNoticeBar from "@/pages/content/EditingNoticeBar";
import ExportView from "@/pages/content/ExportView";
import FolderNameDialog from "@/pages/content/FolderNameDialog";
import HistoryDialog from "@/pages/content/HistoryDialog";
import { DIAGRAM_GUIDE_EVENT, type MarkdownCommandId } from "@/pages/content/markdown/commands";
import type { MarkdownEditorHandle } from "@/pages/content/markdown/editorHandle";
import { resizeImage } from "@/pages/content/markdown/imageSize";
import MarkdownToolbar from "@/pages/content/MarkdownToolbar";
import MoveDialog from "@/pages/content/MoveDialog";
import { todayNoteId } from "@/pages/content/todayNote";
import { isImageFile, useContentEditor } from "@/pages/content/useContentEditor";
import { useContentExport } from "@/pages/content/useContentExport";
import { useContentFolders } from "@/pages/content/useContentFolders";
import { useEditingNotice } from "@/pages/content/useEditingNotice";
import { rememberOpened, syncRecent } from "@/quickOpen/recent";
import { isShortcut, SHORTCUT, type Shortcut } from "@/shortcut/shortcut";
import { useFocusNavigation } from "@/shortcut/useFocusNavigation";
import { usePageShortcuts } from "@/shortcut/usePageShortcuts";
import type { ContentFolder } from "@/types/contentFolder";
import { useVimHandlers } from "@/vim/vimHandlers";
import { useVimSettings } from "@/vim/vimSettings";

// CodeMirror のエディタ（Vim・見たまま）は使うときだけ読み込む（使わない人の起動を重くしないため）
const VimEditor = lazy(() => import("@/vim/VimEditor"));
const VisualEditor = lazy(() => import("@/pages/content/visual/VisualEditor"));

type Mode = EditorMode;


// 本文の書式のキー（FN0404-BR04）
const FORMAT_SHORTCUTS: [Shortcut, MarkdownCommandId][] = [
  [SHORTCUT.MD_BOLD, "bold"],
  [SHORTCUT.MD_ITALIC, "italic"],
  [SHORTCUT.MD_STRIKE, "strike"],
  [SHORTCUT.MD_CODE, "code"],
  [SHORTCUT.MD_LINK, "link"],
  [SHORTCUT.MD_FORMAT_TABLE, "formatTable"],
];


type Props = {
  kind: ContentKind;
};

// Note・Wiki の画面（一覧 + Markdown エディタ）
export default function ContentPage({ kind }: Props) {
  const location = useLocation();
  const { user, showMessage, showConfirm, isDirty, setIsDirty } = useApp();
  // 変更履歴を開いている（FN0402）
  const [historyOpen, setHistoryOpen] = useState(false);
  // 図の書き方の手引き（FN0404-BR12）
  const [diagramGuideOpen, setDiagramGuideOpen] = useState(false);
  const { resolved: colorMode } = useTheme();
  // Vim モードで「本文も Vim で編集する」なら、本文を Vim のエディタにする（FN0702-BR07）
  const vimSettings = useVimSettings();
  const vimEditor = vimSettings.enabled && vimSettings.editor;
  // 見たまま書く（FN0404-BR11。Vim のエディタを使うときは Vim のエディタ）
  const { editorStyle } = usePreferences();
  const visualEditor = !vimEditor && editorStyle === "visual";
  // プレビューで i を押したとき、分割に切り替えてから挿入モードにする
  const [insertOnOpen, setInsertOnOpen] = useState(false);

  const [items, setItems] = useState<ContentItem[] | null>(null);
  const [selected, setSelected] = useState<ContentDetail | null>(null);
  const [loadingId, setLoadingId] = useState("");
  // 選んだ表示。ほかの人が Wiki を書いている間（ロック）は、読むだけ（プレビュー）にする（下の mode）
  const [chosenMode, setChosenMode] = useState<Mode>(getEditorMode);
  const lockedRef = useRef(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  // フォルダ（FN0403）。新しく作る場所は、クリックしたフォルダか開いているものの入っているフォルダ
  const folders = useContentFolders(kind);
  const [currentFolderId, setCurrentFolderId] = useState("");
  const [createFolderId, setCreateFolderId] = useState("");
  const [folderDialog, setFolderDialog] = useState<
    { mode: "create"; parentId: string } | { mode: "rename"; folder: ContentFolder } | null
  >(null);
  const [moveTarget, setMoveTarget] = useState<MoveTarget | null>(null);

  const sidebarRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  // Vim のエディタ・見たまま書くエディタ（CodeMirror）の書き換えの窓口（VimEditor・VisualEditor が作る）
  const codeMirrorHandleRef = useRef<MarkdownEditorHandle | null>(null);
  const copyAriLink = useCopyAriLink();

  // 本文へ。プレビューには入力欄が無いので、表示の枠にフォーカスする（Vim モードの j・k でスクロールできるように）。
  // 表示を切り替えた直後にも呼ぶので、そのとき見えている入力欄で決める
  const focusEditor = () => {
    const input = [...(editorRef.current?.querySelectorAll<HTMLElement>("textarea, .cm-content") ?? [])].find(
      (element) => element.getClientRects().length > 0 && element.getBoundingClientRect().width > 0,
    );
    (input ?? editorRef.current)?.focus();
  };

  useFocusNavigation({
    left: () => sidebarRef.current?.focus(),
    right: () => titleRef.current?.focus(),
    up: () => titleRef.current?.focus(),
    down: focusEditor,
  });

  const loadItems = useCallback(async () => {
    try {
      setItems(await kind.list());
    } catch (error) {
      console.error(`${kind.label}一覧の取得に失敗しました`, error);
      setItems([]);
      showMessage("error", `${kind.label}一覧の取得に失敗しました`);
    }
  }, [kind, showMessage]);

  const changeMode = (next: Mode) => {
    // ほかの人が書いている Wiki は読むだけ（FN0501-BR12）
    if (lockedRef.current && next !== "preview") {
      showMessage("info", "ほかの人が書いている間は、読むだけです");
      return;
    }
    setChosenMode(next);
    setEditorMode(next);
  };

  // 選択（未保存の変更があれば確認する）
  const select = async (id: string) => {
    if (selected?.id === id) {
      setCurrentFolderId(folders.tree.folderOf.get(id) ?? "");
      return;
    }
    if (isDirty) {
      const confirmed = await showConfirm("未保存の変更があります。破棄して移動しますか？");
      if (!confirmed) {
        return;
      }
    }
    setCurrentFolderId(folders.tree.folderOf.get(id) ?? "");
    // 読み込み中は前のものを隠す（読み込み中に打った文字が黙って消えないように）
    setSelected(null);
    setIsDirty(false);
    setLoadingId(id);
    try {
      setSelected(await kind.get(id));
      setIsDirty(false);
    } catch (error) {
      console.error(`${kind.label}の取得に失敗しました`, error);
      showMessage("error", `${kind.label}の取得に失敗しました`);
    } finally {
      setLoadingId("");
    }
  };

  // 見たまま書くエディタの / のメニューの「図の書き方を見る」（FN0404-BR12）
  useEffect(() => {
    const openGuide = () => setDiagramGuideOpen(true);
    window.addEventListener(DIAGRAM_GUIDE_EVENT, openGuide);
    return () => window.removeEventListener(DIAGRAM_GUIDE_EVENT, openGuide);
  }, []);

  // 初期表示と、ホーム・お気に入りから開いたとき
  useEffect(() => {
    void loadItems();
    void folders.reload();
    const id = location.state?.[kind.stateKey];
    if (id) {
      void select(id);
    }
    // 探して開くの「新しい Note を作る」など（FN0003）。作る画面の入力欄にフォーカスを残す
    if (location.state?.create === true) {
      void openCreate();
    } else {
      requestAnimationFrame(() => sidebarRef.current?.focus());
    }
    // location.key が変わったとき（別の画面から開き直したとき）だけ動かす
  }, [location.key]);

  // 見張っているか（FN0603）
  const watches = useWatches(user?.mode === "shared" && kind.kind === "wiki");
  const watching = !!selected && isWatching(watches, "wiki", selected.id);

  // タブ・ウィンドウの題（FN0301-BR42）
  usePageTitle(selected?.title);

  // 探して開く（FN0003）の「最近開いたもの」に残す。場所は入っているフォルダの名前を "/" でつないだもの
  const placeOf = (id: string) => folderPath(folders.tree, folders.tree.folderOf.get(id) ?? "", "/");
  useEffect(() => {
    if (selected) {
      rememberOpened(user?.userId, {
        kind: kind.kind,
        id: selected.id,
        name: selected.title,
        location: placeOf(selected.id),
        path: "",
      });
    }
  }, [selected?.id]);

  // 一覧とフォルダを読んだら、最近開いたものから消えたものを除き、名前・場所を今のものにする
  useEffect(() => {
    if (items && folders.data) {
      syncRecent(
        user?.userId,
        kind.kind,
        new Map(items.map((item) => [item.id, { name: item.title, location: placeOf(item.id) }])),
      );
    }
  }, [items, folders.tree]);

  // 画面を離れるときは未保存の印を消す（ヘッダーで確認済み）
  useEffect(() => () => setIsDirty(false), [setIsDirty]);

  // アプリ（ウィンドウ）を閉じるときも未保存なら確認する
  useEffect(() => {
    if (!isDirty) {
      return;
    }
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  // 同時編集のお知らせ（Wiki だけ。FN0501-BR11）
  const editingNotice = useEditingNotice(
    // 個人用（ローカルモード）はほかの人がいないので知らせない
    kind.kind === "wiki" && user?.mode === "shared" ? (selected?.id ?? null) : null,
    selected?.updatedAt,
    isDirty,
  );
  // ほかの人が書いている（ロック。FN0501-BR12）。自分が書き始めたあとに分かったときは、保存のときにサーバーが断る
  const locked = !!editingNotice.lockedBy && !isDirty;
  lockedRef.current = locked;
  // 見たまま書くときは、書いている所が仕上がりの見た目なので分割は無い（編集にする）
  const mode: Mode = locked ? "preview" : visualEditor && chosenMode === "live" ? "edit" : chosenMode;

  const edit = (changes: Partial<ContentDetail>) => {
    if (!selected) {
      return;
    }
    setSelected({ ...selected, ...changes });
    setIsDirty(true);
  };

  // 画像の右クリックで大きさを変える（FN0404-BR07）。本文の `|幅` を書き換え、保存すると残る
  const resizeImageTo = (src: string, width: number | null) => {
    if (selected) {
      edit({ content: resizeImage(selected.content, src, width) });
    }
  };

  const create = async (title: string, body: string) => {
    try {
      let created = await kind.create(title);
      // テンプレートの本文を入れる（FN0401-BR16）
      if (body) {
        const saved = await kind.update(created.id, title, body, created.updatedAt);
        created = { ...created, content: body, updatedAt: saved.data.updatedAt };
      }
      // フォルダの中に作るときは、作ってから入れる
      if (createFolderId) {
        try {
          await moveToContentFolder(kind.kind, [], [created.id], createFolderId);
        } catch (error) {
          showMessage("error", errorMessage(error, "フォルダに入れられませんでした（一番上に作りました）"));
        }
        await folders.reload();
      }
      setCurrentFolderId(createFolderId);
      setCreateOpen(false);
      setSelected(created);
      setIsDirty(false);
      showMessage("info", `${kind.label}を作成しました`);
      await loadItems();
      // 作ったらすぐ書けるようにする
      if (chosenMode === "preview") {
        setChosenMode("live");
      }
      requestAnimationFrame(focusEditor);
      return null;
    } catch (error) {
      return errorMessage(error, `${kind.label}の登録に失敗しました`);
    }
  };

  // 今日の Note（タイトルが今日の日付）を開く。無ければ作る
  const openToday = async () => {
    try {
      const id = await todayNoteId();
      await loadItems();
      await select(id);
    } catch (error) {
      showMessage("error", errorMessage(error, "今日の Note を開けませんでした"));
    }
  };

  const openCreate = async (folderId = currentFolderId) => {
    if (isDirty) {
      const confirmed = await showConfirm("未保存の変更があります。破棄して移動しますか？");
      if (!confirmed) {
        return;
      }
      setIsDirty(false);
    }
    setCreateFolderId(folders.tree.folders.has(folderId) ? folderId : "");
    setCreateOpen(true);
  };

  // 保存。開いたあとにほかの人（ほかの PC）が更新していたら、上書きするか確かめる（FN0501-BR10）
  const save = async (force = false) => {
    if (!selected || (saving && !force)) {
      return;
    }
    if (!selected.title.trim()) {
      showMessage("error", "タイトルを入力してください");
      titleRef.current?.focus();
      return;
    }
    setSaving(true);
    let retry = false;
    try {
      const response = await kind.update(
        selected.id,
        selected.title,
        selected.content,
        selected.updatedAt,
        force,
      );
      setIsDirty(false);
      showMessage("info", `${kind.label}を更新しました`);
      setSelected((current) =>
        current?.id === selected.id
          ? {
              ...current,
              updatedAt: response.data.updatedAt,
              updatedBy: current.updatedBy !== undefined ? user?.displayName : undefined,
            }
          : current,
      );
      await loadItems();
    } catch (error) {
      if (error instanceof HttpError && error.status === 409) {
        retry = await showConfirm(error.message);
        if (!retry) {
          showMessage("info", "保存をやめました。変更は残っています（変更履歴で相手の内容も見られます）");
        }
      } else {
        console.error(error);
        showMessage("error", errorMessage(error, `${kind.label}の更新に失敗しました`));
      }
    } finally {
      setSaving(false);
    }
    if (retry) {
      await save(true);
    }
  };


  // 本文の書き換え（書式のボタン・キー・画像・ari:// のリンク。FN0404）
  const { editorHandle, runCommand, insertDiagramCode, addImages, pasteAriLinks } = useContentEditor({
    kind,
    enabled: !!selected && mode !== "preview",
    codeMirrorEditor: vimEditor || visualEditor,
    codeMirrorHandleRef,
    editorRef,
  });

  const remove = async () => {
    if (!selected) {
      return;
    }
    const confirmed = await showConfirm(`${kind.label}「${selected.title}」を削除しますか？`);
    if (!confirmed) {
      return;
    }
    try {
      await kind.remove(selected.id);
      setSelected(null);
      setIsDirty(false);
      showMessage("info", `${kind.label}を削除しました`);
      await Promise.all([loadItems(), folders.reload()]);
      sidebarRef.current?.focus();
    } catch (error) {
      console.error(error);
      showMessage("error", `${kind.label}の削除に失敗しました`);
    }
  };

  // 印刷・書き出し（FN0401-BR18）
  const { exportMenu, setExportMenu, exporting, setExporting, exportReady, exportMarkdown } = useContentExport(kind, selected);

  // 一番上の「テンプレート」フォルダ（FN0401-BR16）と、開いているものがその中にあるか
  const templateFolderId =
    folders.data?.folders.find((folder) => folder.parentId === "" && folder.name === TEMPLATE_FOLDER)?.folderId ?? "";
  const inTemplateFolder =
    !!selected &&
    !!templateFolderId &&
    !!folders.data?.items.some((item) => item.itemId === selected.id && item.folderId === templateFolderId);

  // 開いているものの写しを「テンプレート」フォルダに作る（無ければフォルダも作る。FN0401-BR17）。元はそのまま残す
  const registerTemplate = async () => {
    if (!selected) {
      return;
    }
    if (!selected.title.trim()) {
      showMessage("error", "タイトルを入力してください（テンプレートの名前になります）");
      titleRef.current?.focus();
      return;
    }
    try {
      const folderId =
        templateFolderId || (await createContentFolder(kind.kind, "", TEMPLATE_FOLDER)).data.folderId;
      const copy = await kind.create(selected.title);
      await kind.update(copy.id, selected.title, selected.content, undefined, true);
      await moveToContentFolder(kind.kind, [], [copy.id], folderId);
      await Promise.all([loadItems(), folders.reload()]);
      showMessage(
        "info",
        kind.kind === "note"
          ? `「${TEMPLATE_FOLDER}」フォルダに写しを作りました。新しい Note を作るときに選べます（自分だけ）`
          : `「${TEMPLATE_FOLDER}」フォルダに写しを作りました。新しい Wiki を作るときに、全員が選べます`,
      );
    } catch (error) {
      showMessage("error", errorMessage(error, "テンプレートに登録できませんでした"));
    }
  };

  const toggleFavorite = async () => {
    if (!selected) {
      return;
    }
    try {
      if (selected.favoriteId) {
        await deleteFavorite(selected.favoriteId);
        setSelected({ ...selected, favoriteId: "" });
        showMessage("info", `${kind.label}をお気に入り解除しました`);
      } else {
        const response = await kind.addFavorite(selected.id);
        setSelected({ ...selected, favoriteId: response.data.favoriteId });
        showMessage("info", `${kind.label}をお気に入り登録しました`);
      }
    } catch (error) {
      console.error(error);
      showMessage(
        "error",
        selected.favoriteId
          ? `${kind.label}のお気に入り解除に失敗しました`
          : `${kind.label}のお気に入り登録に失敗しました`,
      );
    }
  };

  // Vim モードの i（FN0702）: プレビューでは書けないので分割に切り替えて書き始める。それ以外は本文へ（VimLayer の既定）
  useVimHandlers({
    // 領域の移動（<C-h> など）: 左は一覧、右・下は本文、上はタイトル（Alt+H/J/K/L と同じ並び。右だけ本文にする）
    paneLeft: () => sidebarRef.current?.focus(),
    paneRight: () => (selected ? focusEditor() : false),
    paneDown: () => (selected ? focusEditor() : false),
    paneUp: () => (selected ? titleRef.current?.focus() : false),
    insert: () => {
      if (!selected || mode !== "preview") {
        return false;
      }
      changeMode("live");
      if (vimEditor) {
        setInsertOnOpen(true);
      } else {
        requestAnimationFrame(() => requestAnimationFrame(focusEditor));
      }
    },
  });

  usePageShortcuts([
    { shortcut: SHORTCUT.SAVE, handler: () => void save(), whileTyping: true, enabled: !createOpen && !historyOpen },
    { shortcut: SHORTCUT.CREATE, handler: () => void openCreate(), whileTyping: true, enabled: !createOpen },
    {
      shortcut: SHORTCUT.RENAME,
      handler: () => {
        // プレビューではタイトルも書けないので、分割に切り替えてから選ぶ（Vim モードの i と同じ）
        if (mode === "preview") {
          changeMode("live");
          requestAnimationFrame(() => {
            titleRef.current?.focus();
            titleRef.current?.select();
          });
          return;
        }
        titleRef.current?.focus();
        titleRef.current?.select();
      },
      whileTyping: true,
      enabled: !!selected && !createOpen,
    },
    { shortcut: SHORTCUT.DELETE, handler: remove, enabled: !!selected && !createOpen },
  ]);

  return (
    <div className="flex h-full min-h-0 overflow-hidden">
      <ContentSidebar
        ref={sidebarRef}
        kind={kind}
        items={items}
        folders={folders}
        selectedId={selected?.id ?? loadingId}
        currentFolderId={currentFolderId}
        onCurrentFolderChange={setCurrentFolderId}
        onSelect={(id) => void select(id)}
        onCreate={(folderId) => void openCreate(folderId)}
        onOpenToday={kind.kind === "note" ? () => void openToday() : undefined}
        onCreateFolder={(parentId) => setFolderDialog({ mode: "create", parentId })}
        onRenameFolder={(folder) => setFolderDialog({ mode: "rename", folder })}
        onMoveRequest={setMoveTarget}
      />

      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        {selected ? (
          <>
            <ContentHeader
              kind={kind}
              selected={selected}
              mode={mode}
              visual={visualEditor}
              locked={locked}
              isDirty={isDirty}
              saving={saving}
              titleRef={titleRef}
              watching={watching}
              inTemplateFolder={inTemplateFolder}
              exportMenu={exportMenu}
              onTitleChange={(title) => edit({ title })}
              onTitleEnter={focusEditor}
              onChangeMode={changeMode}
              onToggleFavorite={() => void toggleFavorite()}
              onToggleWatch={() =>
                void toggleWatch("wiki", selected.id, !watching)
                  .then(() => showMessage("info", watching ? "見張りをやめました" : "この Wiki を見張ります。ほかの人が変えたらホームと通知で知らせます"))
                  .catch((error: unknown) => showMessage("error", errorMessage(error, "見張りを変えられませんでした")))
              }
              onSave={() => void save()}
              onCopyLink={() => void copyAriLink([{ kind: kind.kind, id: selected.id }], selected.title)}
              onHistory={() => setHistoryOpen(true)}
              onExportMenu={setExportMenu}
              onExport={setExporting}
              onExportMarkdown={() => void exportMarkdown()}
              onRegisterTemplate={() => void registerTemplate()}
              onRemove={() => void remove()}
            />
            {exporting && <ExportView content={selected.content} onReady={exportReady} />}
            <EditingNoticeBar notice={editingNotice} isDirty={isDirty} />

            {mode !== "preview" && (
              <MarkdownToolbar
                onCommand={runCommand}
                onImages={(files) => void addImages(files)}
                onDiagramGuide={() => setDiagramGuideOpen(true)}
              />
            )}

            <div
              ref={editorRef}
              // プレビューのときにフォーカスを受け、j・k などのスクロール先にする
              tabIndex={-1}
              className="min-h-0 flex-1 overflow-hidden outline-none"
              data-color-mode={colorMode}
              // Vim モードの i（書き始める）で本文に移る
              data-vim-insert
              // 書式のキー（Ctrl+B など）。本文のエディタより先に受ける
              onKeyDownCapture={(event) => {
                if (mode === "preview" || event.nativeEvent.isComposing || !editorHandle()?.acceptsShortcuts()) {
                  return;
                }
                const found = FORMAT_SHORTCUTS.find(([shortcut]) => isShortcut(event.nativeEvent, shortcut));
                if (found) {
                  event.preventDefault();
                  event.stopPropagation();
                  runCommand(found[1]);
                }
              }}
              // 画像の貼り付け。文字も一緒に入っているとき（Excel のセルの写しなど）は文字を貼る
              onPasteCapture={(event) => {
                // ari-works の中のリンクだけを貼ったとき（1 行に 1 つ）
                const lines = event.clipboardData
                  .getData("text/plain")
                  .split(/\r?\n/)
                  .map((line) => line.trim())
                  .filter(Boolean);
                const links = lines.map(parseAriLink);
                if (mode !== "preview" && lines.length > 0 && links.every((link) => link !== null)) {
                  event.preventDefault();
                  event.stopPropagation();
                  void pasteAriLinks(links as AriLink[]);
                  return;
                }
                const files = [...event.clipboardData.files].filter(isImageFile);
                if (mode === "preview" || files.length === 0 || event.clipboardData.getData("text/plain")) {
                  return;
                }
                event.preventDefault();
                event.stopPropagation();
                void addImages(files, "画像");
              }}
              onDragOverCapture={(event) => {
                if (mode !== "preview" && event.dataTransfer.types.includes("Files")) {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "copy";
                }
              }}
              onDropCapture={(event) => {
                const files = [...event.dataTransfer.files];
                if (mode === "preview" || files.length === 0) {
                  return;
                }
                event.preventDefault();
                event.stopPropagation();
                void addImages(files);
              }}
            >
              <ImageResizeContext.Provider value={resizeImageTo}>
              {vimEditor && mode !== "preview" ? (
                <div className="flex h-full min-h-0">
                  <div className={twMerge("min-w-0 flex-1", mode === "live" && "border-r border-border")}>
                    <Suspense fallback={<Spinner className="h-full" />}>
                      <VimEditor
                        key={selected.id}
                        value={selected.content}
                        onChange={(value) => edit({ content: value })}
                        onSave={() => void save()}
                        onQuit={() => sidebarRef.current?.focus()}
                        colorMode={colorMode}
                        settings={vimSettings}
                        autoInsert={insertOnOpen}
                        onAutoInsert={() => setInsertOnOpen(false)}
                        onHandle={(handle) => {
                          codeMirrorHandleRef.current = handle;
                        }}
                      />
                    </Suspense>
                  </div>
                  {mode === "live" && (
                    <div className="min-w-0 flex-1 overflow-y-auto px-5 py-4">
                      <ContentMarkdown source={selected.content} />
                    </div>
                  )}
                </div>
              ) : visualEditor && mode !== "preview" ? (
                <Suspense fallback={<Spinner className="h-full" />}>
                  <VisualEditor
                    key={selected.id}
                    value={selected.content}
                    onChange={(value) => edit({ content: value })}
                    colorMode={colorMode}
                    onHandle={(handle) => {
                      codeMirrorHandleRef.current = handle;
                    }}
                  />
                </Suspense>
              ) : (
              <MDEditor
                height="100%"
                preview={mode}
                value={selected.content}
                visibleDragbar={false}
                previewOptions={contentMarkdownOptions}
                onChange={(value) => edit({ content: value ?? "" })}
                // 書式のボタンは MarkdownToolbar（Vim のエディタと同じもの）。MDEditor の Ctrl+B なども使わない
                hideToolbar
                commands={[]}
                extraCommands={[]}
              />
              )}
              </ImageResizeContext.Provider>
            </div>
            <Backlinks kind={kind.kind} id={selected.id} />
          </>
        ) : loadingId ? (
          <Spinner className="flex-1" />
        ) : (
          <EmptyState
            icon={kind.icon}
            title={`${kind.label}を選択してください`}
            description={
              <>
                {kind.description}。左の一覧から選ぶか、新しく作成します（
                <Kbd>Ctrl</Kbd>+<Kbd>N</Kbd>）
              </>
            }
            action={
              <Button onClick={() => void openCreate()}>
                <Plus size={16} />
                新しい{kind.label}
              </Button>
            }
            className="flex-1"
          />
        )}
      </main>

      <DiagramGuideDialog
        open={diagramGuideOpen}
        onClose={() => setDiagramGuideOpen(false)}
        onInsert={selected && mode !== "preview" ? insertDiagramCode : null}
      />
      <HistoryDialog
        kind={kind.kind}
        contentId={historyOpen && selected ? selected.id : null}
        onClose={() => setHistoryOpen(false)}
        onLoad={(version) => {
          setHistoryOpen(false);
          edit({ title: version.title, content: version.content });
          showMessage("info", `${formatDateTime(version.savedAt)} の版を読み込みました。保存すると、この版に戻ります`);
        }}
      />

      <CreateContentDialog
        kind={kind}
        open={createOpen}
        place={createFolderId ? folderPath(folders.tree, createFolderId) : ""}
        onClose={() => setCreateOpen(false)}
        onCreate={create}
      />

      <FolderNameDialog
        open={
          folderDialog?.mode === "create"
            ? {
                title: "新しいフォルダ",
                description: folderDialog.parentId
                  ? `「${folderPath(folders.tree, folderDialog.parentId)}」の中に作ります`
                  : `${kind.label}を分けるフォルダを作ります`,
                initial: "",
                submitLabel: "作成",
              }
            : folderDialog?.mode === "rename"
              ? { title: "フォルダの名前の変更", initial: folderDialog.folder.name, submitLabel: "変更" }
              : null
        }
        onClose={() => setFolderDialog(null)}
        onSubmit={async (name) => {
          if (folderDialog?.mode === "create") {
            const result = await folders.create(folderDialog.parentId, name);
            if (!result.error) {
              setFolderDialog(null);
              setCurrentFolderId(result.folderId);
            }
            return result.error;
          }
          if (folderDialog?.mode === "rename") {
            const error = await folders.rename(folderDialog.folder, name);
            if (!error) {
              setFolderDialog(null);
            }
            return error;
          }
          return null;
        }}
      />

      <MoveDialog
        tree={folders.tree}
        target={moveTarget}
        onClose={() => setMoveTarget(null)}
        onMove={(destId) => {
          if (moveTarget) {
            void folders.move(moveTarget.folderIds, moveTarget.itemIds, destId);
          }
          setMoveTarget(null);
        }}
      />
    </div>
  );
}

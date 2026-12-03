import { ChevronRight, Folder, FolderRoot } from "lucide-react";
import { useEffect, useState } from "react";
import { twMerge } from "tailwind-merge";

import Button from "@/components/common/Button";
import Dialog from "@/components/common/Dialog";
import Input from "@/components/common/Input";
import type { ContentKind } from "@/pages/content/contentKinds";
import { type ContentTemplate, contentTemplates, fillTemplate, TEMPLATE_FOLDER } from "@/pages/content/contentTemplates";
import { ancestors, type Tree } from "@/pages/content/contentTree";

type Props = {
  kind: ContentKind;
  open: boolean;
  // フォルダの木（FN0403。Note は自分の、Wiki は全員の）と、はじめに選んでおく作る場所（空なら一番上）
  tree: Tree;
  folderId: string;
  onClose: () => void;
  // 作成に成功したら閉じる。失敗したらエラー文言を返す
  // body はテンプレートの本文（なしなら空。FN0401-BR16）。folderId は作る場所（空なら一番上。FN0401-BR19）
  onCreate: (title: string, body: string, folderId: string) => Promise<string | null>;
};

export default function CreateContentDialog({ kind, open, tree, folderId: initialFolderId, onClose, onCreate }: Props) {
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [templates, setTemplates] = useState<ContentTemplate[]>([]);
  const [template, setTemplate] = useState<ContentTemplate | null>(null);
  // 作る場所。開くたびに、今選んでいるフォルダに戻す（前に選んだ場所は覚えない。FN0401-BR19）
  const [folderId, setFolderId] = useState("");
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    if (open) {
      setFolderId(initialFolderId);
      setPicking(false);
      setTitle("");
      setError("");
      setSaving(false);
      setTemplate(null);
      setTemplates([]);
      // テンプレート（「テンプレート」フォルダ）は開くたびに読み直す
      contentTemplates(kind).then(setTemplates).catch(console.error);
    }
  }, [open, kind, initialFolderId]);

  // テンプレートを選んだら、タイトルが空かテンプレートのタイトルのままなら入れ替える
  const choose = (next: ContentTemplate | null) => {
    const previous = template?.title ? fillTemplate(template.title).slice(0, kind.createMaxLength) : "";
    if (title.trim() === "" || title === previous) {
      setTitle(next?.title ? fillTemplate(next.title).slice(0, kind.createMaxLength) : "");
    }
    setTemplate(next);
  };

  const trimmed = title.trim();

  const submit = async () => {
    if (!trimmed || saving) {
      return;
    }
    setSaving(true);
    const message = await onCreate(trimmed, template ? fillTemplate(template.body) : "", folderId);
    if (message) {
      setError(message);
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      title={`新しい${kind.label}`}
      description={kind.description}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            キャンセル
          </Button>
          <Button disabled={!trimmed || saving} onClick={submit}>
            {saving ? "作成中..." : "作成"}
          </Button>
        </>
      }
    >
      <p className="mb-1.5 text-sm font-medium" id="content-template-label">
        テンプレート
      </p>
      <div role="radiogroup" aria-labelledby="content-template-label" className="mb-1.5 flex flex-wrap gap-1.5">
        {[null, ...templates].map((item) => {
          const checked = (template?.id ?? null) === (item?.id ?? null);
          return (
            <button
              key={item?.id ?? "none"}
              type="button"
              role="radio"
              aria-checked={checked}
              onClick={() => choose(item)}
              className={twMerge(
                "rounded-full border px-3 py-1 text-sm transition outline-none focus-visible:ring-4 focus-visible:ring-ring/20",
                checked ? "border-brand bg-brand/10 text-brand" : "border-border hover:bg-accent",
              )}
            >
              {item ? item.name : "なし"}
            </button>
          );
        })}
      </div>
      <p className="mb-4 text-xs text-muted-foreground">
        一番上の「{TEMPLATE_FOLDER}」フォルダの{kind.label}がテンプレートです
        {kind.kind === "note" ? "（自分だけ）" : "（全員が使えます）"}。要らないものは消せます。{kind.label}を開いた画面の「テンプレートとして登録」でも足せます。
        {"{{日付}}・{{曜日}}・{{時刻}}・{{今週}}"} は作るときに置き換えます
      </p>
      <PlaceField
        tree={tree}
        folderId={folderId}
        picking={picking}
        onPick={() => setPicking((current) => !current)}
        onChoose={(next) => {
          setFolderId(next);
          setPicking(false);
        }}
      />
      <label className="mb-1.5 block text-sm font-medium" htmlFor="content-title">
        タイトル
      </label>
      <Input
        id="content-title"
        autoFocus
        value={title}
        maxLength={kind.createMaxLength}
        onChange={(e) => {
          setTitle(e.target.value);
          setError("");
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void submit();
          }
        }}
        placeholder={`${kind.label}のタイトル`}
        className="w-full"
      />
      <div className="mt-1.5 flex justify-between text-xs">
        <span className="text-destructive">{error}</span>
        <span className="text-muted-foreground">
          {title.length} / {kind.createMaxLength}
        </span>
      </div>
    </Dialog>
  );
}

// 作る場所（FN0401-BR19）。「一番上 › 議事録 › 2026」のように出し、「変更」でフォルダの木から選ぶ
function PlaceField({
  tree,
  folderId,
  picking,
  onPick,
  onChoose,
}: {
  tree: Tree;
  folderId: string;
  picking: boolean;
  onPick: () => void;
  onChoose: (folderId: string) => void;
}) {
  const names = ancestors(tree, folderId)
    .reverse()
    .map((id) => tree.folders.get(id)?.name ?? "");
  return (
    <div className="mb-4">
      <p className="mb-1.5 text-sm font-medium" id="content-place-label">
        作る場所
      </p>
      <div className="flex items-center gap-2">
        <p
          aria-labelledby="content-place-label"
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md border border-border bg-muted/40 px-3 py-1.5 text-sm"
        >
          <Folder size={15} className="shrink-0 text-muted-foreground" />
          <span className="truncate" title={["一番上", ...names].join(" › ")}>
            {["一番上", ...names].join(" › ")}
          </span>
        </p>
        <Button variant="secondary" size="sm" aria-expanded={picking} onClick={onPick}>
          変更
        </Button>
      </div>
      {picking && <PlacePicker key={folderId} tree={tree} initial={folderId} onChoose={onChoose} />}
    </div>
  );
}

// 作る場所を選ぶ一覧。パンくずで上へ戻り、フォルダを押すと中へ入る。「ここに作る」で決める
function PlacePicker({ tree, initial, onChoose }: { tree: Tree; initial: string; onChoose: (folderId: string) => void }) {
  const [current, setCurrent] = useState(initial);
  const crumbs = ancestors(tree, current).reverse();
  const children = tree.childFolders.get(current) ?? [];
  return (
    <div className="mt-2 rounded-md border border-border text-sm">
      <nav aria-label="選んでいる場所" className="flex flex-wrap items-center gap-0.5 border-b border-border px-2 py-1.5 text-xs">
        <button
          type="button"
          className={twMerge("flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-accent", !current && "font-medium")}
          onClick={() => setCurrent("")}
        >
          <FolderRoot size={13} />
          一番上
        </button>
        {crumbs.map((id, index) => (
          <span key={id} className="flex items-center gap-0.5">
            <ChevronRight size={12} className="text-muted-foreground" />
            <button
              type="button"
              className={twMerge("rounded px-1.5 py-0.5 hover:bg-accent", index === crumbs.length - 1 && "font-medium")}
              onClick={() => setCurrent(id)}
            >
              {tree.folders.get(id)?.name}
            </button>
          </span>
        ))}
      </nav>
      <ul aria-label="中のフォルダ" className="max-h-48 overflow-y-auto p-1">
        {children.length === 0 ? (
          <li className="px-2 py-1.5 text-xs text-muted-foreground">中にフォルダはありません</li>
        ) : (
          children.map((folder) => (
            <li key={folder.folderId}>
              <button
                type="button"
                className="flex h-8 w-full items-center gap-2 rounded px-2 text-left hover:bg-accent"
                onClick={() => setCurrent(folder.folderId)}
              >
                <Folder size={15} className="shrink-0 text-muted-foreground" />
                <span className="truncate">{folder.name}</span>
                <ChevronRight size={14} className="ml-auto shrink-0 text-muted-foreground" />
              </button>
            </li>
          ))
        )}
      </ul>
      <div className="flex justify-end border-t border-border px-2 py-1.5">
        <Button size="sm" onClick={() => onChoose(current)}>
          ここに作る
        </Button>
      </div>
    </div>
  );
}

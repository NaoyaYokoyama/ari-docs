import type { ColumnDef } from "@tanstack/react-table";
import { EllipsisVertical, Eye, Lock, Star } from "lucide-react";
import { useMemo } from "react";
import { twMerge } from "tailwind-merge";

import IconButton from "@/components/common/IconButton";
import SelectBox from "@/components/common/SelectBox";
import { fileKind, formatSize } from "@/lib/fileType";
import { timeOf } from "@/lib/format";
import { MAX_PREVIEW_BYTES } from "@/lib/previewFormats";
import { previewKind } from "@/pages/node/FilePreview";
import RenameInput from "@/pages/node/RenameInput";
import type { Node } from "@/types/node";
import { NodeType } from "@/types/nodeType";

type Args = {
  nodes: Node[];
  selected: Set<string>;
  onSelectionChange: (selected: Set<string>) => void;
  // チェックボックスを押したとき（range は Shift。起点からの範囲を足す）
  onToggle: (path: string, range: boolean) => void;
  // 共有モード（更新者の列を出す）
  shared: boolean;
  renamingPath: string;
  onRenameEnd: (node: Node, newName: string | null) => void;
  onPreview: (node: Node) => void;
  onMenu: (position: { x: number; y: number }, node: Node | null) => void;
};

// Folder の一覧（NodeTable）の列。選ぶ・操作・名前・説明・更新者・更新日時・サイズ
export function useNodeColumns({
  nodes,
  selected,
  onSelectionChange,
  onToggle,
  shared,
  renamingPath,
  onRenameEnd,
  onPreview,
  onMenu,
}: Args) {
  return useMemo<ColumnDef<Node>[]>(
    () => [
      // チェックボックスで選ぶ（FN0301-BR37）。キーを押さずに足す・外す。Shift で起点からの範囲を足す
      {
        id: "select",
        size: 36,
        enableSorting: false,
        header: () => {
          const count = nodes.filter((node) => selected.has(node.path)).length;
          const all = nodes.length > 0 && count === nodes.length;
          return (
            <SelectBox
              label={all ? "すべての選択を外す" : "すべて選ぶ"}
              checked={all}
              indeterminate={count > 0 && !all}
              onToggle={() => onSelectionChange(all ? new Set() : new Set(nodes.map((node) => node.path)))}
            />
          );
        },
        cell: ({ row }) => {
          const path = row.original.path;
          return (
            <SelectBox
              label={`「${row.original.name}」を選ぶ`}
              checked={selected.has(path)}
              onToggle={(event) => onToggle(path, event.shiftKey)}
            />
          );
        },
      },
      // 操作のボタンは左端（名前のすぐ横で、幅が広くても目で追いやすい）
      {
        id: "actions",
        header: "",
        size: 40,
        enableSorting: false,
        cell: ({ row }) => (
          <IconButton
            label="操作"
            onClick={(e) => {
              e.stopPropagation();
              if (!selected.has(row.original.path)) {
                onSelectionChange(new Set([row.original.path]));
              }
              const rect = e.currentTarget.getBoundingClientRect();
              onMenu({ x: rect.left, y: rect.bottom + 2 }, row.original);
            }}
            className="opacity-60 group-hover:opacity-100"
          >
            <EllipsisVertical size={16} />
          </IconButton>
        ),
      },
      {
        accessorKey: "name",
        header: "名前",
        // フォルダを先に並べる
        sortingFn: (a, b) => {
          const folderFirst =
            Number(b.original.nodeType === NodeType.Folder) -
            Number(a.original.nodeType === NodeType.Folder);
          return folderFirst || a.original.name.localeCompare(b.original.name, "ja");
        },
        cell: ({ row }) => {
          const node = row.original;
          const folder = node.nodeType === NodeType.Folder;
          const { icon: Icon, className } = fileKind(node.name, folder);
          return (
            <span className="flex min-w-0 items-center gap-2.5">
              <Icon size={17} className={twMerge("shrink-0", className)} />
              {renamingPath === node.path ? (
                <RenameInput node={node} onEnd={(newName) => onRenameEnd(node, newName)} />
              ) : (
                <span className="truncate" title={node.name}>
                  {node.name}
                </span>
              )}
              {node.favoriteId && (
                <Star size={13} className="shrink-0 fill-warning text-warning" aria-label="お気に入り" />
              )}
              {/* ロック（FN0301-BR38）。自分のロックは差し色、ほかの人のロックは注意の色 */}
              {node.lock && (
                <span
                  title={`${node.lock.mine ? "自分" : `${node.lock.userName}さん`}がロック中（${node.lock.expiresAt} まで）`}
                  className={twMerge(
                    "flex shrink-0 items-center gap-0.5 text-xs",
                    node.lock.mine ? "text-brand" : "text-warning",
                  )}
                >
                  <Lock size={13} aria-label="ロック中" />
                  <span className="hidden max-w-24 truncate @xl:inline">
                    {node.lock.mine ? "自分" : node.lock.userName}
                  </span>
                </span>
              )}
              {/* プレビューできるファイルには目の印を出す（Space でプレビューできるものが一目で分かるように。FN0301-BR30） */}
              {!folder && previewKind(node.name) !== "none" && node.size <= MAX_PREVIEW_BYTES && (
                <IconButton
                  label="プレビュー（Space）"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectionChange(new Set([node.path]));
                    onPreview(node);
                  }}
                  className="-ml-1 size-6 shrink-0 text-muted-foreground/70 hover:text-foreground"
                >
                  <Eye size={15} />
                </IconButton>
              )}
            </span>
          );
        },
      },
      // 説明（FN0301-BR33）。詳細の画面で書く
      {
        accessorKey: "description",
        header: "説明",
        size: 180,
        cell: ({ getValue }) => (
          <span className="block truncate text-muted-foreground" title={getValue<string>()}>
            {getValue<string>()}
          </span>
        ),
      },
      ...(shared
        ? ([
            {
              accessorKey: "updatedBy",
              header: "更新者",
              size: 120,
              cell: ({ getValue }) => (
                <span className="block truncate" title={getValue<string>()}>
                  {getValue<string>()}
                </span>
              ),
            },
          ] as ColumnDef<Node>[])
        : []),
      {
        accessorKey: "updatedAt",
        header: "更新日時",
        size: 160,
        sortingFn: (a, b) => timeOf(a.original.updatedAt) - timeOf(b.original.updatedAt),
        cell: ({ getValue }) => (
          <span className="text-muted-foreground tabular-nums">{getValue<string>()}</span>
        ),
      },
      {
        accessorKey: "size",
        header: "サイズ",
        size: 96,
        // フォルダは先（サイズなし）
        sortingFn: (a, b) =>
          (a.original.nodeType === NodeType.Folder ? -1 : a.original.size) -
          (b.original.nodeType === NodeType.Folder ? -1 : b.original.size),
        cell: ({ row }) => (
          <span className="block text-right text-muted-foreground tabular-nums">
            {row.original.nodeType === NodeType.Folder ? "" : formatSize(row.original.size)}
          </span>
        ),
      },
    ],
    [shared, nodes, renamingPath, onRenameEnd, onMenu, onPreview, selected, onSelectionChange, onToggle],
  );

}

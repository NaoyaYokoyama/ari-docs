import type { SearchType } from "@/app/preferences";

// ホームの検索で探す場所（FN0201-BR09）。スマホ用の画面でも使うので、設定（preferences.ts）とは分けて置く
export type SearchArea = "all" | "folder" | "wiki" | "note";

export const SEARCH_AREAS: { value: SearchArea; label: string }[] = [
  { value: "all", label: "すべて" },
  { value: "folder", label: "Folder" },
  { value: "wiki", label: "Wiki" },
  { value: "note", label: "Note" },
];

// 場所が Folder のときに探す種類（ファイルとフォルダ。サーバーの back/src/search/kind.rs と同じ名前）
export const FILE_TYPES: SearchType[] = ["excel", "word", "powerpoint", "pdf", "text", "image", "other", "folder"];

// 場所と種類から、サーバーに送る種類（空ならすべて）。Folder で種類を選んでいなければファイルとフォルダの全部
export function searchTypesFor(area: SearchArea, types: SearchType[]): SearchType[] {
  switch (area) {
    case "wiki":
      return ["wiki"];
    case "note":
      return ["note"];
    case "folder":
      return types.length > 0 ? types : FILE_TYPES;
    default:
      return [];
  }
}

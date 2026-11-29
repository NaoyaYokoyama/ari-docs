import { post } from "@/api/client";

// このページへのリンク（FN0404-BR10。API0415）
export type Backlink = { kind: "note" | "wiki"; id: string; title: string; updatedAt: string };

export function getBacklinks(kind: "note" | "wiki", id: string) {
  return post<Backlink[]>("/api/backlinks", { kind, id });
}

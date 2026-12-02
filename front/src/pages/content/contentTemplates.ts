import { getContentFolders } from "@/api/contentFolder";
import type { ContentKind } from "@/pages/content/contentKinds";

// Note・Wiki のテンプレート（FN0401-BR16）。作るときに選ぶと、タイトルと本文を入れて作る。
// テンプレートは一番上の「テンプレート」フォルダの Note・Wiki。はじめのものはサーバーが最初の 1 回だけ入れる（要らなければ消せる）
export type ContentTemplate = {
  id: string;
  name: string;
  // 作るときのタイトル（{{日付}} などを置き換える。空なら自分で入れる）
  title: string;
  body: string;
};

// このフォルダ（一番上）に入れた Note・Wiki をテンプレートとして出す
export const TEMPLATE_FOLDER = "テンプレート";
// 「テンプレート」フォルダにこのタイトルの Note があれば、今日の Note をそれで作る（FN0401-BR15）
export const TODAY_TEMPLATE = "今日の Note";

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function ymd(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// {{日付}}・{{曜日}}・{{時刻}}・{{今週}}（月曜〜金曜）を置き換える
export function fillTemplate(text: string, now = new Date()) {
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const friday = new Date(monday);
  friday.setDate(monday.getDate() + 4);
  const short = (date: Date) => `${date.getMonth() + 1}/${date.getDate()}`;
  return text
    .replaceAll("{{日付}}", ymd(now))
    .replaceAll("{{曜日}}", WEEKDAYS[now.getDay()])
    .replaceAll("{{時刻}}", `${pad(now.getHours())}:${pad(now.getMinutes())}`)
    .replaceAll("{{今週}}", `${short(monday)}〜${short(friday)}`);
}

// テンプレート（一番上の「テンプレート」フォルダの中の Note・Wiki）。タイトルがテンプレートの名前
export async function contentTemplates(kind: ContentKind): Promise<ContentTemplate[]> {
  const { folders, items } = await getContentFolders(kind.kind);
  const folder = folders.find((item) => item.parentId === "" && item.name === TEMPLATE_FOLDER);
  if (!folder) {
    return [];
  }
  const ids = items.filter((item) => item.folderId === folder.folderId).map((item) => item.itemId);
  const details = await Promise.all(ids.map((id) => kind.get(id)));
  return details
    .map((detail) => ({
      id: detail.id,
      // 名前には {{日付}} などを出さない
      name: detail.title.replace(/\{\{[^}]*\}\}/g, "").trim() || detail.title,
      // タイトルに {{日付}} などがあれば、それをもとにする
      title: detail.title.includes("{{") ? detail.title : "",
      body: detail.content,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "ja"));
}

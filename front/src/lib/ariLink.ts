// ari-works の中のリンク（FN0004）。ファイル・フォルダ・Wiki・Note の場所を、ほかの人へ文字で渡して、
// 探して開く（Ctrl+P）に貼るか、Note・Wiki の本文のリンクを押すと、同じ ari-works の中でそこへ移る。
// PC の絶対パスではなく、folder/ からの相対パス・Wiki と Note の ID で指す（共有サーバーなら誰の PC でも同じ）
//
//   ari://folder/{パス}   フォルダ（中を開く）
//   ari://file/{パス}     ファイル（入っているフォルダを開いて選ぶ）
//   ari://wiki/{wikiId}
//   ari://note/{noteId}   （本人しか開けない）
//   ari://table/{sheetId}           表のページ（FN1101-BR10）
//   ari://table/{sheetId}/{rowId}   表のページの行（開くと行の画面を出す）
//
// パスは読めるように日本語はそのまま書き、空白・括弧など、チャットや Markdown のリンクで切れる文字だけを %xx にする
//
// 末尾の ?server= は作った場所（FN0004-BR07）。共有サーバーはそのサーバーの ID（/api/server-info の serverId）、
// 自分の PC は local。無いもの（前の版で作ったリンク）は今の場所で開く。パスの ? は %3F にするので、最初の ? が区切り

export type AriLink = (
  | { kind: "folder" | "file"; path: string }
  | { kind: "wiki" | "note"; id: string }
  // 表のページ（FN1101-BR10）。row は行（無ければ表のページ）
  | { kind: "table"; id: string; row?: string }
) & {
  // 作った場所（共有サーバーの ID か "local"）。無ければ今の場所
  server?: string;
};

// リンクを作るときに入れる、今の場所（app/useAriLink.ts が起動したときに決める）
let currentServer: string | undefined;

export function setLinkServer(server: string | undefined) {
  currentServer = server;
}

export function getLinkServer() {
  return currentServer;
}

export const ARI_LINK_PREFIX = "ari://";

// %xx にする文字（% 自身・空白・Markdown のリンクや URL の区切りになるもの）
const ESCAPE = /[%\s()[\]<>#?"'`\\]/g;

// encodeURIComponent は ( ) ' を %xx にしないので、ASCII の文字は自分で変える（全角の空白などは encodeURIComponent）
function escapeChar(char: string) {
  const code = char.charCodeAt(0);
  return code < 0x80 ? `%${code.toString(16).toUpperCase().padStart(2, "0")}` : encodeURIComponent(char);
}

function encodePath(path: string) {
  return path
    .split("/")
    .map((segment) => segment.replace(ESCAPE, escapeChar))
    .join("/");
}

// server が無ければ今の場所を入れる
export function toAriLink(link: AriLink) {
  const server = link.server ?? currentServer;
  const query = server ? `?server=${server}` : "";
  if ("path" in link) {
    return `${ARI_LINK_PREFIX}${link.kind}/${encodePath(link.path)}${query}`;
  }
  const row = link.kind === "table" && link.row ? `/${link.row}` : "";
  return `${ARI_LINK_PREFIX}${link.kind}/${link.id}${row}${query}`;
}

// 1 つのリンクだけが書かれていれば、その中身。前後の空白・<> は除く
export function parseAriLink(text: string): AriLink | null {
  const value = text.trim().replace(/^<(.*)>$/, "$1");
  const match = /^ari:\/\/(folder|file|wiki|note|table)\/(.*)$/i.exec(value);
  if (!match || /\s/.test(match[2])) {
    return null;
  }
  const kind = match[1].toLowerCase() as AriLink["kind"];
  const [body, query = ""] = match[2].split(/\?(.*)/s);
  let server: string | undefined;
  if (query) {
    const found = /^server=([A-Za-z0-9_-]{1,64})$/.exec(query);
    if (!found) {
      return null;
    }
    server = found[1];
  }
  let rest: string;
  try {
    rest = decodeURIComponent(body);
  } catch {
    return null;
  }
  if (kind === "folder" || kind === "file") {
    // 前後の / を除く。.. ・絶対パスはサーバーでも 400 にするが、ここでも開かない
    const path = rest.replace(/^\/+|\/+$/g, "");
    if (path.split("/").some((segment) => segment === "..") || (kind === "file" && !path)) {
      return null;
    }
    return { kind, path, server };
  }
  const id = rest.replace(/\/+$/, "");
  if (kind === "table") {
    const [sheet, row, ...extra] = id.split("/");
    const valid = (part: string) => /^[A-Za-z0-9_-]+$/.test(part);
    if (extra.length > 0 || !valid(sheet) || (row !== undefined && !valid(row))) {
      return null;
    }
    return row ? { kind, id: sheet, row, server } : { kind, id: sheet, server };
  }
  return /^[A-Za-z0-9_-]+$/.test(id) ? { kind, id, server } : null;
}

// 画面の中で見せる名前（ノードは最後の名前、Wiki・Note は種類）
export function ariLinkLabel(link: AriLink) {
  if ("path" in link) {
    return link.path.split("/").pop() || "folder";
  }
  if (link.kind === "table") {
    return link.row ? "表のページの行" : "表のページ";
  }
  return link.kind === "wiki" ? "Wiki" : "Note";
}

// そこへ移るときの画面と state（react-router の navigate に渡す）
export function ariLinkTarget(link: AriLink): { path: string; state: Record<string, unknown> } {
  switch (link.kind) {
    case "wiki":
      return { path: "/wiki", state: { wikiId: link.id } };
    case "note":
      return { path: "/note", state: { noteId: link.id } };
    case "table":
      // 表のページは URL で開く。行は開いた後に Table が state から出す
      return { path: `/table?sheet=${encodeURIComponent(link.id)}`, state: link.row ? { rowId: link.row } : {} };
    case "folder":
      return { path: "/folder", state: { nodePath: link.path, nodeAction: "open" } };
    case "file":
      // ファイルは OS のアプリで開かず、入っているフォルダで選ぶ（右のプレビューで中身が見える）
      return { path: "/folder", state: { nodePath: link.path, nodeAction: "select" } };
  }
}

import type { AuditItem } from "@/api/audit";

// 変更の記録（FN0905）の操作の名前（サーバーの back/src/service/audit.rs と同じ名前）
export const AUDIT_ACTIONS: Record<string, string> = {
  "file.create": "作成",
  "file.upload": "アップロード",
  "file.rename": "名前の変更",
  "file.describe": "説明の変更",
  "file.move": "移動",
  "file.copy": "コピー",
  "file.delete": "ゴミ箱へ",
  "file.restore_version": "以前の版に戻す",
  "file.lock": "ロック",
  "file.unlock": "ロックを外す",
  "trash.restore": "ゴミ箱から戻す",
  "trash.delete": "完全に削除",
  "trash.empty": "ゴミ箱を空にする",
  "wiki.create": "Wiki を作成",
  "wiki.update": "Wiki を保存",
  "wiki.delete": "Wiki を削除",
  "wiki.release_lock": "Wiki のロックを外す",
  "user.create": "ユーザーを登録",
  "user.delete": "ユーザーを削除",
  "user.role": "管理者・利用者の切り替え",
  "user.password": "パスワードの再設定",
  "user.permissions": "許可の変更",
  "device.register": "管理者の PC を登録",
  "device.delete": "管理者の PC を外す",
  "settings.server": "サーバーの設定",
  "settings.backup": "バックアップの設定",
  "settings.dictionary": "検索の辞書",
  "settings.exclusion": "全員の検索の対象外",
  "backup.create": "バックアップを作成",
  "backup.delete": "バックアップを削除",
  "backup.restore": "バックアップから復元",
  "login.success": "ログイン",
  "login.failure": "ログインの失敗",
  "server.update": "サーバーの更新",
};

// 絞り込みの種類（操作の頭）
export const AUDIT_GROUPS: { value: string; label: string }[] = [
  { value: "", label: "すべて" },
  { value: "file", label: "ファイル・フォルダ" },
  { value: "trash", label: "ゴミ箱" },
  { value: "wiki", label: "Wiki" },
  { value: "user", label: "ユーザー" },
  { value: "device", label: "管理者の PC" },
  { value: "settings", label: "設定" },
  { value: "backup", label: "バックアップ" },
  { value: "login", label: "ログイン" },
  { value: "server", label: "サーバーの更新" },
];

export function auditActionLabel(action: string) {
  return AUDIT_ACTIONS[action] ?? action;
}

// 対象の見せ方。ファイルは folder/ からのパス、Wiki はタイトル
export function auditTargetLabel(item: AuditItem) {
  if (item.action === "trash.empty") {
    return "";
  }
  if (item.action.startsWith("file.") || item.action.startsWith("trash.")) {
    return item.target ? `folder/${item.target}` : "folder";
  }
  return item.targetName || item.target;
}

// 開ける対象（Folder のその場所・Wiki）。消したもの・ユーザーなどは開かない
export function auditOpenTarget(item: AuditItem): [string, { state: unknown }] | null {
  if (item.action.startsWith("file.") && item.action !== "file.delete") {
    return ["/folder", { state: { nodePath: item.target } }];
  }
  if (item.action === "trash.restore") {
    return ["/folder", { state: { nodePath: item.target } }];
  }
  if (item.action.startsWith("wiki.") && item.action !== "wiki.delete") {
    return ["/wiki", { state: { wikiId: item.target } }];
  }
  return null;
}

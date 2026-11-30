// 変更の記録（監査ログ。FN0905）。共有モードで、だれが・いつ・何を変えたかを audit_log に残す。
// 見るのは管理者だけ（設定の「変更の記録」）。見張り（FN0603）もこの記録から、見張っているものの変更を拾う。
// 記録に失敗しても操作は止めない（エラーのログに出すだけ）。ローカルモード（1 人で使う）は記録しない。
// Note・タスク（本人だけのもの）は記録しない
use rusqlite::Connection;

use crate::config::app::AppMode;
use crate::model::user::User;
use crate::repository::audit_log::{self, NewEntry};
use crate::service::server_settings;

// 操作の名前（画面は front/src/pages/setting/auditActions.ts で日本語にする）
pub const FILE_CREATE: &str = "file.create";
pub const FILE_UPLOAD: &str = "file.upload";
pub const FILE_RENAME: &str = "file.rename";
pub const FILE_DESCRIBE: &str = "file.describe";
pub const FILE_MOVE: &str = "file.move";
pub const FILE_COPY: &str = "file.copy";
pub const FILE_DELETE: &str = "file.delete";
pub const FILE_RESTORE_VERSION: &str = "file.restore_version";
pub const FILE_LOCK: &str = "file.lock";
pub const FILE_UNLOCK: &str = "file.unlock";
pub const TRASH_RESTORE: &str = "trash.restore";
pub const TRASH_DELETE: &str = "trash.delete";
pub const TRASH_EMPTY: &str = "trash.empty";
pub const WIKI_CREATE: &str = "wiki.create";
pub const WIKI_UPDATE: &str = "wiki.update";
pub const WIKI_DELETE: &str = "wiki.delete";
pub const WIKI_RELEASE_LOCK: &str = "wiki.release_lock";
pub const USER_CREATE: &str = "user.create";
pub const USER_DELETE: &str = "user.delete";
pub const USER_ROLE: &str = "user.role";
pub const USER_PASSWORD: &str = "user.password";
pub const USER_PERMISSIONS: &str = "user.permissions";
pub const DEVICE_REGISTER: &str = "device.register";
pub const DEVICE_DELETE: &str = "device.delete";
pub const SETTINGS_SERVER: &str = "settings.server";
pub const SETTINGS_BACKUP: &str = "settings.backup";
pub const SETTINGS_DICTIONARY: &str = "settings.dictionary";
pub const SETTINGS_EXCLUSION: &str = "settings.exclusion";
pub const BACKUP_CREATE: &str = "backup.create";
pub const BACKUP_DELETE: &str = "backup.delete";
pub const BACKUP_RESTORE: &str = "backup.restore";
pub const LOGIN_SUCCESS: &str = "login.success";
pub const LOGIN_FAILURE: &str = "login.failure";
pub const SERVER_UPDATE: &str = "server.update";

// 記録する中身（した人のほか）
#[derive(Default)]
pub struct Change<'a> {
    pub target: &'a str,
    pub target_name: &'a str,
    pub source: &'a str,
    pub detail: &'a str,
}

fn write(conn: &Connection, user_id: &str, user_name: &str, action: &str, change: &Change) {
    let entry = NewEntry {
        user_id,
        user_name,
        action,
        target: change.target,
        target_name: change.target_name,
        source: change.source,
        detail: change.detail,
    };
    if let Err(e) = audit_log::insert(conn, &entry) {
        crate::elog!("audit record error ({action}): {:?}", e);
    }
}

// user がした操作を記録する（共有モードだけ）
pub fn record(conn: &Connection, mode: &AppMode, user: &User, action: &str, change: Change) {
    if mode.is_local() {
        return;
    }
    write(conn, &user.user_id, &user.display_name, action, &change);
}

// ログインの成功・失敗（失敗は打った ID。ユーザーがいなくても残す）。detail は接続元
pub fn record_login(
    conn: &Connection,
    mode: &AppMode,
    user_id: &str,
    user_name: &str,
    ok: bool,
    detail: &str,
) {
    if mode.is_local() {
        return;
    }
    let action = if ok { LOGIN_SUCCESS } else { LOGIN_FAILURE };
    let change = Change {
        detail,
        ..Default::default()
    };
    write(conn, user_id, user_name, action, &change);
}

// 残す日数（サーバーの設定の auditKeepDays）を過ぎたものを消す（毎時 15 分）
pub fn cleanup(conn: &Connection) {
    let days = server_settings::get(conn).audit_keep_days;
    if let Err(e) = audit_log::delete_older_than(conn, days) {
        crate::elog!("audit cleanup error: {:?}", e);
    }
}

// 設定の変わった項目（「sessionDays: 30 → 60」を「、」でつなぐ）。設定の画面の名前と同じ JSON の名前で書く
pub fn changed_fields<T: serde::Serialize>(before: &T, after: &T) -> String {
    let (Ok(serde_json::Value::Object(before)), Ok(serde_json::Value::Object(after))) =
        (serde_json::to_value(before), serde_json::to_value(after))
    else {
        return String::new();
    };
    after
        .iter()
        .filter(|(key, value)| before.get(*key) != Some(value))
        .map(|(key, value)| {
            let old = before
                .get(key)
                .map(|value| value.to_string())
                .unwrap_or_default();
            format!("{key}: {old} → {value}")
        })
        .collect::<Vec<_>>()
        .join("、")
}

// フォルダのパスと、その中（a/b は a/b と a/b/… に合う）
pub fn path_within(path: &str, folder: &str) -> bool {
    folder.is_empty()
        || path == folder
        || path
            .strip_prefix(folder)
            .is_some_and(|rest| rest.starts_with('/'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn changed_settings_are_listed() {
        #[derive(serde::Serialize)]
        struct S {
            a: i64,
            b: bool,
        }
        assert_eq!(
            changed_fields(&S { a: 1, b: true }, &S { a: 2, b: true }),
            "a: 1 → 2"
        );
        assert_eq!(
            changed_fields(&S { a: 1, b: true }, &S { a: 1, b: true }),
            ""
        );
    }

    #[test]
    fn paths_inside_a_folder() {
        assert!(path_within("a/b", "a"));
        assert!(path_within("a", "a"));
        assert!(path_within("x/y", ""));
        assert!(!path_within("ab/c", "a"));
        assert!(!path_within("a", "a/b"));
    }
}

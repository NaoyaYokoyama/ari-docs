// 見張り（FN0603）。見張る Wiki・フォルダの、ほかの人の変更を変更の記録（audit_log。FN0905）から拾う。
// 共有モードだけ（ローカルモードは 1 人なので、ほかの人の変更が無い）
use rusqlite::Connection;

use crate::repository::audit_log::{self, AuditEntry, Filter};
use crate::repository::watch::{self, Watch};
use crate::service::audit::path_within;

// 新しい順に見る記録の数（これより古い変更は出さない。小さな会社で数週間ぶん）
const SCAN: i64 = 5000;

// 見張っているものの変更か（自分のした変更は除く）
pub fn matches(entry: &AuditEntry, watches: &[Watch], user_id: &str) -> bool {
    if entry.user_id == user_id {
        return false;
    }
    watches.iter().any(|watch| match watch.kind.as_str() {
        "wiki" => entry.action.starts_with("wiki.") && entry.target == watch.target,
        "folder" => {
            (entry.action.starts_with("file.") || entry.action.starts_with("trash."))
                && ((!entry.target.is_empty() && path_within(&entry.target, &watch.target))
                    || (!entry.source.is_empty() && path_within(&entry.source, &watch.target)))
        }
        _ => false,
    })
}

pub struct Changes {
    pub items: Vec<AuditEntry>,
    // まだ見ていない数
    pub unread: usize,
    pub seen_id: i64,
}

// 見張っているものの、ほかの人の変更（新しい順に limit 件まで）
pub fn changes(conn: &Connection, user_id: &str, limit: usize) -> rusqlite::Result<Changes> {
    let watches = watch::find_by_user(conn, user_id)?;
    let seen_id = watch::seen_id(conn, user_id)?.unwrap_or(0);
    if watches.is_empty() {
        return Ok(Changes {
            items: Vec::new(),
            unread: 0,
            seen_id,
        });
    }
    let recent = audit_log::find(
        conn,
        &Filter {
            from: "",
            to: "",
            user_id: "",
            group: "",
            text: "",
            before: 0,
            limit: SCAN,
        },
    )?;
    let matched: Vec<AuditEntry> = recent
        .into_iter()
        .filter(|entry| matches(entry, &watches, user_id))
        .collect();
    let unread = matched
        .iter()
        .filter(|entry| entry.log_id > seen_id)
        .count();
    Ok(Changes {
        items: matched.into_iter().take(limit).collect(),
        unread,
        seen_id,
    })
}

// 見張りを付ける・外す。はじめて見張るときは、今までの変更を見たことにする（古い変更を新しいものとして出さない）
pub fn set(
    conn: &Connection,
    user_id: &str,
    kind: &str,
    target: &str,
    on: bool,
) -> rusqlite::Result<()> {
    if on {
        if watch::seen_id(conn, user_id)?.is_none() {
            watch::set_seen(conn, user_id, audit_log::last_id(conn)?)?;
        }
        watch::insert(conn, user_id, kind, target)?;
    } else {
        watch::delete(conn, user_id, kind, target)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(user: &str, action: &str, target: &str, source: &str) -> AuditEntry {
        AuditEntry {
            log_id: 1,
            at: String::new(),
            user_id: user.into(),
            user_name: String::new(),
            action: action.into(),
            target: target.into(),
            target_name: String::new(),
            source: source.into(),
            detail: String::new(),
        }
    }

    #[test]
    fn changes_by_others_inside_watched_things() {
        let watches = vec![
            Watch {
                kind: "wiki".into(),
                target: "wk_1".into(),
            },
            Watch {
                kind: "folder".into(),
                target: "営業部/見積".into(),
            },
        ];
        assert!(matches(
            &entry("b", "wiki.update", "wk_1", ""),
            &watches,
            "a"
        ));
        // 自分の変更は出さない
        assert!(!matches(
            &entry("a", "wiki.update", "wk_1", ""),
            &watches,
            "a"
        ));
        assert!(!matches(
            &entry("b", "wiki.update", "wk_2", ""),
            &watches,
            "a"
        ));
        assert!(matches(
            &entry("b", "file.upload", "営業部/見積/2026", ""),
            &watches,
            "a"
        ));
        // 見張っているフォルダから外へ移した
        assert!(matches(
            &entry("b", "file.move", "総務部/a.xlsx", "営業部/見積/a.xlsx"),
            &watches,
            "a"
        ));
        assert!(!matches(
            &entry("b", "file.create", "営業部/見積り", ""),
            &watches,
            "a"
        ));
        assert!(!matches(
            &entry("b", "user.create", "営業部/見積", ""),
            &watches,
            "a"
        ));
    }
}

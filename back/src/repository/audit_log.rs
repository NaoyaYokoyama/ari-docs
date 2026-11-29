use rusqlite::{Connection, Result, params};

// 変更の記録（FN0905。service/audit.rs）

pub struct AuditEntry {
    pub log_id: i64,
    pub at: String,
    pub user_id: String,
    pub user_name: String,
    pub action: String,
    pub target: String,
    pub target_name: String,
    pub source: String,
    pub detail: String,
}

pub struct NewEntry<'a> {
    pub user_id: &'a str,
    pub user_name: &'a str,
    pub action: &'a str,
    pub target: &'a str,
    pub target_name: &'a str,
    pub source: &'a str,
    pub detail: &'a str,
}

pub fn insert(conn: &Connection, entry: &NewEntry) -> Result<usize> {
    conn.execute(
        "INSERT INTO audit_log (user_id, user_name, action, target, target_name, source, detail)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            entry.user_id,
            entry.user_name,
            entry.action,
            entry.target,
            entry.target_name,
            entry.source,
            entry.detail
        ],
    )
}

// 絞り込み。空の項目は見ない。from・to は UTC の "YYYY-MM-DD HH:MM:SS"（to は含まない）。
// group は操作の頭（file・wiki など）。before が 0 より大きければ、それより前（古い）ものから
pub struct Filter<'a> {
    pub from: &'a str,
    pub to: &'a str,
    pub user_id: &'a str,
    pub group: &'a str,
    pub text: &'a str,
    pub before: i64,
    pub limit: i64,
}

fn entry(row: &rusqlite::Row) -> Result<AuditEntry> {
    Ok(AuditEntry {
        log_id: row.get(0)?,
        at: row.get(1)?,
        user_id: row.get(2)?,
        user_name: row.get(3)?,
        action: row.get(4)?,
        target: row.get(5)?,
        target_name: row.get(6)?,
        source: row.get(7)?,
        detail: row.get(8)?,
    })
}

pub fn find(conn: &Connection, filter: &Filter) -> Result<Vec<AuditEntry>> {
    let mut stmt = conn.prepare(
        "SELECT log_id, at, user_id, user_name, action, target, target_name, source, detail
         FROM audit_log
         WHERE (?1 = '' OR at >= ?1)
           AND (?2 = '' OR at < ?2)
           AND (?3 = '' OR user_id = ?3)
           AND (?4 = '' OR substr(action, 1, length(?4) + 1) = ?4 || '.')
           AND (?5 = ''
                OR target LIKE '%' || ?5 || '%' ESCAPE '\\'
                OR target_name LIKE '%' || ?5 || '%' ESCAPE '\\'
                OR source LIKE '%' || ?5 || '%' ESCAPE '\\'
                OR detail LIKE '%' || ?5 || '%' ESCAPE '\\'
                OR user_name LIKE '%' || ?5 || '%' ESCAPE '\\')
           AND (?6 <= 0 OR log_id < ?6)
         ORDER BY log_id DESC
         LIMIT ?7",
    )?;
    stmt.query_map(
        params![
            filter.from,
            filter.to,
            filter.user_id,
            filter.group,
            super::search::escape_like(filter.text),
            filter.before,
            filter.limit
        ],
        entry,
    )?
    .collect()
}

pub fn last_id(conn: &Connection) -> Result<i64> {
    conn.query_row(
        "SELECT COALESCE(MAX(log_id), 0) FROM audit_log",
        [],
        |row| row.get(0),
    )
}

// 残す日数を過ぎたものを消す
pub fn delete_older_than(conn: &Connection, days: i64) -> Result<usize> {
    conn.execute(
        "DELETE FROM audit_log WHERE at < datetime('now', '-' || ?1 || ' days')",
        params![days],
    )
}

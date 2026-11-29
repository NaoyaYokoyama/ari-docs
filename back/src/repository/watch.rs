use rusqlite::{Connection, OptionalExtension, Result, params};

// 見張り（FN0603）

pub struct Watch {
    pub kind: String,
    pub target: String,
}

pub fn find_by_user(conn: &Connection, user_id: &str) -> Result<Vec<Watch>> {
    let mut stmt = conn.prepare(
        "SELECT kind, target FROM watch WHERE user_id = ?1 ORDER BY created_at DESC, target",
    )?;
    stmt.query_map(params![user_id], |row| {
        Ok(Watch {
            kind: row.get(0)?,
            target: row.get(1)?,
        })
    })?
    .collect()
}

pub fn insert(conn: &Connection, user_id: &str, kind: &str, target: &str) -> Result<usize> {
    conn.execute(
        "INSERT OR IGNORE INTO watch (user_id, kind, target) VALUES (?1, ?2, ?3)",
        params![user_id, kind, target],
    )
}

pub fn delete(conn: &Connection, user_id: &str, kind: &str, target: &str) -> Result<usize> {
    conn.execute(
        "DELETE FROM watch WHERE user_id = ?1 AND kind = ?2 AND target = ?3",
        params![user_id, kind, target],
    )
}

// フォルダを移した・名前を変えたら、そのフォルダと中のフォルダの見張りも移す
pub fn move_paths(conn: &Connection, old: &str, new: &str) -> Result<usize> {
    conn.execute(
        "UPDATE OR IGNORE watch SET target = ?2 || substr(target, length(?1) + 1)
         WHERE kind = 'folder' AND (target = ?1 OR substr(target, 1, length(?1) + 1) = ?1 || '/')",
        params![old, new],
    )
}

pub fn seen_id(conn: &Connection, user_id: &str) -> Result<Option<i64>> {
    conn.query_row(
        "SELECT seen_id FROM watch_seen WHERE user_id = ?1",
        params![user_id],
        |row| row.get(0),
    )
    .optional()
}

pub fn set_seen(conn: &Connection, user_id: &str, seen_id: i64) -> Result<usize> {
    conn.execute(
        "INSERT INTO watch_seen (user_id, seen_id) VALUES (?1, ?2)
         ON CONFLICT(user_id) DO UPDATE SET seen_id = max(seen_id, excluded.seen_id)",
        params![user_id, seen_id],
    )
}

// ユーザーを消したら、その人の見張りも消す
pub fn delete_user(conn: &Connection, user_id: &str) -> Result<()> {
    conn.execute("DELETE FROM watch WHERE user_id = ?1", params![user_id])?;
    conn.execute(
        "DELETE FROM watch_seen WHERE user_id = ?1",
        params![user_id],
    )?;
    Ok(())
}

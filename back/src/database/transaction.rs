use rusqlite::Connection;

// まとめて書き換える（途中で失敗したら、f の中で書き換えたものを全部取り消す）。
// SQLite の SAVEPOINT を使うので、ほかの atomic の中から呼んでもよい（外側が最後にまとめて確定する）。
// 外側に何も無ければ、f が成功したときに確定する
pub fn atomic<T, E>(conn: &Connection, f: impl FnOnce(&Connection) -> Result<T, E>) -> Result<T, E>
where
    E: From<rusqlite::Error>,
{
    // 同じ名前を重ねてよい（RELEASE・ROLLBACK TO は一番新しいものに効く）
    conn.execute_batch("SAVEPOINT ari_atomic")?;
    match f(conn) {
        Ok(value) => {
            if let Err(e) = conn.execute_batch("RELEASE ari_atomic") {
                // 確定できなかった（ほかの書き込みを待ちきれなかったなど）。書きかけを残さない
                let _ = conn.execute_batch("ROLLBACK TO ari_atomic; RELEASE ari_atomic");
                return Err(e.into());
            }
            Ok(value)
        }
        Err(e) => {
            let _ = conn.execute_batch("ROLLBACK TO ari_atomic; RELEASE ari_atomic");
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn connect() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE item (name TEXT PRIMARY KEY)")
            .unwrap();
        conn
    }

    fn names(conn: &Connection) -> Vec<String> {
        let mut stmt = conn.prepare("SELECT name FROM item ORDER BY name").unwrap();
        stmt.query_map([], |row| row.get(0))
            .unwrap()
            .map(|r| r.unwrap())
            .collect()
    }

    #[test]
    fn failure_rolls_back_everything_written_inside() {
        let conn = connect();
        let result: rusqlite::Result<()> = atomic(&conn, |conn| {
            conn.execute("INSERT INTO item VALUES ('a')", [])?;
            // 同じ名前で失敗する
            conn.execute("INSERT INTO item VALUES ('a')", [])?;
            Ok(())
        });
        assert!(result.is_err());
        assert!(names(&conn).is_empty());
        assert!(conn.is_autocommit());
    }

    #[test]
    fn nested_calls_commit_together() {
        let conn = connect();
        atomic(&conn, |conn| -> rusqlite::Result<()> {
            conn.execute("INSERT INTO item VALUES ('a')", [])?;
            atomic(conn, |conn| -> rusqlite::Result<()> {
                conn.execute("INSERT INTO item VALUES ('b')", [])?;
                Ok(())
            })?;
            // 内側だけ失敗したら、内側の分だけ取り消す
            let inner: rusqlite::Result<()> = atomic(conn, |conn| {
                conn.execute("INSERT INTO item VALUES ('c')", [])?;
                conn.execute("INSERT INTO item VALUES ('c')", [])?;
                Ok(())
            });
            assert!(inner.is_err());
            Ok(())
        })
        .unwrap();
        assert_eq!(names(&conn), ["a", "b"]);
        assert!(conn.is_autocommit());
    }
}

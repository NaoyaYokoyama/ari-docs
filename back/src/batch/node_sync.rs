use crate::{
    common::{fs_util::relative_slash_path, id::generate_node_id},
    database::{connection, transaction::atomic},
    repository::node as node_repo,
};
use rusqlite::Connection;
use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

// 1 回の書き込みでまとめる行の数。大きいフォルダでも 1 行ずつ確定せず（遅い）、
// かといって長く書き込みを独り占めしない（画面の操作を待たせない）ように区切る
const CHUNK: usize = 500;

// 全体の同期が動いているか（前の回が終わる前に次の回を始めない）
static RUNNING: AtomicBool = AtomicBool::new(false);

// 動いている印。抜けるとき（エラー・panic でも）に外す
struct Running;

impl Running {
    fn start() -> Option<Self> {
        (!RUNNING.swap(true, Ordering::SeqCst)).then_some(Running)
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        RUNNING.store(false, Ordering::SeqCst);
    }
}

// ノード同期（BAT0301）。folder/ のすべてのファイル・フォルダを node テーブルに合わせる:
// 無いものを登録し、消えたものの行（とお気に入り）を消し、更新日時を記録する。
// ふだんは見張り（node_watch）が変わった所だけを反映するので、これは取りこぼしの補いとして 10 分ごとに動かす。
// 前の回が終わっていなければ何もしない
pub fn execute(folder_root: &str) -> io::Result<()> {
    let Some(_running) = Running::start() else {
        return Ok(());
    };
    let root_path = Path::new(folder_root);
    let conn = connection::connect();
    // 先に今の登録を読んでから走査する。走査の間に見張りが登録したもの（新しく置いたファイル）を、
    // 「走査で見つからなかった＝消えた」と取り違えて消さないように（お気に入りも消えてしまう）
    let registered = node_repo::find_all_modified(&conn).map_err(io::Error::other)?;
    let mut entries = Vec::new();
    scan_directory(root_path, root_path, &mut entries);

    let mut seen = HashSet::with_capacity(entries.len());
    let mut added = 0;
    for chunk in entries.chunks(CHUNK) {
        added += atomic(&conn, |conn| -> rusqlite::Result<usize> {
            let mut added = 0;
            for (relative, modified_at) in chunk {
                match registered.get(relative) {
                    None => {
                        added +=
                            node_repo::create_node(conn, &generate_node_id(), relative)? as usize;
                        node_repo::update_modified_at(conn, relative, *modified_at)?;
                    }
                    Some(saved) if saved != modified_at => {
                        node_repo::update_modified_at(conn, relative, *modified_at)?;
                    }
                    Some(_) => {}
                }
            }
            Ok(added)
        })
        .map_err(io::Error::other)?;
        seen.extend(chunk.iter().map(|(relative, _)| relative.as_str()));
    }

    // 消えたもの（アプリの外で消された・移された）の行とお気に入りを消す。フォルダの中のものも一覧に入っている
    let missing: Vec<String> = registered
        .keys()
        .filter(|path| !seen.contains(path.as_str()))
        .cloned()
        .collect();
    let mut removed = 0;
    for chunk in missing.chunks(CHUNK) {
        removed += node_repo::delete_paths(&conn, chunk).map_err(io::Error::other)?;
    }
    if added > 0 || !missing.is_empty() {
        println!(
            "node_sync: added = {added}, removed = {} ({removed} rows)",
            missing.len()
        );
    }
    Ok(())
}

// 見張りで変わったと分かったパスだけを反映する。あれば登録して更新日時を記録し（フォルダなら中も）、無ければ行を消す
pub fn sync_paths(folder_root: &str, changed: &[PathBuf]) -> io::Result<()> {
    let root_path = Path::new(folder_root);
    let conn = connection::connect();
    let mut present = Vec::new();
    let mut gone = Vec::new();
    for path in changed {
        let Some(relative) = relative_path(root_path, path) else {
            continue;
        };
        match fs::symlink_metadata(path) {
            Ok(metadata) => {
                present.push((relative, modified_at(path)));
                if metadata.is_dir() {
                    scan_directory(root_path, path, &mut present);
                }
            }
            Err(_) => gone.push(relative),
        }
    }
    for chunk in present.chunks(CHUNK) {
        atomic(&conn, |conn| -> rusqlite::Result<()> {
            for (relative, modified_at) in chunk {
                register(conn, relative, *modified_at)?;
            }
            Ok(())
        })
        .map_err(io::Error::other)?;
    }
    for relative in gone {
        node_repo::delete_with_descendants(&conn, &relative).map_err(io::Error::other)?;
    }
    Ok(())
}

fn register(conn: &Connection, relative: &str, modified_at: i64) -> rusqlite::Result<()> {
    if node_repo::find_node_id_by_node_path(conn, relative)?.is_none() {
        node_repo::create_node(conn, &generate_node_id(), relative)?;
    }
    node_repo::update_modified_at(conn, relative, modified_at)?;
    Ok(())
}

// 画面側と合わせてルートからの相対パスにする（ルート自身・ルートの外は None）
fn relative_path(root_path: &Path, path: &Path) -> Option<String> {
    let relative = relative_slash_path(root_path, path)?;
    (!relative.is_empty()).then_some(relative)
}

// 更新日時（UNIX 時間の秒）。読めなければ 0
pub fn modified_at(path: &Path) -> i64 {
    seconds(fs::metadata(path).and_then(|m| m.modified()))
}

fn seconds(time: io::Result<SystemTime>) -> i64 {
    time.ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

// dir の中のファイル・フォルダ（ルートからの相対パスと更新日時）を out に足す。
// 更新日時は一覧を読んだときの情報を使う（Windows はファイルを 1 つずつ開かずに済む。
// シンボリックリンクだけはリンク先を見る）。読めないフォルダは飛ばす（1 つのフォルダのせいで全体の同期が止まらないように）
fn scan_directory(root_path: &Path, dir: &Path, out: &mut Vec<(String, i64)>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let entry_path = entry.path();
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        let modified = if file_type.is_symlink() {
            modified_at(&entry_path)
        } else {
            seconds(entry.metadata().and_then(|m| m.modified()))
        };
        if let Some(relative) = relative_path(root_path, &entry_path) {
            out.push((relative, modified));
        }
        // シンボリックリンクのフォルダはたどらない（ループを防ぐため）
        if file_type.is_dir() {
            scan_directory(root_path, &entry_path, out);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn connect() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        for sql in [
            include_str!("../data/migration/T004_create_node.sql"),
            include_str!("../data/migration/T005_create_favorite.sql"),
            include_str!("../data/migration/T009_create_search_index.sql"),
        ] {
            conn.execute_batch(sql).unwrap();
        }
        conn
    }

    #[test]
    fn scan_lists_files_and_folders_with_relative_paths() {
        let dir = std::env::temp_dir().join(format!("ari-node-sync-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let root = dir.as_path();
        fs::create_dir_all(root.join("a/b")).unwrap();
        fs::write(root.join("a/b/memo.txt"), "x").unwrap();
        fs::write(root.join("top.txt"), "x").unwrap();
        let mut out = Vec::new();
        scan_directory(root, root, &mut out);
        let mut paths: Vec<&str> = out.iter().map(|(path, _)| path.as_str()).collect();
        paths.sort();
        assert_eq!(paths, ["a", "a/b", "a/b/memo.txt", "top.txt"]);
        assert!(out.iter().all(|(_, modified)| *modified > 0));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn deleting_paths_removes_rows_and_favorites_only_for_those_paths() {
        let conn = connect();
        for (id, path) in [("1", "a"), ("2", "a/x.txt"), ("3", "ab.txt")] {
            node_repo::create_node(&conn, id, path).unwrap();
        }
        conn.execute(
            "INSERT INTO favorite (favorite_id, user_id, node_id, note_id, wiki_id) VALUES ('f', 'u', '2', '', '')",
            [],
        )
        .unwrap();
        node_repo::delete_paths(&conn, &["a".to_string(), "a/x.txt".to_string()]).unwrap();
        let left = node_repo::find_all(&conn).unwrap();
        assert_eq!(left, [("3".to_string(), "ab.txt".to_string())]);
        let favorites: i64 = conn
            .query_row("SELECT COUNT(*) FROM favorite", [], |row| row.get(0))
            .unwrap();
        assert_eq!(favorites, 0);
    }
}

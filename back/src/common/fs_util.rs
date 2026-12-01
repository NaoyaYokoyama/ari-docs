use std::fs;
use std::io;
use std::path::Path;

// root からの相対パスを、OS によらず / 区切りの文字にする（node テーブル・画面のパスの形。Windows の Path は \ 区切りになるため）。
// root の外は None、root 自身は空の文字
pub fn relative_slash_path(root: &Path, path: &Path) -> Option<String> {
    let relative = path.strip_prefix(root).ok()?;
    Some(
        relative
            .components()
            .map(|part| part.as_os_str().to_string_lossy())
            .collect::<Vec<_>>()
            .join("/"),
    )
}

// 移す。別のディスク（ドライブ）へは rename できないため、そのときだけコピーしてから消す。
// それ以外の失敗（Windows でほかのアプリが開いている・権限が無いなど）はそのまま返す。
// コピーに切り替えると、消す途中で開いているファイルに当たって止まり、元の一部だけが消えるため（2026-12-01）
pub fn move_path(from: &Path, to: &Path) -> io::Result<()> {
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent)?;
    }
    match fs::rename(from, to) {
        Ok(()) => Ok(()),
        Err(e) if crosses_devices(&e) => copy_then_remove(from, to),
        Err(e) => Err(e),
    }
}

// 別のディスクへの rename の失敗か（Windows は ERROR_NOT_SAME_DEVICE = 17、Unix は EXDEV = 18）
fn crosses_devices(e: &io::Error) -> bool {
    e.kind() == io::ErrorKind::CrossesDevices
        || e.raw_os_error() == Some(if cfg!(windows) { 17 } else { 18 })
}

// コピーしてから元を消す。消す途中で失敗したら（元の一部が消えている）、消えたものをコピーから戻し、
// コピーを消して、元をそのままにする
fn copy_then_remove(from: &Path, to: &Path) -> io::Result<()> {
    if let Err(e) = copy_recursive(from, to) {
        let _ = remove_path(to);
        return Err(e);
    }
    match remove_path(from) {
        Ok(()) => Ok(()),
        Err(e) => {
            if let Err(back) = restore_missing(to, from) {
                crate::elog!("move_path restore error: {:?} ({})", back, from.display());
                // 戻せなかったものがあるので、コピーは消さずに残す
                return Err(e);
            }
            let _ = remove_path(to);
            Err(e)
        }
    }
}

// copy にあって original に無いもの（消えてしまったもの）を戻す
fn restore_missing(copy: &Path, original: &Path) -> io::Result<()> {
    if !original.exists() {
        return copy_recursive(copy, original);
    }
    if copy.is_dir() {
        for entry in fs::read_dir(copy)? {
            let entry = entry?;
            restore_missing(&entry.path(), &original.join(entry.file_name()))?;
        }
    }
    Ok(())
}

// Windows で、ほかのアプリがファイルを開いているために操作できなかったか
// （ERROR_SHARING_VIOLATION = 32、ERROR_LOCK_VIOLATION = 33）
pub fn is_in_use(e: &io::Error) -> bool {
    cfg!(windows) && matches!(e.raw_os_error(), Some(32 | 33))
}

pub fn copy_recursive(from: &Path, to: &Path) -> io::Result<()> {
    if from.is_dir() {
        fs::create_dir(to)?;
        for entry in fs::read_dir(from)? {
            let entry = entry?;
            copy_recursive(&entry.path(), &to.join(entry.file_name()))?;
        }
        Ok(())
    } else {
        fs::copy(from, to).map(|_| ())
    }
}

pub fn remove_path(path: &Path) -> io::Result<()> {
    if path.is_dir() {
        fs::remove_dir_all(path)
    } else {
        fs::remove_file(path)
    }
}

// サイズ（バイト）。フォルダは中のファイルの合計
pub fn size_of(path: &Path) -> u64 {
    if path.is_dir() {
        fs::read_dir(path)
            .map(|entries| entries.flatten().map(|entry| size_of(&entry.path())).sum())
            .unwrap_or(0)
    } else {
        fs::metadata(path).map(|m| m.len()).unwrap_or(0)
    }
}

// "memo.txt" -> ("memo", ".txt")。先頭の . だけのもの（.gitignore）と拡張子の無いものはそのまま
pub fn split_extension(name: &str) -> (&str, &str) {
    match name.rfind('.') {
        Some(index) if index > 0 => (&name[..index], &name[index..]),
        _ => (name, ""),
    }
}

// dir に同じ名前があれば "memo (2).txt" … にする（Windows のエクスプローラーと同じ付け方）
pub fn unique_name(dir: &Path, name: &str) -> String {
    if !dir.join(name).exists() {
        return name.to_string();
    }
    let (stem, ext) = split_extension(name);
    (2..)
        .map(|n| format!("{stem} ({n}){ext}"))
        .find(|candidate| !dir.join(candidate).exists())
        .unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;

    // node テーブルのパスは OS によらず / 区切り（Windows の Path::join は \ で区切るため）
    #[test]
    fn relative_slash_path_uses_slash() {
        let root = Path::new("root");
        let path = root.join("a").join("b").join("メモ.txt");
        assert_eq!(
            relative_slash_path(root, &path).as_deref(),
            Some("a/b/メモ.txt")
        );
        assert_eq!(relative_slash_path(root, root).as_deref(), Some(""));
        assert_eq!(relative_slash_path(root, Path::new("other/a")), None);
    }

    #[test]
    fn unique_name_and_size() {
        let dir = std::env::temp_dir().join(format!("ari-fsutil-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("a")).unwrap();
        fs::write(dir.join("a/x.txt"), "12345").unwrap();
        fs::write(dir.join("memo.txt"), "1").unwrap();
        assert_eq!(unique_name(&dir, "new.txt"), "new.txt");
        assert_eq!(unique_name(&dir, "memo.txt"), "memo (2).txt");
        assert_eq!(size_of(&dir), 6);
        move_path(&dir.join("a"), &dir.join("b/c")).unwrap();
        assert!(dir.join("b/c/x.txt").exists() && !dir.join("a").exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    // 消す途中で失敗しても、元は全部残り、コピーも残らない（Windows でほかのアプリが開いているときの形）
    #[test]
    fn restore_missing_puts_back_removed_files() {
        let dir = std::env::temp_dir().join(format!("ari-fsutil-restore-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("src/inner")).unwrap();
        fs::write(dir.join("src/a.txt"), "a").unwrap();
        fs::write(dir.join("src/inner/b.txt"), "b").unwrap();
        copy_recursive(&dir.join("src"), &dir.join("copy")).unwrap();
        // 途中まで消えた形
        fs::remove_file(dir.join("src/a.txt")).unwrap();
        fs::remove_dir_all(dir.join("src/inner")).unwrap();
        restore_missing(&dir.join("copy"), &dir.join("src")).unwrap();
        assert_eq!(fs::read_to_string(dir.join("src/a.txt")).unwrap(), "a");
        assert_eq!(
            fs::read_to_string(dir.join("src/inner/b.txt")).unwrap(),
            "b"
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    // Windows: 開いているファイルの入ったフォルダは移せず、元の中身はそのまま残る
    #[cfg(windows)]
    #[test]
    fn move_path_keeps_folder_with_open_file() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = std::env::temp_dir().join(format!("ari-fsutil-open-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("src/inner")).unwrap();
        fs::write(dir.join("src/a_first.txt"), "a").unwrap();
        fs::write(dir.join("src/inner/z_open.txt"), "z").unwrap();
        // Excel などと同じく、読み取りだけを許して開いておく（FILE_SHARE_READ = 1）
        let open = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .share_mode(1)
            .open(dir.join("src/inner/z_open.txt"))
            .unwrap();
        let error = move_path(&dir.join("src"), &dir.join("trash/src")).unwrap_err();
        assert!(error.raw_os_error().is_some(), "{error:?}");
        assert!(dir.join("src/a_first.txt").exists());
        assert!(dir.join("src/inner/z_open.txt").exists());
        assert!(!dir.join("trash/src").exists());
        drop(open);
        fs::remove_dir_all(&dir).unwrap();
    }
}

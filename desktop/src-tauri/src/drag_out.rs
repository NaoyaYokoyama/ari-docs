// Folder の一覧の行を OS のドラッグで運ぶ（LINE・メール・エクスプローラーなどへ渡す。docs の FN0301-BR45）。
// 自分の PC のファイルはそのまま、共有サーバーのファイルは画面がダウンロードして一時フォルダに置いたものを運ぶ。
// アプリの中へ落としたときは、画面が運んでいる行（ari-works://drag-out）を見て移動・コピーにする

use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicU64, Ordering};

use tauri::ipc::Request;
use tauri::{AppHandle, Emitter, Window};

// 自分の PC のファイルの置き場所（バックエンドの folder_root）。起動したときに決める
static FOLDER_ROOT: OnceLock<PathBuf> = OnceLock::new();
static NEXT_STAGE: AtomicU64 = AtomicU64::new(0);

pub fn set_folder_root(root: &str) {
  if let Ok(root) = std::fs::canonicalize(root) {
    let _ = FOLDER_ROOT.set(crate::simplify(root));
  }
}

// 一時フォルダ（開いたファイルと同じ <OS の一時フォルダ>/ari-works/。24 時間たったら起動したときに消す）
fn stage_root() -> PathBuf {
  std::env::temp_dir().join("ari-works")
}

// Windows のシェル（エクスプローラー）が扱えないパスか。drag はシェルが受け取れないパスを渡すと、エラーにせず
// アプリごと落ちる（装置の名前（CON など）・末尾の「.」や空白・制御文字の名前、260 文字を超える場所。2026-12-02）。
// 前もって確かめて、運ばずに理由を返す。Linux（GTK）はこうした名前も運べるので確かめない
fn check_shell_path(path: &Path, names: &[&str]) -> Result<(), String> {
  if !cfg!(windows) {
    return Ok(());
  }
  for name in names {
    if ari_back::validate_new_name(name).is_err() {
      return Err(format!(
        "「{name}」は Windows で扱えない名前のため、外へ運べません。名前を変えてから運んでください"
      ));
    }
  }
  // MAX_PATH（終わりの 0 を含めて 260）
  if path.as_os_str().to_string_lossy().encode_utf16().count() >= 260 {
    return Err("フォルダが深い（場所が長すぎる）ため、外へ運べません".to_string());
  }
  Ok(())
}

// 自分の PC のファイル（folder/ からの相対パス）の絶対パス。folder/ の外は断る
fn resolve_local(root: &Path, relative: &str) -> Result<PathBuf, String> {
  let bad = relative.is_empty()
    || relative.starts_with('/')
    || relative.contains('\\')
    || relative.contains(':')
    || relative.split('/').any(|part| part.is_empty() || part == "." || part == "..");
  if bad {
    return Err("パスが正しくありません".to_string());
  }
  let path = std::fs::canonicalize(root.join(relative))
    .map(crate::simplify)
    .map_err(|_| format!("ファイルが見つかりません: {relative}"))?;
  if !path.starts_with(root) {
    return Err("パスが正しくありません".to_string());
  }
  // 途中のフォルダの名前も見る（シェルは場所のどこかに扱えない名前があれば受け取れない）
  check_shell_path(&path, &relative.split('/').collect::<Vec<_>>())?;
  Ok(path)
}

// 一時フォルダに置いたファイル。一時フォルダの外は断る
fn resolve_staged(path: &str) -> Result<PathBuf, String> {
  let root = std::fs::canonicalize(stage_root())
    .map(crate::simplify)
    .map_err(|_| "一時フォルダが見つかりません".to_string())?;
  let path = std::fs::canonicalize(path)
    .map(crate::simplify)
    .map_err(|_| "ファイルが見つかりません".to_string())?;
  if !path.starts_with(&root) || !path.is_file() {
    return Err("パスが正しくありません".to_string());
  }
  Ok(path)
}

// 共有サーバーのファイル（画面がダウンロードしたもの）を一時フォルダに置き、その絶対パスを返す
// 100 MB まで書くので、UI のスレッドを止めないよう async にする（ドラッグを始める start_drag_out は UI のスレッドのまま）
#[tauri::command]
pub async fn stage_drag_file(request: Request<'_>) -> Result<String, String> {
  let (name, data) = crate::downloaded_file(&request)?;
  // 共有サーバー（Linux）には Windows で扱えない名前のファイルもある。一時フォルダに書く前に断る
  check_shell_path(Path::new(&name), &[&name])?;
  // 同じ名前のファイルを運んでも上書きしないよう、ファイルごとにフォルダを分ける（名前は数字だけ。消すときの目印）
  let millis = std::time::SystemTime::now()
    .duration_since(std::time::UNIX_EPOCH)
    .map(|d| d.as_millis())
    .unwrap_or(0);
  let dir = stage_root().join(format!("{millis}{:04}", NEXT_STAGE.fetch_add(1, Ordering::Relaxed) % 10000));
  std::fs::create_dir_all(&dir).map_err(|e| format!("一時フォルダを作れませんでした: {e}"))?;
  let path = dir.join(name);
  std::fs::write(&path, data).map_err(|e| format!("ファイルを保存できませんでした: {e}"))?;
  Ok(path.to_string_lossy().to_string())
}

// OS のドラッグを始める。local は自分の PC のファイル（相対パス）、staged は stage_drag_file で置いたもの。
// payload は運んでいる行（場所・パス）で、どのタブ・ウィンドウでも落としたときに使えるよう全部の画面へ知らせる
#[tauri::command]
pub fn start_drag_out(
  app: AppHandle,
  window: Window,
  local: Vec<String>,
  staged: Vec<String>,
  payload: String,
) -> Result<(), String> {
  let mut files = Vec::new();
  if !local.is_empty() {
    let root = FOLDER_ROOT.get().ok_or_else(|| "自分の PC のフォルダが見つかりません".to_string())?;
    for relative in &local {
      files.push(resolve_local(root, relative)?);
    }
  }
  for path in &staged {
    let path = resolve_staged(path)?;
    check_shell_path(&path, &[])?;
    files.push(path);
  }
  if files.is_empty() {
    return Err("運ぶファイルがありません".to_string());
  }
  let _ = app.emit("ari-works://drag-out", payload);
  let drag_window = window.clone();
  window
    .run_on_main_thread(move || {
      let end_app = app.clone();
      // drag は中で失敗すると panic する（シェルが受け取れないパスなど）。UI のスレッドの中の panic は止められず
      // アプリごと落ちるので、ここで受け止めてドラッグをやめる（前もって check_shell_path で確かめた上の備え）
      let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        drag::start_drag(
          #[cfg(target_os = "linux")]
          &match drag_window.gtk_window() {
            Ok(gtk) => gtk,
            Err(_) => return Err(drag::Error::UnsupportedWindowHandle),
          },
          #[cfg(not(target_os = "linux"))]
          &drag_window,
          drag::DragItem::Files(files),
          drag::Image::Raw(include_bytes!("../icons/32x32.png").to_vec()),
          move |_, _| {
            let _ = end_app.emit("ari-works://drag-out-end", ());
          },
          // 運んだ先で元のファイルを消されないよう、コピーだけにする
          drag::Options {
            mode: drag::DragMode::Copy,
            ..Default::default()
          },
        )
      }));
      if !matches!(result, Ok(Ok(_))) {
        let _ = app.emit("ari-works://drag-out-end", ());
      }
    })
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn resolve_local_rejects_outside() {
    let dir = std::env::temp_dir().join(format!("ari-drag-test-{}", std::process::id()));
    std::fs::create_dir_all(dir.join("a")).unwrap();
    std::fs::write(dir.join("a/memo.txt"), "x").unwrap();
    let root = crate::simplify(std::fs::canonicalize(&dir).unwrap());
    assert!(resolve_local(&root, "a/memo.txt").is_ok());
    assert!(resolve_local(&root, "a").is_ok());
    for bad in ["", "/etc/passwd", "../x", "a/../a/memo.txt", "a//memo.txt", "a\\memo.txt", "C:/x", "a/none.txt"] {
      assert!(resolve_local(&root, bad).is_err(), "{bad}");
    }
    std::fs::remove_dir_all(&dir).unwrap();
  }

  // Windows のシェルが扱えないパスは運ばない（drag に渡すとアプリが落ちた。2026-12-02）
  #[test]
  fn check_shell_path_rejects_names_the_windows_shell_cannot_take() {
    let path = Path::new("C:/a/memo.txt");
    assert!(check_shell_path(path, &["a", "memo.txt"]).is_ok());
    let long = PathBuf::from(format!("C:/{}", "d".repeat(300)));
    for (path, names) in [
      (path, vec!["CON"]),
      (path, vec!["a", "com1.txt"]),
      (path, vec!["trail.", "memo.txt"]),
      (path, vec!["space "]),
      (path, vec!["tab\there"]),
      (long.as_path(), vec![]),
    ] {
      assert_eq!(check_shell_path(path, &names).is_err(), cfg!(windows), "{names:?}");
    }
  }

  // 実際にある CON・末尾が「.」のファイル（\\?\ を付ければ作れる）も、drag に渡す前に断る
  #[cfg(windows)]
  #[test]
  fn resolve_local_rejects_files_the_windows_shell_cannot_take() {
    let dir = std::env::temp_dir().join(format!("ari-drag-shell-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let root = crate::simplify(std::fs::canonicalize(&dir).unwrap());
    let verbatim = PathBuf::from(format!(r"\\?\{}", root.display()));
    for name in ["CON", "trail.", "ok.txt"] {
      std::fs::write(verbatim.join(name), "x").unwrap();
    }
    assert!(resolve_local(&root, "ok.txt").is_ok());
    assert!(resolve_local(&root, "CON").is_err());
    assert!(resolve_local(&root, "trail.").is_err());
    std::fs::remove_dir_all(&verbatim).unwrap();
  }

  #[test]
  fn resolve_staged_rejects_outside() {
    assert!(resolve_staged("/etc/hosts").is_err());
  }
}

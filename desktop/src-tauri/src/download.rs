// 共有サーバーのファイルの保存・開く・見張り（FN0301-BR21・BR28・BR32）

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime};

use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

// 画面から送られたファイル（本文はそのままのバイト列、名前は x-file-name ヘッダーに URL エンコードして入れる）
pub fn downloaded_file(request: &Request<'_>) -> Result<(String, Vec<u8>), String> {
  let InvokeBody::Raw(data) = request.body() else {
    return Err("ファイルの内容が正しくありません".to_string());
  };
  let name = request
    .headers()
    .get("x-file-name")
    .and_then(|value| value.to_str().ok())
    .map(percent_decode)
    .unwrap_or_default();
  // パスを含む名前で、選んだ場所・一時フォルダの外に書かないようにする
  let name = Path::new(&name)
    .file_name()
    .map(|name| name.to_string_lossy().to_string())
    .filter(|name| !name.is_empty())
    .unwrap_or_else(|| "download".to_string());
  Ok((name, data.clone()))
}

pub fn percent_decode(value: &str) -> String {
  let bytes = value.as_bytes();
  let mut out = Vec::with_capacity(bytes.len());
  let mut i = 0;
  while i < bytes.len() {
    if bytes[i] == b'%' && i + 2 < bytes.len() {
      if let Ok(byte) = u8::from_str_radix(&value[i + 1..i + 3], 16) {
        out.push(byte);
        i += 3;
        continue;
      }
    }
    out.push(bytes[i]);
    i += 1;
  }
  String::from_utf8_lossy(&out).to_string()
}

// ダウンロードしたファイルを、保存先を選ばせて保存する。キャンセルしたら false
#[tauri::command]
pub async fn save_download(app: AppHandle, request: Request<'_>) -> Result<bool, String> {
  let (name, data) = downloaded_file(&request)?;
  let Some(path) = app.dialog().file().set_file_name(&name).blocking_save_file() else {
    return Ok(false);
  };
  let path = path
    .into_path()
    .map_err(|e| format!("保存先が正しくありません: {e}"))?;
  fs::write(&path, data).map_err(|e| format!("保存できませんでした（{}）: {e}", path.display()))?;
  Ok(true)
}

// 共有サーバーから開いたファイルの見張り（FN0301-BR28）。保存されたら画面に知らせ、画面がサーバーに戻す
pub struct Watch {
  pub path: PathBuf,
  // 最後に知らせた（または開いた）ときの更新日時とサイズ
  pub seen: (Option<SystemTime>, u64),
  // 変わったのを見つけたときの値。次の確認でも同じなら（書き込みが終わったとみなして）知らせる
  pub pending: Option<(Option<SystemTime>, u64)>,
  pub opened: Instant,
}

#[derive(Default)]
pub struct Watches {
  pub next_id: Mutex<u64>,
  pub items: Mutex<HashMap<u64, Watch>>,
}

// 見張る時間の上限（開いたまま放っておかれたものを見張り続けないため）
pub const WATCH_LIMIT: Duration = Duration::from_secs(24 * 60 * 60);
pub const WATCH_INTERVAL: Duration = Duration::from_secs(2);
pub const FILE_CHANGED_EVENT: &str = "ari-works://file-changed";

pub fn file_state(path: &Path) -> Option<(Option<SystemTime>, u64)> {
  fs::metadata(path).ok().map(|m| (m.modified().ok(), m.len()))
}

// 2 秒ごとに見張っているファイルを確かめる
pub fn start_watcher(app: AppHandle) {
  std::thread::spawn(move || loop {
    std::thread::sleep(WATCH_INTERVAL);
    let watches = app.state::<Watches>();
    let mut changed = Vec::new();
    {
      let mut items = watches.items.lock().unwrap();
      items.retain(|_, watch| watch.opened.elapsed() < WATCH_LIMIT && watch.path.exists());
      for (id, watch) in items.iter_mut() {
        let Some(now) = file_state(&watch.path) else {
          continue;
        };
        if now == watch.seen {
          watch.pending = None;
        } else if watch.pending == Some(now) {
          watch.seen = now;
          watch.pending = None;
          changed.push(*id);
        } else {
          watch.pending = Some(now);
        }
      }
    }
    for id in changed {
      let _ = app.emit(FILE_CHANGED_EVENT, id);
    }
  });
}

// 見張っているファイルの今の中身（画面がサーバーへアップロードする）
// 大きなファイルでも UI のスレッドを止めないよう async にする
#[tauri::command]
pub async fn read_watched(watch_id: u64, watches: State<'_, Watches>) -> Result<tauri::ipc::Response, String> {
  let path = watches
    .items
    .lock()
    .unwrap()
    .get(&watch_id)
    .map(|watch| watch.path.clone())
    .ok_or_else(|| "ファイルの見張りが終わっています".to_string())?;
  fs::read(&path)
    .map(tauri::ipc::Response::new)
    .map_err(|e| format!("ファイルを読めませんでした: {e}"))
}

// 開いたファイルの一時フォルダ（<OS の一時フォルダ>/ari-works/<開いた時刻>/）のうち、見張りの上限（24 時間）を過ぎたものを消す。
// 起動したときに 1 回だけ行う（FN0301-BR32）。見張りが終わっていて、もうサーバーに戻らないため
pub fn remove_old_downloads(root: &Path, limit: Duration) -> usize {
  let Ok(entries) = fs::read_dir(root) else {
    return 0;
  };
  let mut removed = 0;
  for entry in entries.flatten() {
    let old = entry
      .metadata()
      .and_then(|m| m.modified())
      .ok()
      .and_then(|time| time.elapsed().ok())
      .is_some_and(|age| age > limit);
    let named = entry.file_name().to_string_lossy().chars().all(|c| c.is_ascii_digit());
    if old && named && entry.path().is_dir() && fs::remove_dir_all(entry.path()).is_ok() {
      removed += 1;
    }
  }
  removed
}

// 開くと中身が実行されるファイルの拡張子。共有サーバーのファイルはだれでも置けるので、OS で直接は開かない（保存はできる）。
// 一時フォルダに書いたファイルには「インターネットから来た」印が付かず、Windows の警告も出ないため
// ダブルクリックでプログラムが動く種類（Windows の既定の関連付け・よく入っているもの）。
// Python（py・pyw）・アプリのパッケージ（msix・appx）・Excel のアドイン（xll）・スクリプトの部品（wsc・sct）なども含める
pub const EXECUTABLE_EXTENSIONS: [&str; 56] = [
  "exe", "com", "scr", "pif", "bat", "cmd", "ps1", "psm1", "psd1", "ps1xml", "psc1", "ps2", "ps2xml", "psc2",
  "vb", "vbs", "vbe", "js", "jse", "wsf", "wsh", "wsc", "sct", "hta", "msi", "msp", "mst", "msc", "cpl", "lnk",
  "url", "scf", "reg", "inf", "jar", "jnlp", "chm", "application", "appref-ms", "gadget", "diagcab",
  "library-ms", "search-ms", "settingcontent-ms", "msix", "msixbundle", "appx", "appxbundle", "xll", "py",
  "pyw", "appimage", "sh", "run", "desktop", "iso",
];

pub fn is_executable(name: &str) -> bool {
  Path::new(name)
    .extension()
    .map(|ext| ext.to_string_lossy().to_ascii_lowercase())
    .is_some_and(|ext| EXECUTABLE_EXTENSIONS.contains(&ext.as_str()))
}

// 共有サーバーのファイルを一時フォルダに保存し、OS の既定のアプリで開く（FN0301-BR21）。
// 保存されたら知らせるよう見張り、見張りの ID を返す（FN0301-BR28）
#[tauri::command]
pub async fn open_download(request: Request<'_>, watches: State<'_, Watches>) -> Result<u64, String> {
  let (name, data) = downloaded_file(&request)?;
  if is_executable(&name) {
    return Err("実行するファイルはここからは開けません。ダウンロードして中身を確かめてから開いてください".into());
  }
  // 同じ名前のファイルを続けて開いても上書きしないよう、開くたびにフォルダを分ける
  let dir = std::env::temp_dir()
    .join("ari-works")
    .join(format!("{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)));
  fs::create_dir_all(&dir).map_err(|e| format!("一時フォルダを作れませんでした: {e}"))?;
  let path = dir.join(name);
  fs::write(&path, data).map_err(|e| format!("ファイルを保存できませんでした: {e}"))?;
  let id = {
    let mut next = watches.next_id.lock().unwrap();
    *next += 1;
    *next
  };
  watches.items.lock().unwrap().insert(
    id,
    Watch {
      seen: file_state(&path).unwrap_or((None, 0)),
      pending: None,
      path: path.clone(),
      opened: Instant::now(),
    },
  );
  open::that(&path).map_err(|e| format!("ファイルを開けませんでした: {e}"))?;
  Ok(id)
}

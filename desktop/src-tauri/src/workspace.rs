// 作業フォルダと起動（自分の PC のバックエンドを起動する。docs の FN0002）

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use ari_back::{AppConfig, AppMode};
use serde::Serialize;
use tauri::{AppHandle, State};

use crate::config::*;
use crate::drag_out;
use crate::host::*;
use crate::port::*;

// 起動の状態。画面はこれを見て、起動エラーの画面かホームかを決める
#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct SetupStatus {
  // 自分の PC の作業フォルダの準備ができ、バックエンドが動いている
  pub configured: bool,
  // 初回起動（設定ファイルが無い）。初回起動の画面を出す
  pub first_run: bool,
  // 作業フォルダの絶対パス（デバッグビルドでは空文字）
  pub workspace: String,
  // 作業フォルダが見つからないなど、表示するエラー（無ければ空文字）
  pub error: String,
  // 作業フォルダを変えられる（exe のフォルダの config.toml を使っている）。
  // デバッグビルドと、exe のフォルダに書き込めないときは false
  pub can_change_workspace: bool,
  // 場所（自分の PC と共有サーバー）
  pub places: Places,
  // 場所を変えられる（設定ファイルに書き込める）。exe のフォルダを取れなかったときは false
  pub can_change_places: bool,
  // この PC の公開（docs の FN0005）
  pub host: HostStatus,
  // 自分の PC のバックエンドの待ち受けポート（ふつうは 8080。FN0002-BR22）
  pub api_port: u16,
}

// 選んだフォルダを調べた結果
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceInfo {
  // 既に ari-works のデータ（.ari-works/）がある
  pub has_ari_works: bool,
}

pub struct AppData {
  // exe のフォルダ。デバッグビルドでは None（back/config.toml を使う）
  pub app_dir: Option<PathBuf>,
  // 場所を保存する設定ファイル。デバッグビルドは back/data/desktop.toml。取れなかったときは None
  pub config_path: Option<PathBuf>,
  pub status: Mutex<SetupStatus>,
}

// Windows の canonicalize は \\?\C:\… の形を返すため、普通の形（C:\…、\\server\share\…）に戻す
pub fn simplify(path: PathBuf) -> PathBuf {
  #[cfg(windows)]
  {
    let text = path.to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
      return PathBuf::from(format!(r"\\{rest}"));
    }
    if let Some(rest) = text.strip_prefix(r"\\?\") {
      return PathBuf::from(rest);
    }
  }
  path
}

pub fn canonicalize(path: &Path) -> Result<PathBuf, String> {
  fs::canonicalize(path)
    .map(simplify)
    .map_err(|_| format!("フォルダが見つかりません: {}", path.display()))
}

// exe のフォルダ。AppImage は読み取り専用の一時フォルダから動くため、.AppImage ファイルのフォルダを使う
pub fn app_dir() -> Result<PathBuf, String> {
  #[cfg(target_os = "linux")]
  if let Some(appimage) = std::env::var_os("APPIMAGE") {
    if let Some(dir) = Path::new(&appimage).parent() {
      return canonicalize(dir);
    }
  }
  let exe = std::env::current_exe().map_err(|e| format!("exe の場所を取得できません: {e}"))?;
  let exe = fs::canonicalize(&exe).unwrap_or(exe);
  let dir = exe
    .parent()
    .ok_or_else(|| format!("exe のフォルダを取得できません: {}", exe.display()))?;
  canonicalize(dir)
}

// 設定の workspace を絶対パスにする（"." などは取り除く）
pub fn resolve_workspace(app_dir: &Path, workspace: &str) -> PathBuf {
  app_dir.join(workspace).components().collect()
}

// 設定に保存する workspace。exe のフォルダなら "."（フォルダごと移しても使えるように）、それ以外は絶対パス
pub fn workspace_value(app_dir: &Path, workspace: &Path) -> String {
  if workspace == app_dir {
    ".".to_string()
  } else {
    workspace.to_string_lossy().to_string()
  }
}

// 公開の設定をバックエンドの設定に当てる（docs の FN0005）。共有サーバーとして使うなら共有モード（ログインあり）にし、
// 公開しているときだけ 0.0.0.0 で待ち受ける。ローカルモードは常に 127.0.0.1（AppConfig::listen_address）
pub fn apply_host(mut config: AppConfig, desktop: &DesktopConfig) -> AppConfig {
  config.port = desktop.fixed_port().unwrap_or(API_PORT);
  if desktop.shared_host {
    config.mode = AppMode::Shared;
    config.bind_address = if desktop.publish { "0.0.0.0" } else { "127.0.0.1" }.to_string();
    // 証明書は使わない（プライベートのネットワークだけで HTTP で使う。FN0005-BR05）
    config.tls_cert = String::new();
    config.tls_key = String::new();
  } else {
    config.mode = AppMode::Local;
    config.bind_address = "127.0.0.1".to_string();
  }
  config
}

// 作業フォルダの構成: <作業フォルダ>/folder（ファイルの置き場所）、<作業フォルダ>/.ari-works/ari.db（DB）
pub fn backend_config(workspace: &Path, models_dir: &Path) -> AppConfig {
  let folder = workspace.join("folder");
  AppConfig {
    mode: AppMode::Local,
    bind_address: "127.0.0.1".to_string(),
    port: API_PORT,
    tls_cert: String::new(),
    tls_key: String::new(),
    folder_root: folder.to_string_lossy().to_string(),
    database_path: workspace
      .join(".ari-works")
      .join("ari.db")
      .to_string_lossy()
      .to_string(),
    docs_default_root: folder.to_string_lossy().to_string(),
    // 文字認識のモデル（インストーラー・AppImage に同梱する models フォルダ。docs の FN0202-BR15）
    ocr_models_dir: models_dir.to_string_lossy().to_string(),
  }
}

pub fn prepare_workspace(workspace: &Path) -> Result<(), String> {
  if !workspace.is_dir() {
    return Err(format!("フォルダが見つかりません: {}", workspace.display()));
  }
  for dir in ["folder", ".ari-works"] {
    fs::create_dir_all(workspace.join(dir))
      .map_err(|e| format!("{dir} を作れませんでした（{}）: {e}", workspace.display()))?;
  }
  Ok(())
}

// 起動時に設定を読み、自分の PC の作業フォルダでバックエンドを起動する。
// 共有サーバーを使う設定でも、自分の PC はいつも使えるようにする（docs の FN0002-BR20）
pub fn start(app_dir: &Path, models_dir: &Path) -> SetupStatus {
  let mut status = SetupStatus {
    can_change_places: true,
    ..Default::default()
  };
  let config = match load_config(app_dir) {
    Ok(Some(config)) => config,
    // 初回起動。画面で使い方を選ぶ
    Ok(None) => {
      status.first_run = true;
      return status;
    }
    Err(e) => {
      status.error = e;
      return status;
    }
  };
  status.places = config.places();
  status.host = host_status(&config);
  status.can_change_workspace = true;
  let workspace = resolve_workspace(app_dir, &config.workspace);
  status.workspace = workspace.to_string_lossy().to_string();
  let result = prepare_workspace(&workspace)
    .and_then(|_| choose_port(config.fixed_port()))
    .and_then(|port| {
      status.api_port = port;
      let backend = apply_host(backend_config(&workspace, models_dir), &config);
      drag_out::set_folder_root(&backend.folder_root);
      tauri::async_runtime::block_on(ari_back::server::start(backend, port))
    });
  match result {
    Ok(()) => status.configured = true,
    Err(e) => status.error = format!("作業フォルダで起動できませんでした。{e}"),
  }
  status
}

// デバッグビルドの場所の設定（back/data/ は開発用の使い捨て）
pub fn dev_config_path() -> PathBuf {
  Path::new(env!("CARGO_MANIFEST_DIR")).join("../../back/data/desktop.toml")
}

// デバッグビルド: リポジトリの back/config.toml（folder/・back/data/ari.db）で起動する。
// 場所は back/data/desktop.toml に保存する。環境変数 ARI_WORKS_SERVER_URL があれば、その共有サーバーを足して、そこで起動する
pub fn start_dev() -> SetupStatus {
  let mut status = SetupStatus {
    can_change_places: true,
    ..Default::default()
  };
  let config = match load_config_file(&dev_config_path()) {
    Ok(config) => config.unwrap_or_default(),
    Err(e) => {
      status.error = e;
      return status;
    }
  };
  status.places = config.places();
  status.host = host_status(&config);
  if let Ok(url) = std::env::var("ARI_WORKS_SERVER_URL") {
    match normalize_server_url(&url) {
      Ok(url) => {
        if !status.places.servers.iter().any(|server| server.url == url)
          && status.places.servers.len() < MAX_SERVERS
        {
          status.places.servers.push(ServerPlace {
            name: "開発用のサーバー".to_string(),
            url: url.clone(),
            color: String::new(),
          });
        }
        status.places.start_place = url;
      }
      Err(e) => status.error = e,
    }
  }
  let result = choose_port(config.fixed_port()).and_then(|port| {
    status.api_port = port;
    let backend = apply_host(ari_back::load_dev_config(), &config);
    drag_out::set_folder_root(&backend.folder_root);
    tauri::async_runtime::block_on(ari_back::server::start(backend, port))
  });
  match result {
    Ok(()) => status.configured = true,
    Err(e) => status.error = e,
  }
  status
}

#[tauri::command]
pub fn setup_status(data: State<AppData>) -> SetupStatus {
  data.status.lock().unwrap().clone()
}

// ネットワークのフォルダは答えが返るまで数十秒かかることがあるので、UI のスレッドで待たない（async。以下同じ）
#[tauri::command]
pub async fn inspect_workspace(path: String) -> WorkspaceInfo {
  WorkspaceInfo {
    has_ari_works: Path::new(&path).join(".ari-works").is_dir(),
  }
}

// 作業フォルダを変える。folder/ と .ari-works/ を作って config.toml に保存し、アプリを再起動する
// （バックエンドは同じプロセスで動いているため、再起動して新しい作業フォルダで起動し直す）
#[tauri::command]
pub async fn change_workspace(path: String, app: AppHandle, data: State<'_, AppData>) -> Result<(), String> {
  if !data.status.lock().unwrap().can_change_workspace {
    return Err("作業フォルダを変えられません".to_string());
  }
  let Some(app_dir) = &data.app_dir else {
    return Err("作業フォルダを変えられません".to_string());
  };
  let workspace = canonicalize(Path::new(&path))?;
  prepare_workspace(&workspace)?;
  let mut config = load_config(app_dir)?.unwrap_or_default();
  config.workspace = workspace_value(app_dir, &workspace);
  save_config(app_dir, &config)?;
  app.request_restart();
  Ok(())
}

// 初回起動の画面で使い方を選ぶ。config.toml に保存してアプリを再起動する（自分の PC のバックエンドを起動するため）。
// server_url が空なら自分の PC だけ。あれば共有サーバーに登録し、そこで起動する（画面で接続を確かめてから渡す）
#[tauri::command]
pub async fn complete_first_run(server_url: String, app: AppHandle, data: State<'_, AppData>) -> Result<(), String> {
  let Some(app_dir) = &data.app_dir else {
    return Err("設定を保存できません".to_string());
  };
  let mut config = load_config(app_dir)?.unwrap_or_default();
  let mut places = config.places();
  if !server_url.trim().is_empty() {
    let url = normalize_server_url(&server_url)?;
    if !places.servers.iter().any(|server| server.url == url) {
      places.servers.push(ServerPlace {
        name: "共有サーバー".to_string(),
        url: url.clone(),
        color: String::new(),
      });
    }
    places.start_place = url;
  }
  config.set_places(validate_places(places)?);
  save_config(app_dir, &config)?;
  app.request_restart();
  Ok(())
}

// 場所（自分の PC の名前・共有サーバー・起動したときの場所）を保存する。再起動はしない（docs の FN0002-BR20）
#[tauri::command]
pub async fn save_places(places: Places, data: State<'_, AppData>) -> Result<SetupStatus, String> {
  let Some(path) = &data.config_path else {
    return Err("場所を保存できません".to_string());
  };
  if !data.status.lock().unwrap().can_change_places {
    return Err("場所を保存できません".to_string());
  }
  let places = validate_places(places)?;
  let mut config = load_config_file(path)?.unwrap_or_default();
  config.set_places(places.clone());
  store_config(&data, path, &config)?;
  let mut status = data.status.lock().unwrap();
  status.places = places;
  Ok(status.clone())
}

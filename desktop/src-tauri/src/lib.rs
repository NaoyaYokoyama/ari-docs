use std::sync::Mutex;

use tauri::Manager;

mod config;
mod download;
mod drag_out;
mod host;
mod notify;
mod port;
mod preferences;
mod tabs;
mod update;
mod workspace;

// 中の名前を crate 直下でも使えるようにする（drag_out.rs・テストが crate::… で呼ぶため）
#[allow(unused_imports)]
use config::*;
#[allow(unused_imports)]
use download::*;
#[allow(unused_imports)]
use host::*;
#[allow(unused_imports)]
use port::*;
#[allow(unused_imports)]
use preferences::*;
#[allow(unused_imports)]
use update::*;
#[allow(unused_imports)]
use workspace::*;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_updater::Builder::new().build())
    .plugin(tauri_plugin_notification::init())
    .setup(|app| {
      app.manage(tabs::Tabs::default());
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }

      // バックエンドを起動してから画面を出す
      let (app_dir, status) = if cfg!(debug_assertions) {
        (None, start_dev())
      } else {
        match app_dir() {
          Ok(dir) => {
            // 文字認識のモデルは同梱の resources（tauri.conf.json の bundle.resources）。取れなければ exe の横
            let models_dir = app
              .path()
              .resource_dir()
              .map(|resources| resources.join("models"))
              .unwrap_or_else(|_| dir.join("models"));
            let status = start(&dir, &models_dir);
            (Some(dir), status)
          }
          Err(e) => (
            None,
            SetupStatus {
              error: e,
              ..Default::default()
            },
          ),
        }
      };
      let config_path = if cfg!(debug_assertions) {
        Some(dev_config_path())
      } else {
        app_dir.as_ref().map(|dir| dir.join("config.toml"))
      };
      app.manage(AppData {
        app_dir,
        config_path,
        status: Mutex::new(status),
      });
      app.manage(Watches::default());
      app.manage(PendingUpdate::default());
      start_watcher(app.handle().clone());
      std::thread::spawn(|| remove_old_downloads(&std::env::temp_dir().join("ari-works"), WATCH_LIMIT));
      // 最初のウィンドウ（タブを持てる窓。tabs.rs）。画面が呼ぶ状態をすべて用意してから作る。
      // tauri.conf.json の windows は作らない（create: false）
      // 保存した配色（「OS に合わせる」でなければ）で、最初のウィンドウの下地を決める（暗転させない）
      if let Some(path) = preferences_path(&app.state::<AppData>()) {
        match read_preferences(&path).get("theme").map(String::as_str) {
          Some("dark") => tabs::set_initial_dark(app.handle(), true),
          Some("light") => tabs::set_initial_dark(app.handle(), false),
          _ => {}
        }
      }
      tabs::create_main_window(app.handle())?;
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![
      workspace::setup_status,
      workspace::inspect_workspace,
      workspace::change_workspace,
      workspace::complete_first_run,
      workspace::save_places,
      host::publish_host,
      host::set_publish,
      host::set_host_port,
      preferences::load_preferences,
      preferences::save_preferences,
      download::save_download,
      drag_out::stage_drag_file,
      drag_out::start_drag_out,
      download::open_download,
      download::read_watched,
      update::check_update,
      update::install_update,
      tabs::open_window,
      tabs::other_window_count,
      tabs::open_tab,
      tabs::set_theme_dark,
      tabs::tab_list,
      tabs::activate_tab,
      tabs::step_tab,
      tabs::select_tab,
      tabs::set_tab_title,
      tabs::move_tab,
      tabs::tab_drag_end,
      tabs::tab_close_reasons,
      tabs::close_tabs,
      tabs::close_check_reply,
      tabs::close_window,
      tabs::reopen_tab,
      tabs::window_minimize,
      tabs::window_toggle_maximize,
      tabs::window_start_dragging,
      tabs::window_start_resize_dragging,
      tabs::window_request_close,
      tabs::is_primary_tab,
      notify::notify
    ])
    // ウィンドウの × は、タブに保存していない変更などが無いか確かめてから閉じる（FN0001-BR11・FN0301-BR42）
    .on_window_event(|window, event| match event {
      tauri::WindowEvent::CloseRequested { api, .. } => {
        api.prevent_close();
        tabs::request_close_window(window.app_handle(), window.label());
      }
      tauri::WindowEvent::Resized(_) => tabs::window_resized(window),
      tauri::WindowEvent::Focused(true) => tabs::window_focused(window),
      tauri::WindowEvent::Destroyed => tabs::forget_window(window.app_handle(), window.label()),
      _ => {}
    })
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
  use std::collections::HashMap;
  use std::fs;
  use std::path::{Path, PathBuf};
  use std::time::Duration;

  use super::*;

  fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("ari-works-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    canonicalize(&dir).unwrap()
  }

  #[test]
  fn executable_files_are_not_opened() {
    assert!(is_executable("setup.EXE"));
    assert!(is_executable("run.bat"));
    assert!(is_executable("a.b.ps1"));
    assert!(is_executable("tool.AppImage"));
    assert!(is_executable("script.PY"));
    assert!(is_executable("addin.xll"));
    assert!(!is_executable("memo.xlsx"));
    assert!(!is_executable("readme"));
    assert!(!is_executable("exe"));
  }

  #[test]
  fn backend_config_uses_workspace_layout() {
    // OS のパスなので、区切りは OS に合わせる（Windows は \）
    let workspace = Path::new("/w");
    let config = backend_config(workspace, Path::new("/app/models"));
    let folder = workspace.join("folder").to_string_lossy().to_string();
    let database = workspace.join(".ari-works").join("ari.db");
    assert_eq!(config.folder_root, folder);
    assert_eq!(config.database_path, database.to_string_lossy());
    assert_eq!(config.docs_default_root, folder);
  }

  #[test]
  fn prepare_workspace_creates_folders() {
    let dir = temp_dir("prepare");
    prepare_workspace(&dir).unwrap();
    assert!(dir.join("folder").is_dir());
    assert!(dir.join(".ari-works").is_dir());
    assert!(tauri::async_runtime::block_on(inspect_workspace(dir.to_string_lossy().to_string())).has_ari_works);
    fs::remove_dir_all(&dir).unwrap();

    assert!(prepare_workspace(Path::new("/no/such/folder")).is_err());
  }

  #[test]
  fn config_is_none_on_first_run_and_round_trips() {
    let dir = temp_dir("config");
    // 初回起動は設定が無い（使い方を選ぶ画面を出す）
    assert!(load_config(&dir).unwrap().is_none());
    let status = start(&dir, &dir.join("models"));
    assert!(!status.configured);
    assert!(status.first_run);
    assert!(status.error.is_empty());
    assert!(status.can_change_places);

    // 作業フォルダの絶対パス（Windows では / で始まるだけでは絶対パスにならないので、一時フォルダから作る）
    let shared = dir.join("shared").join("ari");
    save_config(
      &dir,
      &DesktopConfig {
        workspace: shared.to_string_lossy().to_string(),
        ..Default::default()
      },
    )
    .unwrap();
    assert!(fs::read_to_string(dir.join("config.toml"))
      .unwrap()
      .starts_with("# ari-works の設定"));
    let config = load_config(&dir).unwrap().unwrap();
    assert_eq!(config.mode, UseMode::Local);
    assert_eq!(
      resolve_workspace(&dir, &config.workspace),
      shared
    );
    fs::remove_dir_all(&dir).unwrap();
  }

  #[test]
  fn host_settings_choose_mode_and_address() {
    let base = backend_config(Path::new("/w"), Path::new("/m"));
    let local = apply_host(base.clone(), &DesktopConfig::default());
    assert!(local.mode.is_local());
    assert_eq!(local.listen_address(), "127.0.0.1");

    let published = DesktopConfig {
      shared_host: true,
      publish: true,
      ..Default::default()
    };
    let config = apply_host(base.clone(), &published);
    assert!(!config.mode.is_local());
    assert_eq!(config.listen_address(), "0.0.0.0");
    assert!(config.tls_files().is_none());
    let status = host_status(&published);
    assert!(status.shared && status.published);
    assert!(status.urls.iter().all(|url| url.starts_with("http://") && url.ends_with(":8080")));

    // 公開をやめても共有モード（ログインあり）のまま、この PC の中からだけ
    let closed = DesktopConfig {
      shared_host: true,
      publish: false,
      ..Default::default()
    };
    let config = apply_host(base, &closed);
    assert!(!config.mode.is_local());
    assert_eq!(config.listen_address(), "127.0.0.1");
    let status = host_status(&closed);
    assert!(status.shared && !status.published && status.urls.is_empty());

    // ポートを変えたら、そのポートで待ち受け、URL もそのポートにする（FN0005-BR10）
    let moved = DesktopConfig {
      host_port: 18080,
      ..published
    };
    assert_eq!(apply_host(backend_config(Path::new("/w"), Path::new("/m")), &moved).port, 18080);
    assert_eq!(moved.fixed_port(), Some(18080));
    assert_eq!(DesktopConfig::default().fixed_port(), None);
    assert!(host_status(&moved).urls.iter().all(|url| url.ends_with(":18080")));
    assert!(validate_host_port(80).is_err() && validate_host_port(18080).is_ok());
  }

  #[test]
  fn preferences_round_trip() {
    let dir = temp_dir("preferences");
    let path = dir.join(PREFERENCES_FILE);
    assert!(read_preferences(&path).is_empty());
    let values = HashMap::from([("theme".to_string(), "dark".to_string())]);
    write_preferences(&path, &values).unwrap();
    assert_eq!(read_preferences(&path), values);
    let huge = HashMap::from([("x".to_string(), "a".repeat(MAX_PREFERENCES_BYTES))]);
    assert!(write_preferences(&path, &huge).is_err());
    assert_eq!(read_preferences(&path), values);
    fs::remove_dir_all(&dir).unwrap();
  }

  #[test]
  fn old_download_folders_are_removed() {
    let dir = temp_dir("downloads");
    fs::create_dir_all(dir.join("1700000000000")).unwrap();
    fs::write(dir.join("1700000000000").join("a.xlsx"), "x").unwrap();
    fs::create_dir_all(dir.join("keep-me")).unwrap();
    // 上限 0 秒なら数字の名前のフォルダだけを消す。上限が長ければ消さない
    assert_eq!(remove_old_downloads(&dir, Duration::from_secs(3600)), 0);
    std::thread::sleep(Duration::from_millis(20));
    assert_eq!(remove_old_downloads(&dir, Duration::ZERO), 1);
    assert!(dir.join("keep-me").is_dir());
    fs::remove_dir_all(&dir).unwrap();
  }

  #[test]
  fn used_port_is_not_free_and_not_ari_works() {
    let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let port = listener.local_addr().unwrap().port();
    assert!(!port_is_free(port));
    // 答えない（ari-works ではない）アプリ
    assert!(!ari_works_is_running(port));
  }

  #[test]
  fn host_settings_round_trip_and_are_omitted_when_off() {
    let dir = temp_dir("host");
    let config = DesktopConfig {
      shared_host: true,
      publish: true,
      ..Default::default()
    };
    save_config(&dir, &config).unwrap();
    assert_eq!(load_config(&dir).unwrap().unwrap(), config);
    let moved = DesktopConfig {
      host_port: 9000,
      ..config
    };
    save_config(&dir, &moved).unwrap();
    assert_eq!(load_config(&dir).unwrap().unwrap().host_port, 9000);
    save_config(&dir, &DesktopConfig::default()).unwrap();
    let text = fs::read_to_string(dir.join("config.toml")).unwrap();
    assert!(!text.contains("shared_host =") && !text.contains("publish =") && !text.contains("host_port ="));
    fs::remove_dir_all(&dir).unwrap();
  }

  #[test]
  fn old_config_without_mode_is_local() {
    let config: DesktopConfig = toml::from_str("workspace = \".\"").unwrap();
    assert_eq!(config, DesktopConfig::default());
  }

  #[test]
  fn installer_config_is_readable() {
    // インストーラー（installer-hooks.nsh）が書く形式
    let config: DesktopConfig =
      toml::from_str("mode = \"server\"\r\nworkspace = \".\"\r\nserver_url = \"http://ari:8080/\"\r\n")
        .unwrap();
    assert_eq!(config.mode, UseMode::Server);
    assert_eq!(normalize_server_url(&config.server_url).unwrap(), "http://ari:8080");
  }

  #[test]
  fn installer_server_config_becomes_first_server_and_start_place() {
    let config = DesktopConfig {
      mode: UseMode::Server,
      server_url: " https://ari.example.com/ ".to_string(),
      ..Default::default()
    };
    let places = config.places();
    assert_eq!(places.servers.len(), 1);
    assert_eq!(places.servers[0].url, "https://ari.example.com");
    assert_eq!(places.servers[0].name, "共有サーバー");
    assert_eq!(places.start_place, "https://ari.example.com");
    // 個人用の古い設定は前回の場所で起動する
    assert_eq!(DesktopConfig::default().places().start_place, "last");
  }

  #[test]
  fn set_places_round_trips_and_drops_legacy_fields() {
    let dir = temp_dir("places");
    let mut config = DesktopConfig {
      mode: UseMode::Server,
      server_url: "http://a:8080".to_string(),
      ..Default::default()
    };
    let mut places = config.places();
    places.servers.push(ServerPlace {
      name: "部署".to_string(),
      url: "http://b:8080/".to_string(),
      color: "green".to_string(),
    });
    places.local_name = "手元".to_string();
    places.start_place = "local".to_string();
    config.set_places(validate_places(places).unwrap());
    save_config(&dir, &config).unwrap();
    let text = fs::read_to_string(dir.join("config.toml")).unwrap();
    assert!(!text.contains("server_url ="));
    let loaded = load_config(&dir).unwrap().unwrap().places();
    assert_eq!(loaded.local_name, "手元");
    assert_eq!(loaded.start_place, "local");
    assert_eq!(
      loaded.servers.iter().map(|s| s.url.as_str()).collect::<Vec<_>>(),
      ["http://a:8080", "http://b:8080"]
    );
    fs::remove_dir_all(&dir).unwrap();
  }

  #[test]
  fn validate_places_rejects_invalid_values() {
    let server = |url: &str| ServerPlace {
      name: "s".to_string(),
      url: url.to_string(),
      color: String::new(),
    };
    let places = |servers: Vec<ServerPlace>, start: &str| Places {
      start_place: start.to_string(),
      servers,
      ..Default::default()
    };
    assert!(validate_places(places(vec![], "last")).is_ok());
    assert!(validate_places(places(vec![server("http://a")], "http://a")).is_ok());
    // 6 つ以上・同じ URL・正しくない URL・名前が空・知らない起動の場所・知らない色
    let six = (0..6).map(|i| server(&format!("http://a{i}"))).collect();
    assert!(validate_places(places(six, "last")).is_err());
    assert!(validate_places(places(vec![server("http://a"), server("http://a/")], "last")).is_err());
    assert!(validate_places(places(vec![server("a")], "last")).is_err());
    let mut unnamed = server("http://a");
    unnamed.name = " ".to_string();
    assert!(validate_places(places(vec![unnamed], "last")).is_err());
    assert!(validate_places(places(vec![], "http://x")).is_err());
    let mut colored = places(vec![], "last");
    colored.local_color = "pink".to_string();
    assert!(validate_places(colored).is_err());
  }

  #[test]
  fn server_config_still_starts_local_backend_workspace() {
    let dir = temp_dir("server-mode");
    save_config(
      &dir,
      &DesktopConfig {
        mode: UseMode::Server,
        server_url: "http://ari:8080".to_string(),
        ..Default::default()
      },
    )
    .unwrap();
    // 起動は ari_back を動かすため、ここでは設定の読み取りまでを確かめる
    let places = load_config(&dir).unwrap().unwrap().places();
    assert_eq!(places.start_place, "http://ari:8080");
    fs::remove_dir_all(&dir).unwrap();
  }

  #[test]
  fn percent_decode_restores_japanese_name() {
    assert_eq!(percent_decode("%E8%AD%B0%E4%BA%8B%E9%8C%B2.xlsx"), "議事録.xlsx");
    assert_eq!(percent_decode("a%20b%2"), "a b%2");
  }

  #[test]
  fn update_endpoint_uses_server_or_github() {
    assert_eq!(update_endpoint("").unwrap().as_str(), RELEASE_ENDPOINT);
    let url = update_endpoint(" http://ari-server:8080/ ").unwrap();
    assert!(url
      .as_str()
      .starts_with("http://ari-server:8080/api/app-update/"));
    assert!(update_endpoint("ari-server").is_err());
  }

  #[test]
  fn release_endpoint_points_to_the_tag_of_the_server_version() {
    assert_eq!(
      release_endpoint_for("0.2.0").unwrap().as_str(),
      "https://github.com/NaoyaYokoyama/ari-works-releases/releases/download/v0.2.0/latest.json"
    );
  }

  #[test]
  fn normalize_server_url_rejects_invalid_urls() {
    assert_eq!(normalize_server_url("http://ari:8080").unwrap(), "http://ari:8080");
    for url in ["", "ari:8080", "ftp://ari", "http://", "http://ari/path", "http://a b"] {
      assert!(normalize_server_url(url).is_err(), "{url}");
    }
  }

  #[test]
  fn workspace_value_is_relative_only_for_app_dir() {
    let app_dir = Path::new("/opt/ari");
    assert_eq!(workspace_value(app_dir, Path::new("/opt/ari")), ".");
    assert_eq!(
      workspace_value(app_dir, Path::new("/shared/ari")),
      "/shared/ari"
    );
  }

  #[cfg(unix)]
  #[test]
  fn save_config_fails_when_app_dir_is_read_only() {
    use std::os::unix::fs::PermissionsExt;
    let dir = temp_dir("readonly");
    fs::set_permissions(&dir, fs::Permissions::from_mode(0o555)).unwrap();
    // root で動かすと書き込めてしまうため、そのときは確認しない
    if fs::write(dir.join("probe"), "").is_err() {
      let error = save_config(&dir, &DesktopConfig::default()).err().unwrap();
      assert!(error.starts_with("exe のフォルダに書き込めません"));
    }
    fs::set_permissions(&dir, fs::Permissions::from_mode(0o755)).unwrap();
    fs::remove_dir_all(&dir).unwrap();
  }
}

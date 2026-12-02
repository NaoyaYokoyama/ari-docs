// アプリの更新（docs の FN0904）

use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::config::normalize_server_url;


// 自分の PC のときの取り先（配布用の公開リポジトリ ari-works-releases の最新の版。ソースは非公開。FN0904-BR02）
pub const RELEASE_ENDPOINT: &str =
  "https://github.com/NaoyaYokoyama/ari-works-releases/releases/latest/download/latest.json";
// 新しい版を調べるときの時間切れ（ファイルを取ってくるときは時間を切らない）
pub const UPDATE_CHECK_TIMEOUT: Duration = Duration::from_secs(30);

// 調べて見つけた新しい版。更新の実行（install_update）で使う
#[derive(Default)]
pub struct PendingUpdate(Mutex<Option<Update>>);

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
  pub version: String,
  pub current_version: String,
  // 変更点（latest.json・共有サーバーの notes。無ければ空。FN0904-BR13）
  pub notes: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
  pub downloaded: u64,
  pub total: Option<u64>,
}

// 新しい版を調べる先。共有サーバーならそのサーバー（API0911）、空なら GitHub Releases
pub fn update_endpoint(server_url: &str) -> Result<tauri::Url, String> {
  let url = if server_url.trim().is_empty() {
    RELEASE_ENDPOINT.to_string()
  } else {
    format!(
      "{}/api/app-update/{{{{target}}}}/{{{{arch}}}}/{{{{current_version}}}}",
      normalize_server_url(server_url)?
    )
  };
  url.parse().map_err(|e| format!("URL が正しくありません: {e}"))
}

// アプリに入れた署名の公開鍵（tauri.conf.json の plugins.updater.pubkey）
pub fn updater_pubkey(app: &AppHandle) -> String {
  app
    .config()
    .plugins
    .0
    .get("updater")
    .and_then(|updater| updater.get("pubkey"))
    .and_then(|pubkey| pubkey.as_str())
    .unwrap_or_default()
    .trim()
    .to_string()
}

// その版の更新の情報（GitHub Releases の版ごとの latest.json。共有サーバーの版にそろえるとき。FN0904-BR02）
pub fn release_endpoint_for(version: &str) -> Result<tauri::Url, String> {
  format!("https://github.com/NaoyaYokoyama/ari-works-releases/releases/download/v{version}/latest.json")
    .parse()
    .map_err(|e| format!("URL が正しくありません: {e}"))
}

pub async fn check_endpoint(app: &AppHandle, endpoint: tauri::Url) -> Result<Option<Update>, String> {
  app
    .updater_builder()
    .endpoints(vec![endpoint])
    .map_err(|e| e.to_string())?
    .timeout(UPDATE_CHECK_TIMEOUT)
    .build()
    .map_err(|e| e.to_string())?
    .check()
    .await
    .map_err(|e| e.to_string())
}

// 新しい版を調べる。共有サーバーは、サーバーに置いた更新ファイル（API0911）が無ければ、
// サーバーと同じ版（server_version）を GitHub Releases から取る（サーバーより新しい版にはしない）
#[tauri::command]
pub async fn check_update(
  server_url: String,
  server_version: Option<String>,
  app: AppHandle,
  pending: State<'_, PendingUpdate>,
) -> Result<Option<UpdateInfo>, String> {
  if updater_pubkey(&app).is_empty() {
    return Err("署名の鍵が設定されていないため、このアプリは更新できません".to_string());
  }
  let mut update = check_endpoint(&app, update_endpoint(&server_url)?).await?;
  let current = app.package_info().version.to_string();
  let shared = !server_url.trim().is_empty();
  if let Some(version) = server_version
    .map(|version| version.trim().to_string())
    .filter(|version| update.is_none() && shared && !version.is_empty() && *version != current)
  {
    update = check_endpoint(&app, release_endpoint_for(&version)?)
      .await
      .map_err(|e| format!("サーバーと同じ版（{version}）を GitHub から取れませんでした（{e}）"))?;
  }
  let info = update.as_ref().map(|update| UpdateInfo {
    version: update.version.clone(),
    current_version: update.current_version.clone(),
    notes: update.body.clone().unwrap_or_default().trim().to_string(),
  });
  *pending.0.lock().unwrap() = update;
  Ok(info)
}

// 新しい版を取ってきて署名を確かめ、入れ替えて再起動する（FN0904-BR06）。
// 取ってくる間は ari-works://update-progress で進み具合を知らせる
#[tauri::command]
pub async fn install_update(app: AppHandle, pending: State<'_, PendingUpdate>) -> Result<(), String> {
  if cfg!(debug_assertions) {
    return Err("開発用のビルドでは更新しません".to_string());
  }
  let update = pending
    .0
    .lock()
    .unwrap()
    .clone()
    .ok_or_else(|| "先に更新を確認してください".to_string())?;
  let progress_app = app.clone();
  let mut downloaded = 0u64;
  let mut last_percent = None;
  update
    .download_and_install(
      move |chunk, total| {
        downloaded += chunk as u64;
        // 進み具合は 1% ごとに知らせる（細かい塊ごとに送らない）
        let percent = total.map(|total| downloaded * 100 / total.max(1));
        if percent.is_none() || percent != last_percent {
          last_percent = percent;
          let _ = progress_app.emit(
            "ari-works://update-progress",
            UpdateProgress { downloaded, total },
          );
        }
      },
      || {},
    )
    .await
    .map_err(|e| e.to_string())?;
  app.restart();
}

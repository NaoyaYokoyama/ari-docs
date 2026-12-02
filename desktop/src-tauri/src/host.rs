// この PC の公開（docs の FN0005）

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, State};

use crate::config::*;
use crate::port::API_PORT;
use crate::workspace::AppData;

// この PC を共有サーバーとして公開しているか（docs の FN0005）
#[derive(Serialize, Clone, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HostStatus {
  // 共有サーバーとして使っている（ログインあり）
  pub shared: bool,
  // ほかの PC からつなげる
  pub published: bool,
  pub port: u16,
  // ほかの PC に伝える URL（PC の名前と IP アドレス。分からなければ空）
  pub urls: Vec<String>,
}

// この PC の名前（Windows は COMPUTERNAME、Linux は /etc/hostname）
pub fn host_name() -> Option<String> {
  std::env::var("COMPUTERNAME")
    .ok()
    .or_else(|| fs::read_to_string("/etc/hostname").ok())
    .or_else(|| std::env::var("HOSTNAME").ok())
    .map(|name| name.trim().to_string())
    .filter(|name| !name.is_empty())
}

// この PC の IP アドレス。UDP の connect は宛先を決めるだけで、何も送らない（外部とは通信しない）
pub fn host_address() -> Option<String> {
  let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
  socket.connect("192.0.2.1:80").ok()?;
  let ip = socket.local_addr().ok()?.ip();
  (!ip.is_loopback() && !ip.is_unspecified()).then(|| ip.to_string())
}

pub fn host_status(config: &DesktopConfig) -> HostStatus {
  let urls = if config.shared_host && config.publish {
    host_name()
      .into_iter()
      .chain(host_address())
      .map(|host| format!("http://{host}:{}", config.host_port))
      .collect()
  } else {
    Vec::new()
  };
  HostStatus {
    shared: config.shared_host,
    published: config.shared_host && config.publish,
    port: if config.shared_host { config.host_port } else { API_PORT },
    urls,
  }
}

// 設定ファイルに書く（exe のフォルダのものは save_config で、書き込めないときの文にする）
pub fn store_config(data: &AppData, path: &Path, config: &DesktopConfig) -> Result<(), String> {
  match &data.app_dir {
    Some(app_dir) => save_config(app_dir, config),
    None => write_config(path, config),
  }
}

// 公開の設定を変えられるか。自分の PC のバックエンドが動いていて、設定ファイルに書き込めること
pub fn host_config(data: &AppData) -> Result<(PathBuf, DesktopConfig), String> {
  let status = data.status.lock().unwrap().clone();
  let Some(path) = data.config_path.clone().filter(|_| status.configured && status.can_change_places) else {
    return Err("この PC の公開の設定を変えられません".to_string());
  };
  let config = load_config_file(&path)?.unwrap_or_default();
  Ok((path, config))
}

// この PC を共有サーバーとして公開する（docs の FN0005）。最初の管理者を登録して、自分の PC のデータ（ユーザー local）を
// その管理者に移し、共有モードで 0.0.0.0 に待ち受けるよう設定してアプリを再起動する。
// 先に設定を書き、データを移せなかったら設定を元に戻す（管理者のいない共有サーバーを公開しないため）
// 自分の PC のデータを移し替え、パスワードを計算するので時間がかかる（UI のスレッドで待たない）
#[tauri::command]
pub async fn publish_host(
  user_id: String,
  display_name: String,
  password: String,
  port: u16,
  app: AppHandle,
  data: State<'_, AppData>,
) -> Result<(), String> {
  let (path, config) = host_config(&data)?;
  if config.shared_host {
    return Err("この PC はもう共有サーバーとして使っています".to_string());
  }
  validate_host_port(port)?;
  let published = DesktopConfig {
    shared_host: true,
    publish: true,
    host_port: port,
    ..config.clone()
  };
  store_config(&data, &path, &published)?;
  if let Err(e) = ari_back::publish_local_data(&user_id, &display_name, &password) {
    store_config(&data, &path, &config)?;
    return Err(e);
  }
  app.request_restart();
  Ok(())
}

// 公開をやめる・また公開する（docs の FN0005-BR06）。共有サーバーとして使ったまま、待ち受けるアドレスだけを変えて再起動する
#[tauri::command]
pub async fn set_publish(publish: bool, app: AppHandle, data: State<'_, AppData>) -> Result<(), String> {
  let (path, mut config) = host_config(&data)?;
  if !config.shared_host {
    return Err("この PC は共有サーバーとして公開していません".to_string());
  }
  config.publish = publish;
  store_config(&data, &path, &config)?;
  app.request_restart();
  Ok(())
}

// 公開のポートを変える（FN0005-BR10）。ほかの PC は場所の URL を直す必要がある。再起動する
#[tauri::command]
pub async fn set_host_port(port: u16, app: AppHandle, data: State<'_, AppData>) -> Result<(), String> {
  let (path, mut config) = host_config(&data)?;
  if !config.shared_host {
    return Err("この PC は共有サーバーとして公開していません".to_string());
  }
  validate_host_port(port)?;
  config.host_port = port;
  store_config(&data, &path, &config)?;
  app.request_restart();
  Ok(())
}

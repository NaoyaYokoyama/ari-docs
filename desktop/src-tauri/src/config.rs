// exe と同じフォルダの config.toml（作業フォルダ・場所・この PC の公開）の読み書き（docs の FN0002・FN0005）

use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::port::API_PORT;

// 使い方。インストーラーか初回起動の画面で選ぶ。今は「起動したときの場所」の古い書き方として読む
// （start_place が無いとき、server なら server_url の共有サーバーで起動する。docs の FN0002-BR20）
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Debug, Default)]
#[serde(rename_all = "lowercase")]
pub enum UseMode {
  // 個人用。バックエンドを同じプロセスで動かす（自分の PC からだけ使える）
  #[default]
  Local,
  // 共有サーバーに接続する。バックエンドは動かさない
  Server,
}

// 登録できる共有サーバーの数（docs の FN0002-BR20）
pub const MAX_SERVERS: usize = 5;
// 場所の名前の長さ
pub const MAX_PLACE_NAME: usize = 20;
// 場所の色（画面の global.css の --place-*）。空は既定の色
pub const PLACE_COLORS: [&str; 6] = ["gray", "blue", "green", "amber", "red", "violet"];
// 起動したときの場所: 前回の場所 / 自分の PC。それ以外は共有サーバーの URL
pub const START_LAST: &str = "last";
pub const START_LOCAL: &str = "local";

// 登録した共有サーバー
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ServerPlace {
  pub name: String,
  // 例: http://ari-server:8080（末尾の / を付けない）
  pub url: String,
  #[serde(default)]
  pub color: String,
}

// 場所（自分の PC と共有サーバー）の設定。画面の設定（場所）で変え、再起動せずに切り替える（docs の FN0002-BR20）
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Places {
  // 自分の PC の名前（空なら「自分の PC」）と色
  pub local_name: String,
  pub local_color: String,
  // 起動したときの場所。last（前回の場所）/ local（自分の PC）/ 共有サーバーの URL
  pub start_place: String,
  pub servers: Vec<ServerPlace>,
}

// exe と同じフォルダに置く設定。自分の PC の作業フォルダと、場所（共有サーバー）を持つ。
// インストーラー（installer-hooks.nsh）は mode・workspace・server_url だけを書く
#[derive(Serialize, Deserialize, Debug, PartialEq, Clone)]
pub struct DesktopConfig {
  // 古い書き方（起動したときの場所）。無ければ個人用（以前の設定ファイルには無いため）
  #[serde(default)]
  pub mode: UseMode,
  // 自分の PC の作業フォルダ。相対パスは exe のフォルダから。"." は exe と同じフォルダ
  #[serde(default = "default_workspace")]
  pub workspace: String,
  // 古い書き方（インストーラーが書く共有サーバーの URL）。読んだら servers に入れる
  #[serde(default, skip_serializing_if = "String::is_empty")]
  pub server_url: String,
  #[serde(default, skip_serializing_if = "String::is_empty")]
  pub local_name: String,
  #[serde(default, skip_serializing_if = "String::is_empty")]
  pub local_color: String,
  #[serde(default, skip_serializing_if = "String::is_empty")]
  pub start_place: String,
  #[serde(default)]
  pub servers: Vec<ServerPlace>,
  // この PC を共有サーバーとして使う（ログインあり。docs の FN0005）。一度公開したら戻さない
  #[serde(default, skip_serializing_if = "is_false")]
  pub shared_host: bool,
  // ほかの PC からつなげる（0.0.0.0 で待ち受ける）。false ならこの PC の中からだけ使える
  #[serde(default, skip_serializing_if = "is_false")]
  pub publish: bool,
  // 公開しているときのポート（既定 8080。FN0005-BR10）
  #[serde(default = "default_host_port", skip_serializing_if = "is_default_host_port")]
  pub host_port: u16,
}

pub fn default_host_port() -> u16 {
  API_PORT
}

pub fn is_default_host_port(port: &u16) -> bool {
  *port == API_PORT
}

// 公開のポートとして使えるか（1024 未満は管理者の権限が要るので使わない）
pub fn validate_host_port(port: u16) -> Result<(), String> {
  if port < 1024 {
    return Err("ポートは 1024〜65535 で指定してください".to_string());
  }
  Ok(())
}

impl DesktopConfig {
  // バックエンドのポートを固定するか（共有サーバーとして使っている PC は決めたポートだけ）
  pub fn fixed_port(&self) -> Option<u16> {
    self.shared_host.then_some(self.host_port)
  }
}

pub fn is_false(value: &bool) -> bool {
  !value
}

impl DesktopConfig {
  // 場所の設定にする。古い書き方（mode・server_url）は、共有サーバーの 1 つ目と起動したときの場所にする。
  // URL の正しくない共有サーバーは使わない
  pub fn places(&self) -> Places {
    let mut servers: Vec<ServerPlace> = Vec::new();
    let legacy = normalize_server_url(&self.server_url).ok();
    if let Some(url) = &legacy {
      if !self.servers.iter().any(|server| normalize_server_url(&server.url).ok().as_ref() == Some(url)) {
        servers.push(ServerPlace {
          name: "共有サーバー".to_string(),
          url: url.clone(),
          color: String::new(),
        });
      }
    }
    for server in &self.servers {
      if let Ok(url) = normalize_server_url(&server.url) {
        if servers.len() < MAX_SERVERS && !servers.iter().any(|s| s.url == url) {
          servers.push(ServerPlace {
            url,
            ..server.clone()
          });
        }
      }
    }
    let start_place = if !self.start_place.is_empty() {
      self.start_place.clone()
    } else if self.mode == UseMode::Server && legacy.is_some() {
      legacy.unwrap()
    } else {
      START_LAST.to_string()
    };
    let start_place = if start_place == START_LAST
      || start_place == START_LOCAL
      || servers.iter().any(|server| server.url == start_place)
    {
      start_place
    } else {
      START_LAST.to_string()
    };
    Places {
      local_name: self.local_name.clone(),
      local_color: self.local_color.clone(),
      start_place,
      servers,
    }
  }

  // 場所を書き込む（古い書き方は消す）
  pub fn set_places(&mut self, places: Places) {
    self.mode = UseMode::Local;
    self.server_url = String::new();
    self.local_name = places.local_name;
    self.local_color = places.local_color;
    self.start_place = places.start_place;
    self.servers = places.servers;
  }
}

// 画面から受け取った場所を確かめて整える
pub fn validate_places(places: Places) -> Result<Places, String> {
  let name = |value: &str, label: &str| -> Result<String, String> {
    let value = value.trim();
    if value.chars().count() > MAX_PLACE_NAME {
      return Err(format!("{label}は {MAX_PLACE_NAME} 文字までにしてください"));
    }
    Ok(value.to_string())
  };
  let color = |value: &str| -> Result<String, String> {
    if value.is_empty() || PLACE_COLORS.contains(&value) {
      Ok(value.to_string())
    } else {
      Err(format!("色が正しくありません: {value}"))
    }
  };
  if places.servers.len() > MAX_SERVERS {
    return Err(format!("共有サーバーは {MAX_SERVERS} つまで登録できます"));
  }
  let mut servers: Vec<ServerPlace> = Vec::new();
  for server in &places.servers {
    let url = normalize_server_url(&server.url)?;
    if servers.iter().any(|s| s.url == url) {
      return Err(format!("同じ共有サーバーが 2 つあります: {url}"));
    }
    let server_name = name(&server.name, "共有サーバーの名前")?;
    if server_name.is_empty() {
      return Err(format!("共有サーバーの名前を入力してください: {url}"));
    }
    servers.push(ServerPlace {
      name: server_name,
      url,
      color: color(&server.color)?,
    });
  }
  let start_place = places.start_place.trim().to_string();
  if start_place != START_LAST
    && start_place != START_LOCAL
    && !servers.iter().any(|server| server.url == start_place)
  {
    return Err("起動したときの場所が正しくありません".to_string());
  }
  Ok(Places {
    local_name: name(&places.local_name, "自分の PC の名前")?,
    local_color: color(&places.local_color)?,
    start_place,
    servers,
  })
}

pub fn default_workspace() -> String {
  ".".to_string()
}

impl Default for DesktopConfig {
  fn default() -> Self {
    Self {
      mode: UseMode::Local,
      workspace: default_workspace(),
      server_url: String::new(),
      local_name: String::new(),
      local_color: String::new(),
      start_place: String::new(),
      servers: Vec::new(),
      shared_host: false,
      publish: false,
      host_port: API_PORT,
    }
  }
}

pub const CONFIG_HEADER: &str = "\
# ari-works の設定
# workspace: 自分の PC の作業フォルダ（folder/ と .ari-works/ を置く場所）。相対パスは exe のフォルダから。\".\" は exe と同じフォルダ
# local_name・local_color: 自分の PC の名前と色
# start_place: 起動したときの場所（last: 前回の場所 / local: 自分の PC / 共有サーバーの URL）
# [[servers]]: 共有サーバー（name・url・color。5 つまで）。アプリの設定画面の「場所」で変えられる
# mode・server_url: 古い書き方（インストーラーが書く）。server なら server_url の共有サーバーで起動する
# shared_host: この PC を共有サーバーとして使う（ログインあり）。publish: ほかの PC からつなげる。host_port: そのポート（既定 8080）。設定画面の「この PC の公開」で変える
";


pub fn write_config(path: &Path, config: &DesktopConfig) -> Result<(), String> {
  let text = toml::to_string(config).map_err(|e| format!("設定の保存に失敗しました: {e}"))?;
  fs::write(path, format!("{CONFIG_HEADER}{text}"))
    .map_err(|e| format!("設定の保存に失敗しました（{}）: {e}", path.display()))
}

// exe のフォルダの config.toml を読む。無ければ None（初回起動。使い方を選ぶ画面を出す）
pub fn load_config(app_dir: &Path) -> Result<Option<DesktopConfig>, String> {
  load_config_file(&app_dir.join("config.toml"))
}

pub fn load_config_file(path: &Path) -> Result<Option<DesktopConfig>, String> {
  if !path.exists() {
    return Ok(None);
  }
  let text = fs::read_to_string(path)
    .map_err(|e| format!("設定を読めません（{}）: {e}", path.display()))?;
  toml::from_str(&text)
    .map(Some)
    .map_err(|e| format!("設定を読めません（{}）: {e}", path.display()))
}

// 設定を保存する。exe のフォルダに書き込めなければ、その旨のエラーにする
pub fn save_config(app_dir: &Path, config: &DesktopConfig) -> Result<(), String> {
  write_config(&app_dir.join("config.toml"), config).map_err(|_| {
    format!(
      "exe のフォルダに書き込めません: {}。書き込めるフォルダに ari-works をフォルダごと置いてください。",
      app_dir.display()
    )
  })
}

// 共有サーバーの URL を確かめて整える（前後の空白と末尾の / を取り除く）
pub fn normalize_server_url(url: &str) -> Result<String, String> {
  let url = url.trim().trim_end_matches('/');
  let rest = url
    .strip_prefix("http://")
    .or_else(|| url.strip_prefix("https://"))
    .ok_or_else(|| "URL は http:// か https:// で始めてください".to_string())?;
  if rest.is_empty() || rest.contains(['/', ' ', '?', '#']) {
    return Err("URL は「http://サーバー名:ポート」の形で入力してください".to_string());
  }
  Ok(url.to_string())
}

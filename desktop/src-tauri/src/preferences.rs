// 個人の設定（preferences.json。docs の FN0701-BR15）

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use tauri::State;

use crate::workspace::AppData;

// 個人の設定（配色・文字の大きさ・Vim など。docs の FN0701-BR15）。設定ファイル（config.toml）と同じフォルダの
// preferences.json に、画面の localStorage の値（キー → 文字列）をそのまま保存する。どの場所（自分の PC・共有サーバー）でも
// 同じものを使い、共有サーバーには送らない。アプリを入れ直す・画面の保存場所が消えても残るように、この PC の ari-works に置く
pub const PREFERENCES_FILE: &str = "preferences.json";
// 画面から送られる大きさの上限（壊れた値で大きなファイルを書かないように）
pub const MAX_PREFERENCES_BYTES: usize = 1024 * 1024;

pub fn preferences_path(data: &AppData) -> Option<PathBuf> {
  data.config_path.as_ref()?.parent().map(|dir| dir.join(PREFERENCES_FILE))
}

pub fn read_preferences(path: &Path) -> HashMap<String, String> {
  fs::read_to_string(path)
    .ok()
    .and_then(|text| serde_json::from_str(&text).ok())
    .unwrap_or_default()
}

pub fn write_preferences(path: &Path, values: &HashMap<String, String>) -> Result<(), String> {
  let text = serde_json::to_string_pretty(values).map_err(|e| e.to_string())?;
  if text.len() > MAX_PREFERENCES_BYTES {
    return Err("個人の設定が大きすぎます".to_string());
  }
  // 途中で止まっても壊れないよう、別の名前で書いてから置き換える
  let partial = path.with_extension("json.partial");
  fs::write(&partial, text).map_err(|e| format!("個人の設定を保存できません: {e}"))?;
  fs::rename(&partial, path).map_err(|e| format!("個人の設定を保存できません: {e}"))
}

// 個人の設定を読む。まだ無ければ空（画面は今の localStorage をそのまま使い、次に保存する）
#[tauri::command]
pub fn load_preferences(data: State<AppData>) -> HashMap<String, String> {
  preferences_path(&data).map(|path| read_preferences(&path)).unwrap_or_default()
}

#[tauri::command]
pub async fn save_preferences(values: HashMap<String, String>, data: State<'_, AppData>) -> Result<(), String> {
  let Some(path) = preferences_path(&data) else {
    return Err("個人の設定を保存できません".to_string());
  };
  write_preferences(&path, &values)
}

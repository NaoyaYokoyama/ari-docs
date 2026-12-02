// OS の通知（タスクの期限・時報・ポモドーロタイマー）

use tauri::AppHandle;

// OS の通知を出す（タスクの期限 FN0602-BR13・時報 FN1003）。画面から権限なしで呼べるよう、プラグインの JS ではなくこのコマンドを通す。
// sound が true なら OS の通知の音を鳴らす（無い・false なら鳴らさない。Windows は音を決めないと鳴らない）
#[tauri::command]
pub fn notify(title: String, body: String, sound: Option<bool>, app: AppHandle) -> Result<(), String> {
  use tauri_plugin_notification::NotificationExt;
  let mut builder = app.notification().builder().title(title).body(body);
  if sound == Some(true) {
    builder = builder.sound(NOTIFY_SOUND);
  }
  builder.show().map_err(|error| format!("通知を出せませんでした: {error}"))
}

// 通知の音の名前（Windows はトーストの音、Linux は freedesktop の音の名前、macOS は既定の音）
#[cfg(windows)]
pub const NOTIFY_SOUND: &str = "Reminder";
#[cfg(target_os = "linux")]
pub const NOTIFY_SOUND: &str = "message-new-instant";
#[cfg(target_os = "macos")]
pub const NOTIFY_SOUND: &str = "default";

// ウィンドウの中のタブ（FN0301-BR42）。ブラウザと同じように、1 つのウィンドウに画面（webview）をいくつも持ち、
// 選んでいるタブの画面だけを見せる。タブはそれぞれが今までの「新しいウィンドウ」と同じ 1 つの画面なので、
// 画面の中の動き（ショートカット・保存していない変更・開いたファイルの見張り）はそのまま使える。
// タブの帯は各タブの画面が描く（ここはタブの並び・選んでいるタブを覚えて、変わったら知らせるだけ）。
// ウィンドウは中身の無い窓（Window）にタブの画面を子として足す（Tauri の unstable の機能）
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{
  window::Color, AppHandle, Emitter, EventTarget, LogicalPosition, LogicalSize, Manager, Runtime,
  Theme, Url, Webview, WebviewBuilder, WebviewUrl, Window, WindowBuilder,
};

// タブが変わったとき（並び・選んでいるタブ・題）にそのウィンドウのタブへ送る
pub const TABS_EVENT: &str = "ari-docs://tabs";
// 閉じる前の確かめ: 各タブに理由（保存していない変更など）を聞く・選んでいるタブに確かめさせる
const CLOSE_CHECK_EVENT: &str = "ari-docs://close-check";
const CONFIRM_CLOSE_EVENT: &str = "ari-docs://confirm-close";
// タブを選んだとき、そのタブに知らせる（一覧を読み直すなど。窓に戻ってきたときと同じ）
const ACTIVATED_EVENT: &str = "ari-docs://tab-activated";

// 閉じたタブを開き直す（Ctrl+Shift+T）ために覚えておく数（ウィンドウごと）
const CLOSED_KEEP: usize = 20;
// 閉じる前に各タブの答えを待つ時間。答えないタブ（読み込み中など）は、確かめることが無いものとする
const CLOSE_CHECK_WAIT: Duration = Duration::from_millis(1500);

static NEXT_WINDOW: AtomicU64 = AtomicU64::new(1);
static NEXT_TAB: AtomicU64 = AtomicU64::new(0);
static NEXT_CHECK: AtomicU64 = AtomicU64::new(1);

struct Tab {
  label: String,
  title: String,
  // 開いたタブ（Ctrl+クリックなど）。続けて開いたものを、開いたタブの右に順に並べるため
  opener: Option<String>,
}

#[derive(Default)]
struct WindowTabs {
  tabs: Vec<Tab>,
  active: String,
  // 閉じたタブの画面のパス（新しいものが後ろ）
  closed: Vec<String>,
}

#[derive(Default)]
pub struct Tabs {
  windows: Mutex<HashMap<String, WindowTabs>>,
  // 閉じる前の確かめの答えの受け口（番号 → 受け口）
  checks: Mutex<HashMap<u64, mpsc::Sender<(String, Vec<String>)>>>,
  // 画面の配色が暗いか（画面が知らせる。まだなら None で OS に合わせる）。新しいウィンドウ・タブの下地の色に使う
  dark: Mutex<Option<bool>>,
  // ほかのウィンドウの帯へ落としたタブ（タブ → 移す先のウィンドウと位置）。ドラッグが終わってから移す（move_tab）
  pending_moves: Mutex<HashMap<String, (String, usize)>>,
}

// 画面の背景（global.css の --background。ライト oklch(1 0 0)・ダーク oklch(0.145 0 0)）。
// ウィンドウとタブの画面の下地をこの色にして、新しいタブが描き終わるまでの間に黒や白が見えないようにする
fn background(dark: bool) -> Color {
  if dark {
    Color(10, 10, 10, 255)
  } else {
    Color(255, 255, 255, 255)
  }
}

fn current_dark<R: Runtime>(app: &AppHandle<R>, window: Option<&Window<R>>) -> bool {
  if let Some(dark) = *lock(&app.state::<Tabs>().dark) {
    return dark;
  }
  window.and_then(|window| window.theme().ok()).is_some_and(|theme| theme == Theme::Dark)
}

// 起動したとき（画面が知らせる前）に、保存した配色を入れる（lib.rs。「OS に合わせる」なら呼ばない）
pub fn set_initial_dark<R: Runtime>(app: &AppHandle<R>, dark: bool) {
  *lock(&app.state::<Tabs>().dark) = Some(dark);
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TabInfo {
  label: String,
  title: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TabList {
  tabs: Vec<TabInfo>,
  active: String,
  // 閉じたタブを開き直せるか
  can_reopen: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CloseCheck {
  id: u64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ConfirmClose {
  reasons: Vec<String>,
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
  mutex.lock().unwrap_or_else(|e| e.into_inner())
}

// 画面の中のパスか（ほかのサイト・アプリの外を開かせない）。
// URL の決まりでは「\」も「/」と同じに読まれる（「/\\example.com」は「//example.com」＝ほかのサイト）ので、「\」と制御文字も断る
fn check_url(url: &str) -> Result<(), String> {
  if !url.starts_with('/') || url.starts_with("//") || url.contains('\\') || url.chars().any(char::is_control) {
    return Err("開く画面が正しくありません".into());
  }
  Ok(())
}

// アプリの画面（同梱の画面・開発時の Vite）か。PDF のプレビュー（blob:）と空のページも画面の中のもの
fn is_app_url(url: &Url) -> bool {
  match url.scheme() {
    "tauri" => url.host_str() == Some("localhost"),
    "http" | "https" => {
      url.host_str() == Some("tauri.localhost")
        || (cfg!(debug_assertions) && url.host_str() == Some("localhost") && url.port() == Some(5173))
    }
    "blob" | "about" => true,
    _ => false,
  }
}

// 本文などの外のリンク（http・https・mail）は、アプリの中では開かず OS の既定のブラウザ・メールで開く。
// アプリの窓にはアドレスの欄が無いので、ほかのサイトを中で開くと ari-docs の画面と見分けられない（偽の入力画面でパスワードを聞くなど）
fn open_outside(url: &Url) {
  if matches!(url.scheme(), "http" | "https" | "mailto") {
    if let Err(e) = open::that_detached(url.as_str()) {
      log::warn!("外のリンクを開けませんでした: {e}");
    }
  }
}

// 新しいタブを入れる位置。開いたタブの右、そのタブから続けて開いたものの後ろ（ブラウザと同じ）。開いたタブが無ければ一番右
fn insert_index(tabs: &[Tab], opener: Option<&str>) -> usize {
  match opener.and_then(|opener| tabs.iter().position(|tab| tab.label == opener)) {
    Some(at) => {
      let mut index = at + 1;
      while index < tabs.len() && tabs[index].opener.as_deref() == opener {
        index += 1;
      }
      index
    }
    None => tabs.len(),
  }
}

// タブを並びから外す（2 つ以上あるとき）。選んでいたタブなら、右（無ければ左）を選ぶ
fn remove_tab(state: &mut WindowTabs, label: &str) {
  let Some(index) = state.tabs.iter().position(|tab| tab.label == label) else {
    return;
  };
  state.tabs.remove(index);
  for tab in state.tabs.iter_mut().filter(|tab| tab.opener.as_deref() == Some(label)) {
    tab.opener = None;
  }
  if state.active == label && !state.tabs.is_empty() {
    state.active = state.tabs[index.min(state.tabs.len() - 1)].label.clone();
  }
}

// タブのあるウィンドウとそのタブの並び
fn list_of(state: &WindowTabs) -> TabList {
  TabList {
    tabs: state
      .tabs
      .iter()
      .map(|tab| TabInfo {
        label: tab.label.clone(),
        title: tab.title.clone(),
      })
      .collect(),
    active: state.active.clone(),
    can_reopen: !state.closed.is_empty(),
  }
}

fn window_of_tab(tabs: &Tabs, label: &str) -> Option<String> {
  lock(&tabs.windows)
    .iter()
    .find(|(_, state)| state.tabs.iter().any(|tab| tab.label == label))
    .map(|(window, _)| window.clone())
}

// ウィンドウのタブすべてに今の並びを送る。ウィンドウの題はいつも「ari-docs」（画面の名前はタブに出ているため。
// 2026-11-30 のユーザーの判断）
fn publish<R: Runtime>(app: &AppHandle<R>, window_label: &str) {
  let list = {
    let tabs = app.state::<Tabs>();
    let windows = lock(&tabs.windows);
    let Some(state) = windows.get(window_label) else {
      return;
    };
    list_of(state)
  };
  for tab in &list.tabs {
    let _ = app.emit_to(EventTarget::webview(&tab.label), TABS_EVENT, list.clone());
  }
}

// 選んだタブだけを見せる（先に見せてから隠す。間に何も無い画面が見えないように）
fn show_only<R: Runtime>(app: &AppHandle<R>, window_label: &str, active: &str) {
  let labels: Vec<String> = {
    let tabs = app.state::<Tabs>();
    let windows = lock(&tabs.windows);
    windows
      .get(window_label)
      .map(|state| state.tabs.iter().map(|tab| tab.label.clone()).collect())
      .unwrap_or_default()
  };
  if let Some(webview) = app.get_webview(active) {
    let _ = webview.show();
    let _ = webview.set_focus();
  }
  for label in labels.iter().filter(|label| label.as_str() != active) {
    if let Some(webview) = app.get_webview(label) {
      let _ = webview.hide();
    }
  }
  let _ = app.emit_to(EventTarget::webview(active), ACTIVATED_EVENT, ());
}

// ウィンドウにタブ（画面）を 1 つ足す。active なら選ぶ。opener は開いたタブ（その右に並べる）
fn add_tab<R: Runtime>(
  app: &AppHandle<R>,
  window: &Window<R>,
  url: &str,
  opener: Option<&str>,
  active: bool,
) -> Result<String, String> {
  check_url(url)?;
  let label = format!("tab-{}", NEXT_TAB.fetch_add(1, Ordering::Relaxed));
  let size = window
    .inner_size()
    .and_then(|size| Ok(size.to_logical::<f64>(window.scale_factor()?)))
    .map_err(|e| format!("タブを開けません: {e}"))?;
  let builder = WebviewBuilder::new(&label, WebviewUrl::App(url.into()))
    .auto_resize()
    // 描き終わるまでの下地を画面の背景の色にする（暗転させない）
    .background_color(background(current_dark(app, Some(window))))
    // OS のファイルのドロップを画面に届ける（tauri.conf.json の dragDropEnabled: false と同じ）
    .disable_drag_drop_handler()
    // タブの中はアプリの画面だけ。外のリンクは OS のブラウザで開く（open_outside）
    .on_navigation(|url| {
      let inside = is_app_url(url);
      if !inside {
        open_outside(url);
      }
      inside
    })
    // target="_blank" のリンク・window.open で、アプリの外の窓（アドレスの欄の無い窓）を作らせない
    .on_new_window(|url, _| {
      open_outside(&url);
      tauri::webview::NewWindowResponse::Deny
    });
  // 画面を作る前に並びに入れる。画面がすぐ読み込まれて題（set_tab_title）を送ってきたときに、
  // まだ並びに無いと題を捨ててしまい、タブが「読み込み中…」のままになるため
  {
    let tabs = app.state::<Tabs>();
    let mut windows = lock(&tabs.windows);
    let state = windows.entry(window.label().to_string()).or_default();
    let index = insert_index(&state.tabs, opener);
    state.tabs.insert(
      index,
      Tab {
        label: label.clone(),
        title: String::new(),
        opener: opener.map(str::to_string),
      },
    );
    if active || state.active.is_empty() {
      state.active = label.clone();
    }
  }
  if let Err(e) = window.add_child(
    builder,
    LogicalPosition::new(0.0, 0.0),
    LogicalSize::new(size.width, size.height),
  ) {
    let tabs = app.state::<Tabs>();
    let mut windows = lock(&tabs.windows);
    if let Some(state) = windows.get_mut(window.label()) {
      state.tabs.retain(|tab| tab.label != label);
      if state.active == label {
        state.active = state.tabs.first().map(|tab| tab.label.clone()).unwrap_or_default();
      }
    }
    return Err(format!("タブを開けません: {e}"));
  }
  let active_label = {
    let tabs = app.state::<Tabs>();
    let windows = lock(&tabs.windows);
    windows.get(window.label()).map(|state| state.active.clone()).unwrap_or_default()
  };
  show_only(app, window.label(), &active_label);
  publish(app, window.label());
  Ok(label)
}

// 新しいウィンドウを作り、url のタブを 1 つ開く。label を渡さなければ win-<番号>
pub fn create_window<R: Runtime>(
  app: &AppHandle<R>,
  label: Option<&str>,
  url: &str,
) -> Result<(), String> {
  check_url(url)?;
  // 今の窓から少しずらして開く（重なって見分けにくくならないように）
  let position = app
    .windows()
    .values()
    .find(|window| window.is_focused().unwrap_or(false))
    .and_then(|window| {
      let scale = window.scale_factor().ok()?;
      let position = window.outer_position().ok()?.to_logical::<f64>(scale);
      Some(LogicalPosition::new(position.x + 32.0, position.y + 32.0))
    });
  let window = build_window(app, label, position, LogicalSize::new(1200.0, 800.0))?;
  add_tab(app, &window, url, None, true).map(|_| ())
}

// 中身の無いウィンドウを作る。label を渡さなければ win-<番号>
fn build_window<R: Runtime>(
  app: &AppHandle<R>,
  label: Option<&str>,
  position: Option<LogicalPosition<f64>>,
  size: LogicalSize<f64>,
) -> Result<Window<R>, String> {
  let label = label
    .map(str::to_string)
    .unwrap_or_else(|| format!("win-{}", NEXT_WINDOW.fetch_add(1, Ordering::Relaxed)));
  let mut builder = WindowBuilder::new(app, &label)
    .title("ari-docs")
    .inner_size(size.width, size.height)
    .resizable(true)
    // OS の枠は出さず、タブの帯がアプリの名前・ ─ □ × を描く（ブラウザと同じ。画面の WindowFrame.tsx）
    .decorations(false)
    // タブの画面ができるまでの下地（暗転させない）。OS に合わせる配色でまだ画面が知らせていなければ、作った後に合わせる
    .background_color(background(current_dark(app, None)));
  if let Some(position) = position {
    builder = builder.position(position.x, position.y);
  }
  let window = builder.build().map_err(|e| format!("新しいウィンドウを開けません: {e}"))?;
  if lock(&app.state::<Tabs>().dark).is_none() && current_dark(app, Some(&window)) {
    let _ = window.set_background_color(Some(background(true)));
  }
  Ok(window)
}

// タブを別のウィンドウへ移す（帯のドラッグ。ブラウザと同じ）。画面（webview）をそのまま移すので、
// 保存していない変更・開いたファイルの見張りもそのまま。index が無ければ一番右。元のウィンドウのタブが無くなれば閉じる
fn transfer_tab<R: Runtime>(
  app: &AppHandle<R>,
  label: &str,
  to: &Window<R>,
  index: Option<usize>,
) -> Result<(), String> {
  let tabs = app.state::<Tabs>();
  let Some(from_label) = window_of_tab(&tabs, label) else {
    return Ok(());
  };
  if from_label == to.label() {
    return Ok(());
  }
  let webview = app.get_webview(label).ok_or_else(|| "タブが見つかりません".to_string())?;
  webview.reparent(to).map_err(|e| format!("タブを移せません: {e}"))?;
  if let Ok(size) = to.inner_size().and_then(|size| Ok(size.to_logical::<f64>(to.scale_factor()?))) {
    let _ = webview.set_position(LogicalPosition::new(0.0, 0.0));
    let _ = webview.set_size(LogicalSize::new(size.width, size.height));
  }
  let emptied = {
    let mut windows = lock(&tabs.windows);
    let title = windows
      .get(&from_label)
      .and_then(|state| state.tabs.iter().find(|tab| tab.label == label))
      .map(|tab| tab.title.clone())
      .unwrap_or_default();
    let emptied = match windows.get_mut(&from_label) {
      Some(state) => {
        remove_tab(state, label);
        state.tabs.is_empty()
      }
      None => true,
    };
    let state = windows.entry(to.label().to_string()).or_default();
    let index = index.unwrap_or(state.tabs.len()).min(state.tabs.len());
    state.tabs.insert(
      index,
      Tab {
        label: label.to_string(),
        title,
        opener: None,
      },
    );
    state.active = label.to_string();
    emptied
  };
  show_only(app, to.label(), label);
  publish(app, to.label());
  let _ = to.set_focus();
  if emptied {
    if let Some(window) = app.get_window(&from_label) {
      let _ = window.destroy();
    }
  } else {
    let active = lock(&tabs.windows)
      .get(&from_label)
      .map(|state| state.active.clone())
      .unwrap_or_default();
    show_only(app, &from_label, &active);
    publish(app, &from_label);
  }
  Ok(())
}

// 点（画面の座標）がウィンドウの中か
fn window_contains<R: Runtime>(window: &Window<R>, x: f64, y: f64) -> bool {
  let (Ok(position), Ok(size)) = (window.outer_position(), window.outer_size()) else {
    return false;
  };
  let (left, top) = (position.x as f64, position.y as f64);
  x >= left && y >= top && x < left + size.width as f64 && y < top + size.height as f64
}

// ウィンドウが閉じたら、そのタブを忘れる
pub fn forget_window<R: Runtime>(app: &AppHandle<R>, window_label: &str) {
  lock(&app.state::<Tabs>().windows).remove(window_label);
}

// タブを閉じる。最後のタブならウィンドウを閉じる。選んでいたタブなら右（無ければ左）を選ぶ
fn close_tab_now<R: Runtime>(app: &AppHandle<R>, label: &str) -> Result<(), String> {
  let tabs = app.state::<Tabs>();
  let Some(window_label) = window_of_tab(&tabs, label) else {
    return Ok(());
  };
  let url = app.get_webview(label).and_then(|webview| webview.url().ok()).map(|url| {
    let mut path = url.path().to_string();
    if let Some(query) = url.query() {
      path.push('?');
      path.push_str(query);
    }
    path
  });
  let last = {
    let mut windows = lock(&tabs.windows);
    let Some(state) = windows.get_mut(&window_label) else {
      return Ok(());
    };
    if state.tabs.len() <= 1 {
      true
    } else {
      remove_tab(state, label);
      if let Some(url) = url {
        state.closed.push(url);
        if state.closed.len() > CLOSED_KEEP {
          state.closed.remove(0);
        }
      }
      false
    }
  };
  if last {
    if let Some(window) = app.get_window(&window_label) {
      window.destroy().map_err(|e| format!("ウィンドウを閉じられません: {e}"))?;
    }
    return Ok(());
  }
  let active = {
    let windows = lock(&tabs.windows);
    windows.get(&window_label).map(|state| state.active.clone()).unwrap_or_default()
  };
  show_only(app, &window_label, &active);
  if let Some(webview) = app.get_webview(label) {
    webview.close().map_err(|e| format!("タブを閉じられません: {e}"))?;
  }
  publish(app, &window_label);
  Ok(())
}

// タブに、閉じる前に確かめること（保存していない変更など）を聞く。答えはタブの画面の文
async fn close_reasons<R: Runtime>(app: &AppHandle<R>, labels: Vec<String>) -> Vec<String> {
  if labels.is_empty() {
    return Vec::new();
  }
  let id = NEXT_CHECK.fetch_add(1, Ordering::Relaxed);
  let (sender, receiver) = mpsc::channel();
  lock(&app.state::<Tabs>().checks).insert(id, sender);
  for label in &labels {
    let _ = app.emit_to(EventTarget::webview(label), CLOSE_CHECK_EVENT, CloseCheck { id });
  }
  let count = labels.len();
  let answers = tauri::async_runtime::spawn_blocking(move || {
    let deadline = Instant::now() + CLOSE_CHECK_WAIT;
    let mut answers = Vec::new();
    while answers.len() < count {
      let Some(left) = deadline.checked_duration_since(Instant::now()) else {
        break;
      };
      match receiver.recv_timeout(left) {
        Ok(answer) => answers.push(answer),
        Err(_) => break,
      }
    }
    answers
  })
  .await
  .unwrap_or_default();
  lock(&app.state::<Tabs>().checks).remove(&id);
  let mut reasons: Vec<String> = Vec::new();
  for (_, texts) in answers {
    for text in texts {
      if !reasons.contains(&text) {
        reasons.push(text);
      }
    }
  }
  reasons
}

// ウィンドウの ×（閉じる）を押したとき。確かめることがあれば選んでいるタブに確かめさせ、無ければ閉じる
pub fn request_close_window<R: Runtime>(app: &AppHandle<R>, window_label: &str) {
  let (labels, active) = {
    let tabs = app.state::<Tabs>();
    let windows = lock(&tabs.windows);
    match windows.get(window_label) {
      Some(state) => (
        state.tabs.iter().map(|tab| tab.label.clone()).collect::<Vec<_>>(),
        state.active.clone(),
      ),
      None => (Vec::new(), String::new()),
    }
  };
  let app = app.clone();
  let window_label = window_label.to_string();
  tauri::async_runtime::spawn(async move {
    let reasons = close_reasons(&app, labels).await;
    if reasons.is_empty() {
      if let Some(window) = app.get_window(&window_label) {
        let _ = window.destroy();
      }
    } else {
      let _ = app.emit_to(EventTarget::webview(&active), CONFIRM_CLOSE_EVENT, ConfirmClose { reasons });
    }
  });
}

// アプリを起動したときの最初のウィンドウ（main）
pub fn create_main_window<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
  create_window(app, Some("main"), "/")
}

// ---- 画面から呼ぶコマンド ----

// 画面の配色が変わった（theme.ts）。開いているウィンドウ・タブの下地も合わせる
#[tauri::command]
pub fn set_theme_dark(dark: bool, app: AppHandle) {
  {
    let tabs = app.state::<Tabs>();
    let mut current = lock(&tabs.dark);
    if *current == Some(dark) {
      return;
    }
    *current = Some(dark);
  }
  let color = Some(background(dark));
  for window in app.windows().values() {
    let _ = window.set_background_color(color);
  }
  for webview in app.webviews().values() {
    let _ = webview.set_background_color(color);
  }
}

// 呼んだタブのウィンドウのタブの並び
#[tauri::command]
pub fn tab_list(webview: Webview, tabs: tauri::State<'_, Tabs>) -> Option<TabList> {
  let windows = lock(&tabs.windows);
  windows
    .values()
    .find(|state| state.tabs.iter().any(|tab| tab.label == webview.label()))
    .map(list_of)
}

// 新しいタブを開く（Ctrl+T・Ctrl+クリック・中ボタンのクリック）。active なら開いたタブを選ぶ
#[tauri::command]
pub async fn open_tab(url: String, active: bool, webview: Webview, app: AppHandle) -> Result<(), String> {
  let window = webview.window();
  add_tab(&app, &window, &url, Some(webview.label()), active).map(|_| ())
}

// 新しいウィンドウを開く（FN0301-BR36）。url は画面の中のパス（例: "/?page=%2Ffolder&place=local"。app/windows.ts）。
// 窓は同じアプリの画面で、同じバックエンド・設定を使う。Windows で窓を作るときは非同期のコマンドにする（同期だと止まる）
#[tauri::command]
pub async fn open_window(url: String, app: AppHandle) -> Result<(), String> {
  create_window(&app, None, &url)
}

// タブを選ぶ
#[tauri::command]
pub fn activate_tab(label: String, app: AppHandle) {
  let tabs = app.state::<Tabs>();
  let Some(window_label) = window_of_tab(&tabs, &label) else {
    return;
  };
  if let Some(state) = lock(&tabs.windows).get_mut(&window_label) {
    state.active = label.clone();
  }
  show_only(&app, &window_label, &label);
  publish(&app, &window_label);
}

// 呼んだタブから数えて step 個となりのタブを選ぶ（Ctrl+Tab は 1、Ctrl+Shift+Tab は -1。端は反対の端へ）
#[tauri::command]
pub fn step_tab(step: i64, webview: Webview, app: AppHandle) {
  let target = {
    let tabs = app.state::<Tabs>();
    let windows = lock(&tabs.windows);
    windows.values().find_map(|state| {
      let at = state.tabs.iter().position(|tab| tab.label == webview.label())? as i64;
      let count = state.tabs.len() as i64;
      Some(state.tabs[(at + step).rem_euclid(count) as usize].label.clone())
    })
  };
  if let Some(label) = target {
    activate_tab(label, app);
  }
}

// 何番目のタブを選ぶ（Ctrl+1〜8）。-1 なら一番右（Ctrl+9）
#[tauri::command]
pub fn select_tab(index: i64, webview: Webview, app: AppHandle) {
  let target = {
    let tabs = app.state::<Tabs>();
    let windows = lock(&tabs.windows);
    windows.values().find_map(|state| {
      state.tabs.iter().find(|tab| tab.label == webview.label())?;
      let tab = if index < 0 { state.tabs.last() } else { state.tabs.get(index as usize) };
      tab.map(|tab| tab.label.clone())
    })
  };
  if let Some(label) = target {
    activate_tab(label, app);
  }
}

// タブの題（画面の名前。帯とウィンドウの題に出す）
#[tauri::command]
pub fn set_tab_title(title: String, webview: Webview, app: AppHandle) {
  let title: String = title.chars().take(100).collect();
  let window_label = {
    let tabs = app.state::<Tabs>();
    let mut windows = lock(&tabs.windows);
    windows.iter_mut().find_map(|(window_label, state)| {
      let tab = state.tabs.iter_mut().find(|tab| tab.label == webview.label())?;
      if tab.title == title {
        return None;
      }
      tab.title = title.clone();
      Some(window_label.clone())
    })
  };
  if let Some(window_label) = window_label {
    publish(&app, &window_label);
  }
}

// タブを並べ替える（帯でドラッグ）
#[tauri::command]
pub async fn move_tab(label: String, index: usize, webview: Webview, app: AppHandle) -> Result<(), String> {
  let tabs = app.state::<Tabs>();
  let Some(window_label) = window_of_tab(&tabs, &label) else {
    return Ok(());
  };
  // ほかのウィンドウの帯へ落としたら、そのウィンドウへ移す。ただし移すのはドラッグが終わってから
  // （元のタブがまだドラッグの途中で画面を付け替えると、Windows では固まることがあるため。tab_drag_end が移す）。
  // ドラッグの終わりが届かなかったときのために、少し待っても残っていればここで移す
  let target = webview.window();
  if target.label() != window_label {
    lock(&tabs.pending_moves).insert(label.clone(), (target.label().to_string(), index));
    let app = app.clone();
    std::thread::spawn(move || {
      std::thread::sleep(Duration::from_millis(1500));
      let _ = run_pending_move(&app, &label);
    });
    return Ok(());
  }
  if let Some(state) = lock(&tabs.windows).get_mut(&window_label) {
    if let Some(from) = state.tabs.iter().position(|tab| tab.label == label) {
      let mut tab = state.tabs.remove(from);
      tab.opener = None;
      let index = index.min(state.tabs.len());
      state.tabs.insert(index, tab);
    }
  }
  publish(&app, &window_label);
  Ok(())
}

// ほかのウィンドウの帯へ落としたタブを移す（まだなら）。移したら true
fn run_pending_move<R: Runtime>(app: &AppHandle<R>, label: &str) -> Result<bool, String> {
  let Some((window_label, index)) = lock(&app.state::<Tabs>().pending_moves).remove(label) else {
    return Ok(false);
  };
  let Some(target) = app.get_window(&window_label) else {
    return Ok(false);
  };
  transfer_tab(app, label, &target, Some(index))?;
  Ok(true)
}

// タブのドラッグが終わったとき（元のタブが呼ぶ。ブラウザと同じ）。ほかのウィンドウの帯へ落としていればそこへ移す。
// どの帯にも落とさなかったら（dropped が false）、ほかのウィンドウの上ならそのウィンドウへ移し、
// どのウィンドウの外なら新しいウィンドウにする（タブが 1 つだけなら、そのウィンドウを動かす）。自分のウィンドウの中なら何もしない
#[tauri::command]
pub async fn tab_drag_end(label: String, dropped: bool, app: AppHandle) -> Result<(), String> {
  if run_pending_move(&app, &label)? || dropped {
    return Ok(());
  }
  let tabs = app.state::<Tabs>();
  let Some(from_label) = window_of_tab(&tabs, &label) else {
    return Ok(());
  };
  let Some(from) = app.get_window(&from_label) else {
    return Ok(());
  };
  let cursor = app.cursor_position().map_err(|e| e.to_string())?;
  if window_contains(&from, cursor.x, cursor.y) {
    return Ok(());
  }
  let labels: Vec<String> = lock(&tabs.windows).keys().cloned().collect();
  if let Some(target) = labels
    .iter()
    .filter(|other| **other != from_label)
    .filter_map(|other| app.get_window(other))
    .find(|window| window_contains(window, cursor.x, cursor.y))
  {
    return transfer_tab(&app, &label, &target, None);
  }
  let scale = from.scale_factor().map_err(|e| e.to_string())?;
  // 帯をつかんだあたりが指したところに来るよう、少し左上から開く
  let position = tauri::PhysicalPosition::new(cursor.x, cursor.y).to_logical::<f64>(scale);
  let position = LogicalPosition::new(position.x - 80.0, position.y - 16.0);
  let only = lock(&tabs.windows).get(&from_label).is_some_and(|state| state.tabs.len() <= 1);
  if only {
    let _ = from.set_position(position);
    return Ok(());
  }
  let size = from
    .inner_size()
    .map(|size| size.to_logical::<f64>(scale))
    .unwrap_or(LogicalSize::new(1200.0, 800.0));
  let window = build_window(&app, None, Some(position), size)?;
  transfer_tab(&app, &label, &window, None)
}

// 閉じる前に確かめること（保存していない変更など）。無ければ空
#[tauri::command]
pub async fn tab_close_reasons(labels: Vec<String>, app: AppHandle) -> Vec<String> {
  close_reasons(&app, labels).await
}

// タブを閉じる（確かめた後）。最後のタブならウィンドウを閉じる
#[tauri::command]
pub fn close_tabs(labels: Vec<String>, app: AppHandle) -> Result<(), String> {
  for label in labels {
    close_tab_now(&app, &label)?;
  }
  Ok(())
}

// 閉じる前の確かめの答え（画面から）
#[tauri::command]
pub fn close_check_reply(id: u64, reasons: Vec<String>, webview: Webview, tabs: tauri::State<'_, Tabs>) {
  if let Some(sender) = lock(&tabs.checks).get(&id) {
    let _ = sender.send((webview.label().to_string(), reasons));
  }
}

// ウィンドウを閉じる（確かめた後）
#[tauri::command]
pub fn close_window(webview: Webview) -> Result<(), String> {
  webview.window().destroy().map_err(|e| format!("ウィンドウを閉じられません: {e}"))
}

// 閉じたタブを開き直す（Ctrl+Shift+T）
#[tauri::command]
pub async fn reopen_tab(webview: Webview, app: AppHandle) -> Result<(), String> {
  let window = webview.window();
  let url = {
    let tabs = app.state::<Tabs>();
    let mut windows = lock(&tabs.windows);
    windows.get_mut(window.label()).and_then(|state| state.closed.pop())
  };
  match url {
    Some(url) => add_tab(&app, &window, &url, None, true).map(|_| ()),
    None => Ok(()),
  }
}

// 期限の通知など、アプリで 1 つだけ動かすものを受け持つタブか（最初のウィンドウの一番左のタブ。無ければほかのウィンドウ）
#[tauri::command]
pub fn is_primary_tab(webview: Webview, tabs: tauri::State<'_, Tabs>) -> bool {
  let windows = lock(&tabs.windows);
  let first = windows
    .get("main")
    .or_else(|| windows.iter().min_by_key(|(label, _)| label.as_str()).map(|(_, state)| state))
    .and_then(|state| state.tabs.first());
  first.is_some_and(|tab| tab.label == webview.label())
}

// 呼んだタブのほかに開いているタブの数（すべてのウィンドウ。更新で再起動する前に確かめる。FN0301-BR36）
#[tauri::command]
pub fn other_window_count(tabs: tauri::State<'_, Tabs>) -> usize {
  lock(&tabs.windows).values().map(|state| state.tabs.len()).sum::<usize>().saturating_sub(1)
}

#[cfg(test)]
mod tests {
  use super::*;

  fn tab(label: &str, opener: Option<&str>) -> Tab {
    Tab {
      label: label.into(),
      title: String::new(),
      opener: opener.map(str::to_string),
    }
  }

  fn labels(tabs: &[Tab]) -> Vec<&str> {
    tabs.iter().map(|tab| tab.label.as_str()).collect()
  }

  #[test]
  fn opened_tabs_line_up_right_of_the_opener() {
    let mut tabs = vec![tab("a", None), tab("b", None)];
    // a から続けて 2 つ開くと、a の右に開いた順に並ぶ
    let at = insert_index(&tabs, Some("a"));
    tabs.insert(at, tab("c", Some("a")));
    let at = insert_index(&tabs, Some("a"));
    tabs.insert(at, tab("d", Some("a")));
    assert_eq!(labels(&tabs), ["a", "c", "d", "b"]);
    // 開いたタブが無い（Ctrl+T・開き直す）ときは一番右
    assert_eq!(insert_index(&tabs, None), 4);
  }

  #[test]
  fn closing_the_active_tab_selects_the_right_one() {
    let mut state = WindowTabs {
      tabs: vec![tab("a", None), tab("b", Some("a")), tab("c", None)],
      active: "b".into(),
      closed: Vec::new(),
    };
    remove_tab(&mut state, "b");
    assert_eq!(labels(&state.tabs), ["a", "c"]);
    assert_eq!(state.active, "c");
    // 一番右なら左
    remove_tab(&mut state, "c");
    assert_eq!(state.active, "a");
    // 選んでいないタブを閉じても、選んでいるタブは変わらない
    state.tabs.push(tab("d", Some("a")));
    remove_tab(&mut state, "d");
    assert_eq!(state.active, "a");
  }

  #[test]
  fn only_paths_in_the_app_open() {
    assert!(check_url("/").is_ok());
    assert!(check_url("/?page=%2Ffolder").is_ok());
    assert!(check_url("//example.com").is_err());
    assert!(check_url("https://example.com").is_err());
    assert!(check_url("/\\example.com").is_err());
    assert!(check_url("/\nx").is_err());
  }

  #[test]
  fn only_app_pages_stay_in_the_tab() {
    let url = |text: &str| Url::parse(text).unwrap();
    assert!(is_app_url(&url("tauri://localhost/note")));
    assert!(is_app_url(&url("http://tauri.localhost/?page=%2Ffolder")));
    assert!(is_app_url(&url("blob:http://tauri.localhost/1234")));
    assert!(is_app_url(&url("about:blank")));
    assert!(!is_app_url(&url("https://example.com/")));
    assert!(!is_app_url(&url("http://tauri.localhost.example.com/")));
    assert!(!is_app_url(&url("file:///C:/Windows/System32/calc.exe")));
    assert!(!is_app_url(&url("http://192.168.0.10:8080/api/me")));
  }
}

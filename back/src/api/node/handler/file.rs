// ダウンロード・Office のプレビュー・場所を開く・まとめてダウンロード（FN0301）

use super::*;

// ダウンロード（FN0301-BR21）。ファイル名は日本語でも崩れないよう RFC 5987 の形で付ける
pub async fn download_node(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<NodeQuery>,
) -> Result<Response, ApiError> {
    require_download(&state, &headers)?;
    let path =
        node::file_for_download(&state.config.folder_root, &query.path).map_err(to_api_error)?;
    // 大きなファイルでもメモリに全部読まないよう、少しずつ読んで送る（API0310）
    let file = tokio::fs::File::open(&path).await.map_err(to_api_error)?;
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_default();
    let body = axum::body::Body::from_stream(tokio_util::io::ReaderStream::new(file));
    Ok(attachment(&name, "application/octet-stream", body))
}

// Office のファイル（Excel・Word・PowerPoint）のプレビュー（FN0301-BR41）。文字とセルの値だけを返す。
// 大きなファイルでサーバーが重くならないよう、同時に作るのは 2 つまで（ほかは順番を待つ）
static OFFICE_PREVIEW_SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);

pub async fn preview_office(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<NodeQuery>,
) -> Result<Json<crate::service::office_preview::OfficePreview>, ApiError> {
    use crate::service::office_preview;
    require_login(&state, &headers)?;
    let path =
        node::file_for_download(&state.config.folder_root, &query.path).map_err(to_api_error)?;
    if !office_preview::is_office(&path) {
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "この種類のファイルはプレビューできません",
        ));
    }
    let _slot = OFFICE_PREVIEW_SLOTS
        .acquire()
        .await
        .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
    let preview = tokio::task::spawn_blocking(move || office_preview::preview(&path))
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .map_err(|message| ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, &message))?;
    Ok(Json(preview))
}

// エクスプローラー（Finder など）で、そのファイル・フォルダの場所を開く（ローカルモードだけ。FN0301-BR22）
pub async fn reveal_node(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<OpenNodeRequest>,
) -> Result<StatusCode, ApiError> {
    require_login(&state, &headers)?;
    if !state.config.mode.is_local() {
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "共有サーバーのファイルの場所は開けません",
        ));
    }
    let path = node::resolve(&state.config.folder_root, &request.path).map_err(to_api_error)?;
    if !path.exists() {
        return Err(ApiError::new(
            StatusCode::NOT_FOUND,
            "ファイル・フォルダが見つかりません",
        ));
    }
    reveal(&path).map_err(|e| {
        crate::elog!("reveal_node error: {:?}", e);
        ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "場所を開けませんでした")
    })?;
    Ok(StatusCode::NO_CONTENT)
}

// Windows・macOS はそのファイルを選んだ状態で開く。それ以外は入っているフォルダを開く
fn reveal(path: &std::path::Path) -> std::io::Result<()> {
    // 引数は /select,"パス" の形でそのまま渡す。arg() は空白を含むと全体を "/select,…" と囲み、
    // エクスプローラーはそれを読めずにドキュメントを開くため（2026-12-01。Windows のパスに " は使えない）
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer")
            .raw_arg(format!("/select,\"{}\"", path.display()))
            .spawn()?;
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(path)
            .spawn()?;
        Ok(())
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let dir = if path.is_dir() {
            path
        } else {
            path.parent().unwrap_or(path)
        };
        open::that(dir)
    }
}

// 選んだファイル・フォルダを ZIP でダウンロード（FN0301-BR27）
pub async fn download_zip(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<PathsRequest>,
) -> Result<Response, ApiError> {
    require_download(&state, &headers)?;
    let folder_root = state.config.folder_root.clone();
    // ZIP は一時ファイル（<データのフォルダ>/tmp/zip-*.zip）に作り、少しずつ読んで送る（API0312）
    let dir = state.config.data_dir().join("tmp");
    let (path, name) = tokio::task::spawn_blocking(move || -> std::io::Result<_> {
        std::fs::create_dir_all(&dir)?;
        remove_old_zips(&dir);
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let path = dir.join(format!("zip-{stamp}.zip"));
        let file = std::fs::File::create(&path)?;
        match archive::zip_nodes_into(&folder_root, &request.paths, file) {
            Ok((_, name)) => Ok((path, name)),
            Err(e) => {
                let _ = std::fs::remove_file(&path);
                Err(e)
            }
        }
    })
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
    .map_err(to_api_error)?;
    let file = tokio::fs::File::open(&path).await.map_err(to_api_error)?;
    // 開いたあとは消してよい（Windows は開いているファイルを消せないので、次に ZIP を作るときに消す）
    if !cfg!(windows) {
        let _ = std::fs::remove_file(&path);
    }
    let body = axum::body::Body::from_stream(tokio_util::io::ReaderStream::new(file));
    Ok(attachment(&name, "application/zip", body))
}

// 送り終わったはずの古い一時 ZIP（1 時間より前）を消す
fn remove_old_zips(dir: &std::path::Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let old = entry
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|time| time.elapsed().ok())
            .is_some_and(|age| age > std::time::Duration::from_secs(60 * 60));
        if name.starts_with("zip-") && name.ends_with(".zip") && old {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

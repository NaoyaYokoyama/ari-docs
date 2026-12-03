// ファイルの以前の版（FN0301-BR39）

use super::*;
use crate::common::time::local_minutes;

// ファイルの以前の版の一覧（FN0301-BR39。新しい順）
pub async fn get_versions(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<NodeQuery>,
) -> Result<Json<Vec<NodeVersionItem>>, ApiError> {
    let conn = connection::connect();
    auth::get_login_user(&conn, &state, &headers).ok_or(StatusCode::UNAUTHORIZED)?;
    let versions = node_version::list(&conn, &query.path).map_err(to_api_error)?;
    Ok(Json(
        versions
            .into_iter()
            .map(|(version, replaced_by_name)| NodeVersionItem {
                version_id: version.version_id,
                size: version.size,
                modified_at: local_minutes(version.modified_at),
                replaced_by: replaced_by_name,
                replaced_at: local_minutes(version.replaced_at),
            })
            .collect(),
    ))
}

// 以前の版をダウンロードする。名前に、その版の更新日時を付ける（今のファイルと見分けるため）
pub async fn download_version(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<NodeVersionQuery>,
) -> Result<Response, ApiError> {
    let conn = connection::connect();
    auth::get_login_user(&conn, &state, &headers).ok_or(StatusCode::UNAUTHORIZED)?;
    crate::api::auth::refuse_mobile_download(&conn, &state, &headers)?;
    let (file, version) = node_version::find(&conn, &state.config, &query.path, &query.version_id)
        .map_err(to_api_error)?;
    let stamp = chrono::DateTime::from_timestamp(version.modified_at, 0)
        .map(|time| {
            time.with_timezone(&chrono::Local)
                .format("%Y%m%d-%H%M")
                .to_string()
        })
        .unwrap_or_default();
    let name = match version.name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => format!("{stem}_{stamp}.{ext}"),
        _ => format!("{}_{stamp}", version.name),
    };
    let file = tokio::fs::File::open(&file).await.map_err(to_api_error)?;
    let body = axum::body::Body::from_stream(tokio_util::io::ReaderStream::new(file));
    Ok(attachment(&name, "application/octet-stream", body))
}

// 以前の版に戻す（今の中身も以前の版として残す。ほかの人のロック中は戻せない）
pub async fn restore_version(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<RestoreVersionRequest>,
) -> Result<StatusCode, ApiError> {
    let conn = connection::connect();
    let user = auth::get_login_user(&conn, &state, &headers).ok_or(StatusCode::UNAUTHORIZED)?;
    node_version::restore(
        &conn,
        &state.config,
        &user.user_id,
        &request.path,
        &request.version_id,
    )
    .map_err(to_api_error)?;
    let path = request.path.trim_matches('/').to_string();
    node::record_updates(
        &conn,
        &state.config.folder_root,
        &user.user_id,
        std::slice::from_ref(&path),
    );
    audit::record(
        &conn,
        &state.config.mode,
        &user,
        audit::FILE_RESTORE_VERSION,
        audit::Change {
            target: &path,
            target_name: path.rsplit('/').next().unwrap_or_default(),
            ..Default::default()
        },
    );
    Ok(StatusCode::NO_CONTENT)
}

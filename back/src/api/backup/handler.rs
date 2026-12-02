use axum::{
    Json,
    body::Body,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
    response::Response,
};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::{
    api::{error::ApiError, node::handler::attachment, response::ApiResponse},
    config::app_state::AppState,
    database::connection,
    model::user::User,
    repository::backup as backup_repo,
    service::{
        audit, auth,
        backup::{self, BackupSettings},
    },
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupItem {
    pub backup_id: String,
    pub file_name: String,
    pub size: i64,
    // auto / manual / before_restore
    pub kind: String,
    pub created_by: String,
    pub created_at: String,
    // ファイルがある（移動・削除されていない）
    pub exists: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupListResponse {
    pub backups: Vec<BackupItem>,
    // バックアップ・復元の実行中
    pub busy: bool,
    // 既定の保存先（設定の dir が空のとき）
    pub default_dir: String,
    // 最後に自動のバックアップに失敗した日時と理由（無ければ null。FN0901-BR11）
    pub last_failure: Option<FailureItem>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FailureItem {
    pub at: String,
    pub message: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupIdRequest {
    pub backup_id: String,
}

// バックアップを取る・一覧を見る・設定を変えるのは、管理者と許可を付けた利用者（FN0901-BR01・FN0102-BR11）
fn require_backup(state: &AppState, headers: &HeaderMap) -> Result<(Connection, User), ApiError> {
    let conn = connection::connect();
    let user = auth::get_login_user(&conn, state, headers).ok_or(StatusCode::UNAUTHORIZED)?;
    if !auth::has_permission(&conn, &state.config.mode, &user, auth::PERMISSION_BACKUP) {
        return Err(ApiError::new(
            StatusCode::FORBIDDEN,
            "バックアップは管理者（と許可を付けられた人）だけが扱えます",
        ));
    }
    Ok((conn, user))
}

// ダウンロード・削除・復元は管理者だけ（バックアップには全員の Note も入っているため。FN0901-BR01）
fn require_manage(state: &AppState, headers: &HeaderMap) -> Result<(Connection, User), ApiError> {
    let conn = connection::connect();
    let user = auth::get_login_user(&conn, state, headers).ok_or(StatusCode::UNAUTHORIZED)?;
    if !auth::can_manage(&state.config.mode, &user) {
        return Err(ApiError::new(
            StatusCode::FORBIDDEN,
            "バックアップのダウンロード・削除・復元は管理者だけができます",
        ));
    }
    Ok((conn, user))
}

fn bad_request(message: String) -> ApiError {
    ApiError::new(StatusCode::BAD_REQUEST, message)
}

fn db_error(e: rusqlite::Error) -> ApiError {
    crate::elog!("backup error: {:?}", e);
    StatusCode::INTERNAL_SERVER_ERROR.into()
}

pub async fn get_settings(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<BackupSettings>, ApiError> {
    let (conn, _) = require_backup(&state, &headers)?;
    Ok(Json(backup::settings(&conn).map_err(db_error)?))
}

pub async fn update_settings(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<BackupSettings>,
) -> Result<Json<ApiResponse<()>>, ApiError> {
    let (conn, user) = require_backup(&state, &headers)?;
    let before = backup::settings(&conn).map_err(db_error)?;
    backup::save_settings(&conn, &request).map_err(bad_request)?;
    let detail = audit::changed_fields(&before, &request);
    if !detail.is_empty() {
        audit::record(
            &conn,
            &state.config.mode,
            &user,
            audit::SETTINGS_BACKUP,
            audit::Change {
                detail: &detail,
                ..Default::default()
            },
        );
    }
    Ok(Json(ApiResponse {
        message: Some("バックアップの設定を保存しました".to_string()),
        data: None,
    }))
}

pub async fn get_backups(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<BackupListResponse>, ApiError> {
    let (conn, _) = require_backup(&state, &headers)?;
    let backups = backup_repo::find_all(&conn)
        .map_err(db_error)?
        .into_iter()
        .map(|item| BackupItem {
            exists: std::path::Path::new(&item.dir)
                .join(&item.file_name)
                .is_file(),
            backup_id: item.backup_id,
            file_name: item.file_name,
            size: item.size,
            kind: item.kind,
            created_by: item.created_by,
            created_at: item.created_at,
        })
        .collect();
    let default_dir = backup::backup_dir(&state.config, &BackupSettings::default())
        .to_string_lossy()
        .to_string();
    Ok(Json(BackupListResponse {
        backups,
        busy: backup::is_busy(),
        default_dir,
        last_failure: backup::last_failure().map(|(at, message)| FailureItem { at, message }),
    }))
}

// 今すぐバックアップ（FN0901-BR03）。時間がかかるため別のスレッドで作る
pub async fn create_backup(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<ApiResponse<()>>, ApiError> {
    let (_, user) = require_backup(&state, &headers)?;
    let config = state.config.clone();
    let user_id = user.user_id.clone();
    let backup = tokio::task::spawn_blocking(move || {
        let conn = connection::connect();
        backup::create_backup(&conn, &config, "manual", "", &user_id)
    })
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
    .map_err(bad_request)?;
    audit::record(
        &connection::connect(),
        &state.config.mode,
        &user,
        audit::BACKUP_CREATE,
        audit::Change {
            target_name: &backup.file_name,
            ..Default::default()
        },
    );
    Ok(Json(ApiResponse {
        message: Some(format!("バックアップを作りました（{}）", backup.file_name)),
        data: None,
    }))
}

pub async fn delete_backup(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<BackupIdRequest>,
) -> Result<Json<ApiResponse<()>>, ApiError> {
    let (conn, user) = require_manage(&state, &headers)?;
    let name = backup_name(&conn, &request.backup_id);
    backup::delete_backup(&conn, &request.backup_id).map_err(bad_request)?;
    audit::record(
        &conn,
        &state.config.mode,
        &user,
        audit::BACKUP_DELETE,
        audit::Change {
            target: &request.backup_id,
            target_name: &name,
            ..Default::default()
        },
    );
    Ok(Json(ApiResponse {
        message: Some("バックアップを削除しました".to_string()),
        data: None,
    }))
}

// バックアップのファイルの名前（変更の記録に出す）
fn backup_name(conn: &rusqlite::Connection, backup_id: &str) -> String {
    backup_repo::find_all(conn)
        .ok()
        .and_then(|items| items.into_iter().find(|item| item.backup_id == backup_id))
        .map(|item| item.file_name)
        .unwrap_or_default()
}

// 復元（FN0901-BR05）
pub async fn restore_backup(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<BackupIdRequest>,
) -> Result<Json<ApiResponse<()>>, ApiError> {
    let (conn, user) = require_manage(&state, &headers)?;
    let name = backup_name(&conn, &request.backup_id);
    drop(conn);
    let config = state.config.clone();
    let user_id = user.user_id.clone();
    let backup_id = request.backup_id.clone();
    tokio::task::spawn_blocking(move || {
        let mut conn = connection::connect();
        backup::restore_backup(&mut conn, &config, &backup_id, &user_id)
    })
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
    .map_err(bad_request)?;
    // 変更の記録は復元しても今のものを残す（KEEP_TABLES）ので、復元したことを後に足す
    audit::record(
        &connection::connect(),
        &state.config.mode,
        &user,
        audit::BACKUP_RESTORE,
        audit::Change {
            target: &request.backup_id,
            target_name: &name,
            ..Default::default()
        },
    );
    Ok(Json(ApiResponse {
        message: Some("バックアップから復元しました".to_string()),
        data: None,
    }))
}

// ダウンロード。大きいため、ファイルを少しずつ読んで送る
pub async fn download_backup(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(request): Query<BackupIdRequest>,
) -> Result<Response, ApiError> {
    let (conn, _) = require_manage(&state, &headers)?;
    crate::api::auth::refuse_mobile_download(&conn, &state, &headers)?;
    let (path, name) = backup::backup_file(&conn, &request.backup_id)
        .map_err(|message| ApiError::new(StatusCode::NOT_FOUND, message))?;
    let file = tokio::fs::File::open(&path)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let body = Body::from_stream(tokio_util::io::ReaderStream::new(file));
    Ok(attachment(&name, "application/zip", body))
}

use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::{
    api::{error::ApiError, response::ApiResponse},
    config::app_state::AppState,
    database::connection,
    model::user::User,
    repository::trash as trash_repo,
    service::{audit, auth, backup, trash},
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashItemResponse {
    pub trash_id: String,
    // 元の場所（folder/ からの相対パス）
    pub original_path: String,
    pub name: String,
    pub node_type: String,
    pub size: i64,
    pub deleted_by: String,
    pub deleted_at: String,
    // 元のフォルダが今もある（無ければ、元に戻すときに戻す場所を選ぶ。FN0302-BR10）
    pub parent_exists: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashResponse {
    pub items: Vec<TrashItemResponse>,
    // 完全に削除・空にできる（ローカルモード、または共有モードの管理者。FN0302-BR04）
    pub can_delete: bool,
    // 自動で消すまでの日数（FN0302-BR05）
    pub retention_days: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashIdsRequest {
    pub trash_ids: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreRequest {
    pub trash_ids: Vec<String>,
    // 元のフォルダが無いものを戻す場所（folder/ からの相対パス。一番上は空）。無ければ元のフォルダを作り直す
    #[serde(default)]
    pub destination: Option<String>,
}

fn login(state: &AppState, headers: &HeaderMap) -> Result<(Connection, User), ApiError> {
    let conn = connection::connect();
    let user = auth::get_login_user(&conn, state, headers).ok_or(StatusCode::UNAUTHORIZED)?;
    Ok((conn, user))
}

fn db_error(e: rusqlite::Error) -> ApiError {
    crate::elog!("trash error: {:?}", e);
    StatusCode::INTERNAL_SERVER_ERROR.into()
}

fn io_error(e: std::io::Error) -> ApiError {
    // Windows で、戻す・消すものをほかのアプリが開いている
    if crate::common::fs_util::is_in_use(&e) {
        crate::elog!("trash error: {:?}", e);
        return ApiError::new(
            StatusCode::LOCKED,
            "ほかのアプリで開いているため操作できません。閉じてからもう一度試してください",
        );
    }
    match e.kind() {
        std::io::ErrorKind::NotFound => ApiError::new(StatusCode::NOT_FOUND, e.to_string()),
        std::io::ErrorKind::InvalidInput => ApiError::new(StatusCode::BAD_REQUEST, e.to_string()),
        _ => {
            crate::elog!("trash error: {:?}", e);
            ApiError::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                "ゴミ箱を操作できませんでした",
            )
        }
    }
}

pub async fn get_trash(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<TrashResponse>, ApiError> {
    let (conn, _) = login(&state, &headers)?;
    let items = trash_repo::find_all(&conn)
        .map_err(db_error)?
        .into_iter()
        .map(|item| TrashItemResponse {
            parent_exists: trash::parent_exists(&state.config, &item.original_path),
            trash_id: item.trash_id,
            original_path: item.original_path,
            name: item.name,
            node_type: item.node_type,
            size: item.size,
            deleted_by: item.deleted_by,
            deleted_at: item.deleted_at,
        })
        .collect();
    let retention_days = backup::settings(&conn)
        .map_err(db_error)?
        .trash_retention_days;
    Ok(Json(TrashResponse {
        items,
        // 完全に削除・空にするは全員ができる（FN0302-BR04）
        can_delete: true,
        retention_days,
    }))
}

// 元に戻す（FN0302-BR03）。全員ができる
pub async fn restore(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<RestoreRequest>,
) -> Result<Json<ApiResponse<Vec<String>>>, ApiError> {
    let (conn, user) = login(&state, &headers)?;
    let destination = request.destination.as_deref();
    let mut paths = Vec::new();
    for trash_id in &request.trash_ids {
        let original = trash_repo::find_by_id(&conn, trash_id)
            .ok()
            .flatten()
            .map(|item| item.original_path)
            .unwrap_or_default();
        let restored =
            trash::restore(&conn, &state.config, trash_id, destination).map_err(io_error)?;
        let detail = if restored == original {
            String::new()
        } else {
            format!("元は folder/{original}")
        };
        audit::record(
            &conn,
            &state.config.mode,
            &user,
            audit::TRASH_RESTORE,
            audit::Change {
                target: &restored,
                target_name: restored.rsplit('/').next().unwrap_or_default(),
                detail: &detail,
                ..Default::default()
            },
        );
        paths.push(restored);
    }
    // 戻したものは、ファイルの見張り（数秒かかる）を待たずに登録する（すぐ名前で探せるように。FN0302-BR11）
    let root = state.config.folder_root.clone();
    let full: Vec<std::path::PathBuf> = paths
        .iter()
        .filter_map(|path| crate::service::node::resolve(&root, path).ok())
        .collect();
    match tokio::task::spawn_blocking(move || crate::batch::node_sync::sync_paths(&root, &full))
        .await
    {
        Ok(Ok(())) => {}
        Ok(Err(e)) => crate::elog!("restore register error: {:?}", e),
        Err(e) => crate::elog!("restore register error: {:?}", e),
    }
    Ok(Json(ApiResponse {
        message: Some(if destination.is_some() {
            format!("{} 件を戻しました", paths.len())
        } else {
            format!("{} 件を元の場所に戻しました", paths.len())
        }),
        data: Some(paths),
    }))
}

pub async fn delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<TrashIdsRequest>,
) -> Result<Json<ApiResponse<()>>, ApiError> {
    let (conn, user) = login(&state, &headers)?;
    for trash_id in &request.trash_ids {
        let item = trash_repo::find_by_id(&conn, trash_id).ok().flatten();
        trash::delete_permanently(&conn, &state.config, trash_id).map_err(io_error)?;
        if let Some(item) = item {
            audit::record(
                &conn,
                &state.config.mode,
                &user,
                audit::TRASH_DELETE,
                audit::Change {
                    target: &item.original_path,
                    target_name: &item.name,
                    ..Default::default()
                },
            );
        }
    }
    Ok(Json(ApiResponse {
        message: Some(format!(
            "{} 件を完全に削除しました",
            request.trash_ids.len()
        )),
        data: None,
    }))
}

pub async fn empty(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<ApiResponse<()>>, ApiError> {
    let (conn, user) = login(&state, &headers)?;
    let count = trash::empty(&conn, &state.config).map_err(io_error)?;
    let detail = format!("{count} 件");
    audit::record(
        &conn,
        &state.config.mode,
        &user,
        audit::TRASH_EMPTY,
        audit::Change {
            detail: &detail,
            ..Default::default()
        },
    );
    Ok(Json(ApiResponse {
        message: Some(format!("ゴミ箱を空にしました（{count} 件）")),
        data: None,
    }))
}

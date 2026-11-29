use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::{
    api::{audit::AuditItem, error::ApiError},
    config::app_state::AppState,
    database::connection,
    model::user::User,
    repository::{watch as watch_repo, wiki as wiki_repo},
    service::{auth, node, watch},
};

// 見張り（FN0603）。共有モードだけ

fn login(state: &AppState, headers: &HeaderMap) -> Result<(Connection, User), ApiError> {
    let conn = connection::connect();
    let user = auth::get_login_user(&conn, state, headers).ok_or(StatusCode::UNAUTHORIZED)?;
    if state.config.mode.is_local() {
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "見張りは共有サーバーだけで使えます",
        ));
    }
    Ok((conn, user))
}

fn db_error(e: rusqlite::Error) -> ApiError {
    crate::elog!("watch error: {:?}", e);
    StatusCode::INTERNAL_SERVER_ERROR.into()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchItem {
    pub kind: String,
    pub target: String,
    // Wiki のタイトル・フォルダの名前（消えていれば空）
    pub name: String,
}

pub async fn get_watches(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<WatchItem>>, ApiError> {
    let (conn, user) = login(&state, &headers)?;
    let items = watch_repo::find_by_user(&conn, &user.user_id)
        .map_err(db_error)?
        .into_iter()
        .map(|item| {
            let name = if item.kind == "wiki" {
                wiki_repo::find_by_wiki_id(&conn, &item.target)
                    .map(|wiki| wiki.title)
                    .unwrap_or_default()
            } else if item.target.is_empty() {
                "folder".to_string()
            } else {
                item.target
                    .rsplit('/')
                    .next()
                    .unwrap_or_default()
                    .to_string()
            };
            WatchItem {
                kind: item.kind,
                target: item.target,
                name,
            }
        })
        .collect();
    Ok(Json(items))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetWatchRequest {
    // wiki か folder
    pub kind: String,
    pub target: String,
    pub on: bool,
}

pub async fn set_watch(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<SetWatchRequest>,
) -> Result<StatusCode, ApiError> {
    let (conn, user) = login(&state, &headers)?;
    let target = request.target.trim_matches('/').to_string();
    if request.on {
        let exists = match request.kind.as_str() {
            "wiki" => wiki_repo::find_by_wiki_id(&conn, &target).is_ok(),
            "folder" => node::resolve(&state.config.folder_root, &target)
                .map(|path| path.is_dir())
                .unwrap_or(false),
            _ => false,
        };
        if !exists {
            return Err(ApiError::new(
                StatusCode::NOT_FOUND,
                "見張るものが見つかりません",
            ));
        }
    }
    watch::set(&conn, &user.user_id, &request.kind, &target, request.on).map_err(db_error)?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangesResponse {
    pub items: Vec<AuditItem>,
    pub unread: usize,
    // ここまで見た（これより大きい logId が新しいもの）
    pub seen_id: i64,
}

// 見張っているものの、ほかの人の変更（新しい順に 50 件まで）
pub async fn get_changes(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<ChangesResponse>, ApiError> {
    let (conn, user) = login(&state, &headers)?;
    let changes = watch::changes(&conn, &user.user_id, 50).map_err(db_error)?;
    Ok(Json(ChangesResponse {
        unread: changes.unread,
        seen_id: changes.seen_id,
        items: changes.items.into_iter().map(AuditItem::from).collect(),
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeenRequest {
    pub log_id: i64,
}

// ここまで見た
pub async fn set_seen(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<SeenRequest>,
) -> Result<StatusCode, ApiError> {
    let (conn, user) = login(&state, &headers)?;
    watch_repo::set_seen(&conn, &user.user_id, request.log_id).map_err(db_error)?;
    Ok(StatusCode::NO_CONTENT)
}

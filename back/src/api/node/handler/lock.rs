// ファイルのロック（FN0301-BR38）

use super::*;
use crate::common::time::local_minutes;

// ファイルをロックする（期限を変えるときも。FN0301-BR38）
pub async fn lock_node(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<LockNodeRequest>,
) -> Result<StatusCode, ApiError> {
    let conn = connection::connect();
    let user = auth::get_login_user(&conn, &state, &headers).ok_or(StatusCode::UNAUTHORIZED)?;
    require_shared(&state)?;
    let expires_at = chrono::DateTime::parse_from_rfc3339(&request.expires_at)
        .map_err(|_| ApiError::new(StatusCode::BAD_REQUEST, "期限の日時が正しくありません"))?
        .timestamp();
    node_lock::lock(
        &conn,
        &state.config.folder_root,
        &user.user_id,
        &request.path,
        expires_at,
    )
    .map_err(to_lock_error)?;
    let path = request.path.trim_matches('/');
    let detail = format!("期限 {}", request.expires_at);
    audit::record(
        &conn,
        &state.config.mode,
        &user,
        audit::FILE_LOCK,
        audit::Change {
            target: path,
            target_name: path.rsplit('/').next().unwrap_or_default(),
            detail: &detail,
            ..Default::default()
        },
    );
    Ok(StatusCode::NO_CONTENT)
}

// ロックを外す。ロックした人と管理者だけ（FN0301-BR38）
pub async fn unlock_node(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<UnlockNodeRequest>,
) -> Result<StatusCode, ApiError> {
    let conn = connection::connect();
    let user = auth::get_login_user(&conn, &state, &headers).ok_or(StatusCode::UNAUTHORIZED)?;
    require_shared(&state)?;
    node_lock::unlock(&conn, &user.user_id, auth::is_admin(&user), &request.path)
        .map_err(to_lock_error)?;
    let path = request.path.trim_matches('/');
    audit::record(
        &conn,
        &state.config.mode,
        &user,
        audit::FILE_UNLOCK,
        audit::Change {
            target: path,
            target_name: path.rsplit('/').next().unwrap_or_default(),
            ..Default::default()
        },
    );
    Ok(StatusCode::NO_CONTENT)
}

// ロック中のファイルの一覧（FN0301-BR38）。だれでも見られる（一覧の鍵の印と同じ）。外せるのは本人と管理者
pub async fn get_locks(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<NodeLockItem>>, ApiError> {
    let conn = connection::connect();
    let user = auth::get_login_user(&conn, &state, &headers).ok_or(StatusCode::UNAUTHORIZED)?;
    require_shared(&state)?;
    let locks = crate::repository::node_lock::find_all(&conn, node_lock::now()).map_err(|e| {
        crate::elog!("node lock list error: {e:?}");
        ApiError::from(StatusCode::INTERNAL_SERVER_ERROR)
    })?;
    Ok(Json(
        locks
            .into_iter()
            .map(|lock| NodeLockItem {
                mine: lock.user_id == user.user_id,
                path: lock.path,
                user_name: lock.display_name,
                expires_at: local_minutes(lock.expires_at),
            })
            .collect(),
    ))
}

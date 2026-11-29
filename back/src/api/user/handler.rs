use super::{request::*, response::*};
use crate::{
    api::{error::ApiError, response::ApiResponse},
    config::app_state::AppState,
    database::connection,
    model::user::User,
    service::{
        audit, auth,
        user::{self, UserError},
    },
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use rusqlite::Connection;
use validator::Validate;

impl From<UserError> for ApiError {
    fn from(error: UserError) -> Self {
        match error {
            UserError::Invalid(message) => ApiError::new(StatusCode::BAD_REQUEST, message),
            UserError::Conflict(message) => ApiError::new(StatusCode::CONFLICT, message),
            UserError::NotFound => ApiError::new(StatusCode::NOT_FOUND, "ユーザーが見つかりません"),
            UserError::Db(e) => {
                crate::elog!("user error: {:?}", e);
                ApiError::from(StatusCode::INTERNAL_SERVER_ERROR)
            }
        }
    }
}

// 変更の記録（FN0905）。対象のユーザーの ID と表示名
fn record(
    conn: &Connection,
    state: &AppState,
    admin: &User,
    action: &str,
    user_id: &str,
    detail: &str,
) {
    let name = crate::repository::user::find_by_user_id(conn, user_id)
        .map(|user| user.display_name)
        .unwrap_or_default();
    audit::record(
        conn,
        &state.config.mode,
        admin,
        action,
        audit::Change {
            target: user_id,
            target_name: &name,
            detail,
            ..Default::default()
        },
    );
}

// ユーザーの管理は、共有モードの管理者だけができる
fn require_admin(state: &AppState, headers: &HeaderMap) -> Result<(Connection, User), ApiError> {
    let conn = connection::connect();
    let user = auth::get_login_user(&conn, state, headers).ok_or(StatusCode::UNAUTHORIZED)?;
    if state.config.mode.is_local() || !auth::is_admin(&user) {
        return Err(ApiError::new(
            StatusCode::FORBIDDEN,
            "ユーザーの管理は管理者だけができます",
        ));
    }
    Ok((conn, user))
}

pub async fn get_users(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<UserItem>>, ApiError> {
    let (conn, _) = require_admin(&state, &headers)?;
    Ok(Json(user::get_users(&conn)?))
}

pub async fn create_user(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<CreateUserRequest>,
) -> Result<Json<ApiResponse<()>>, ApiError> {
    let (conn, admin) = require_admin(&state, &headers)?;
    request.validate()?;
    user::create_user(
        &conn,
        request.user_id.trim(),
        request.display_name.trim(),
        &request.password,
        request.is_admin,
    )?;
    record(
        &conn,
        &state,
        &admin,
        audit::USER_CREATE,
        request.user_id.trim(),
        if request.is_admin {
            "管理者"
        } else {
            "利用者"
        },
    );
    Ok(Json(ApiResponse {
        message: Some("ユーザーを登録しました".to_string()),
        data: None,
    }))
}

pub async fn delete_user(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<UserIdRequest>,
) -> Result<Json<ApiResponse<()>>, ApiError> {
    let (conn, login_user) = require_admin(&state, &headers)?;
    // 消す前に名前を読む
    let name = crate::repository::user::find_by_user_id(&conn, &request.user_id)
        .map(|user| user.display_name)
        .unwrap_or_default();
    user::delete_user(&conn, &login_user.user_id, &request.user_id)?;
    audit::record(
        &conn,
        &state.config.mode,
        &login_user,
        audit::USER_DELETE,
        audit::Change {
            target: &request.user_id,
            target_name: &name,
            ..Default::default()
        },
    );
    Ok(Json(ApiResponse {
        message: Some("ユーザーを削除しました".to_string()),
        data: None,
    }))
}

// 管理者・利用者の切り替え（API0110。FN0102-BR10）
pub async fn change_role(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<ChangeRoleRequest>,
) -> Result<Json<ApiResponse<()>>, ApiError> {
    let (conn, login_user) = require_admin(&state, &headers)?;
    user::change_role(
        &conn,
        &login_user.user_id,
        &request.user_id,
        request.is_admin,
    )?;
    record(
        &conn,
        &state,
        &login_user,
        audit::USER_ROLE,
        &request.user_id,
        if request.is_admin {
            "管理者に"
        } else {
            "利用者に"
        },
    );
    Ok(Json(ApiResponse {
        message: Some(if request.is_admin {
            "管理者にしました".to_string()
        } else {
            "利用者にしました".to_string()
        }),
        data: None,
    }))
}

// 利用者に許可を付ける・外す（API0111。FN0102-BR11）
pub async fn update_permissions(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<PermissionsRequest>,
) -> Result<Json<ApiResponse<()>>, ApiError> {
    let (conn, admin) = require_admin(&state, &headers)?;
    user::set_permissions(&conn, &request.user_id, &request.permissions)?;
    let detail = if request.permissions.is_empty() {
        "なし".to_string()
    } else {
        request.permissions.join("・")
    };
    record(
        &conn,
        &state,
        &admin,
        audit::USER_PERMISSIONS,
        &request.user_id,
        &detail,
    );
    Ok(Json(ApiResponse {
        message: Some("許可を変えました".to_string()),
        data: None,
    }))
}

pub async fn reset_password(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<ResetPasswordRequest>,
) -> Result<Json<ApiResponse<()>>, ApiError> {
    let (conn, admin) = require_admin(&state, &headers)?;
    request.validate()?;
    user::reset_password(&conn, &request.user_id, &request.password)?;
    record(
        &conn,
        &state,
        &admin,
        audit::USER_PASSWORD,
        &request.user_id,
        "",
    );
    Ok(Json(ApiResponse {
        message: Some("パスワードを再設定しました".to_string()),
        data: None,
    }))
}

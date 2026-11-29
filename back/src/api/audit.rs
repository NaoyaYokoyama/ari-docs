use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};

use crate::{
    api::error::ApiError,
    config::app_state::AppState,
    database::connection,
    repository::audit_log::{self, Filter},
    service::auth,
};

// 変更の記録（監査ログ。FN0905）を見る。共有モードの管理者（登録した PC）だけ

// 1 回に返す数
const PAGE: i64 = 100;

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct AuditQuery {
    // UTC の "YYYY-MM-DD HH:MM:SS"。to は含まない
    pub from: String,
    pub to: String,
    pub user_id: String,
    // 操作の頭（file・wiki・user・settings・backup・login・device・trash・server）
    pub group: String,
    pub text: String,
    // これより古いもの（続きを読む）
    pub before: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditItem {
    pub log_id: i64,
    pub at: String,
    pub user_id: String,
    pub user_name: String,
    pub action: String,
    pub target: String,
    pub target_name: String,
    pub source: String,
    pub detail: String,
}

impl From<crate::repository::audit_log::AuditEntry> for AuditItem {
    fn from(entry: crate::repository::audit_log::AuditEntry) -> Self {
        AuditItem {
            log_id: entry.log_id,
            at: entry.at,
            user_id: entry.user_id,
            user_name: entry.user_name,
            action: entry.action,
            target: entry.target,
            target_name: entry.target_name,
            source: entry.source,
            detail: entry.detail,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditResponse {
    pub items: Vec<AuditItem>,
    // まだ古いものがある
    pub has_more: bool,
}

pub async fn get_audit_log(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(query): Json<AuditQuery>,
) -> Result<Json<AuditResponse>, ApiError> {
    let conn = connection::connect();
    let user = auth::get_login_user(&conn, &state, &headers).ok_or(StatusCode::UNAUTHORIZED)?;
    if state.config.mode.is_local() || !auth::is_admin(&user) {
        return Err(ApiError::new(
            StatusCode::FORBIDDEN,
            "変更の記録は、共有サーバーの管理者だけが見られます",
        ));
    }
    let filter = Filter {
        from: &query.from,
        to: &query.to,
        user_id: &query.user_id,
        group: &query.group,
        text: query.text.trim(),
        before: query.before,
        limit: PAGE + 1,
    };
    let mut entries = audit_log::find(&conn, &filter).map_err(|e| {
        crate::elog!("get_audit_log error: {:?}", e);
        ApiError::from(StatusCode::INTERNAL_SERVER_ERROR)
    })?;
    let has_more = entries.len() as i64 > PAGE;
    entries.truncate(PAGE as usize);
    Ok(Json(AuditResponse {
        has_more,
        items: entries.into_iter().map(AuditItem::from).collect(),
    }))
}

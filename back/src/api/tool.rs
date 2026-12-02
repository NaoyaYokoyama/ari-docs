use axum::{
    Json,
    body::Bytes,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};

use crate::{
    api::error::ApiError,
    config::app_state::AppState,
    database::connection,
    service::{
        auth,
        scan::{self, ScanError},
    },
};

// Tool の道具のうち、サーバーで動かすもの（FN1001）

#[derive(Deserialize)]
pub struct ScanQuery {
    // ファイル名（PDF か画像かを見るため。貼り付けた画面の写しは空）
    #[serde(default)]
    pub name: String,
}

#[derive(Serialize)]
pub struct ScanResponse {
    pub text: String,
}

// 文字を読み取る（FN1008）。本文は画像か PDF のデータそのもの
pub async fn scan(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ScanQuery>,
    body: Bytes,
) -> Result<Json<ScanResponse>, ApiError> {
    {
        let conn = connection::connect();
        auth::get_login_user(&conn, &state, &headers).ok_or(StatusCode::UNAUTHORIZED)?;
    }
    if body.is_empty() {
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "読み取るファイルがありません",
        ));
    }
    let result = tokio::task::spawn_blocking(move || scan::scan(&query.name, &body))
        .await
        .map_err(|e| {
            crate::elog!("scan error: {e}");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;
    match result {
        Ok(text) => Ok(Json(ScanResponse { text })),
        Err(ScanError::Unavailable(message)) => {
            Err(ApiError::new(StatusCode::SERVICE_UNAVAILABLE, message))
        }
        Err(ScanError::TooLarge) => Err(ApiError::new(
            StatusCode::PAYLOAD_TOO_LARGE,
            "ファイルが大きすぎます（30 MB まで）",
        )),
        Err(ScanError::Invalid(message)) => Err(ApiError::new(StatusCode::BAD_REQUEST, message)),
        Err(ScanError::Failed(message)) => {
            crate::elog!("scan error: {message}");
            Err(ApiError::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                "文字を読み取れませんでした",
            ))
        }
    }
}

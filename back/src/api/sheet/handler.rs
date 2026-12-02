use super::request::*;
use crate::{
    api::error::ApiError,
    config::app_state::AppState,
    database::connection,
    service::{
        auth,
        sheet::{self, Row, Sheet, SheetError, SheetSummary},
    },
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};

// 表のページ（軽いデータベース。FN1101）。ログインした人は誰でも見る・変える（Wiki と同じ）

fn to_error(error: SheetError) -> ApiError {
    match error {
        SheetError::Invalid(message) => ApiError::new(StatusCode::BAD_REQUEST, message),
        SheetError::NotFound => ApiError::new(StatusCode::NOT_FOUND, "表のページが見つかりません"),
        SheetError::Db(e) => {
            crate::elog!("sheet error: {e:?}");
            StatusCode::INTERNAL_SERVER_ERROR.into()
        }
    }
}

fn login(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<(rusqlite::Connection, String), ApiError> {
    let conn = connection::connect();
    let user = auth::get_login_user(&conn, state, headers).ok_or(StatusCode::UNAUTHORIZED)?;
    Ok((conn, user.user_id))
}

pub async fn get_sheets(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<SheetSummary>>, ApiError> {
    let (conn, _) = login(&state, &headers)?;
    sheet::list(&conn)
        .map(Json)
        .map_err(|e| to_error(SheetError::Db(e)))
}

pub async fn get_sheet(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(sheet_id): Path<String>,
) -> Result<Json<Sheet>, ApiError> {
    let (conn, _) = login(&state, &headers)?;
    sheet::find(&conn, &sheet_id).map(Json).map_err(to_error)
}

pub async fn create_sheet(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<SheetCreateRequest>,
) -> Result<Json<Sheet>, ApiError> {
    let (conn, user_id) = login(&state, &headers)?;
    sheet::create(&conn, &user_id, &request.title)
        .map(Json)
        .map_err(to_error)
}

pub async fn update_sheet(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<SheetUpdateRequest>,
) -> Result<Json<Sheet>, ApiError> {
    let (conn, user_id) = login(&state, &headers)?;
    sheet::update(
        &conn,
        &user_id,
        &request.sheet_id,
        request.title.as_deref(),
        request.columns,
    )
    .map(Json)
    .map_err(to_error)
}

pub async fn delete_sheet(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<SheetIdRequest>,
) -> Result<StatusCode, ApiError> {
    let (conn, _) = login(&state, &headers)?;
    sheet::delete(&conn, &request.sheet_id).map_err(to_error)?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn create_row(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<RowRequest>,
) -> Result<Json<Row>, ApiError> {
    let (conn, user_id) = login(&state, &headers)?;
    let sheet_id = request.sheet_id.clone();
    sheet::create_row(&conn, &user_id, &sheet_id, request.input())
        .map(Json)
        .map_err(to_error)
}

pub async fn update_row(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<RowRequest>,
) -> Result<Json<Row>, ApiError> {
    let (conn, user_id) = login(&state, &headers)?;
    let row_id = request.row_id.clone();
    sheet::update_row(&conn, &user_id, &row_id, request.input())
        .map(Json)
        .map_err(to_error)
}

pub async fn delete_row(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<RowIdRequest>,
) -> Result<StatusCode, ApiError> {
    let (conn, user_id) = login(&state, &headers)?;
    sheet::delete_row(&conn, &user_id, &request.row_id).map_err(to_error)?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn reorder_rows(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<RowOrderRequest>,
) -> Result<StatusCode, ApiError> {
    let (conn, user_id) = login(&state, &headers)?;
    sheet::reorder_rows(&conn, &user_id, &request.sheet_id, &request.row_ids).map_err(to_error)?;
    Ok(StatusCode::NO_CONTENT)
}

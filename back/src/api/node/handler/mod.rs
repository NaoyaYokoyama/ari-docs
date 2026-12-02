use super::{request::*, response::*};
use crate::{
    api::error::ApiError,
    database::connection,
    service::{archive, audit, auth, node, node_lock, node_version, trash},
};
use axum::{
    Json,
    extract::{Multipart, Query, State},
    http::{
        HeaderMap, StatusCode,
        header::{CONTENT_DISPOSITION, CONTENT_TYPE},
    },
    response::{IntoResponse, Response},
};

use crate::config::app_state::AppState;

use std::io::ErrorKind;
use tokio::io::AsyncWriteExt;

// ノード（ファイル・フォルダ）の API（FN0301）。役目ごとのファイルに分け、ここには共通の処理を置く
mod basic;
mod file;
mod lock;
mod upload;
mod version;

pub use basic::*;
pub use file::*;
pub use lock::*;
pub use upload::*;
pub use version::*;

// ノードの操作のエラーを、画面に出す文言付きの応答にする
fn to_api_error(e: std::io::Error) -> ApiError {
    crate::elog!("node error: {:?}", e);
    // Windows はほかのアプリ（Excel など）が開いているファイル・その入ったフォルダを移せない・消せない
    if crate::common::fs_util::is_in_use(&e) {
        return ApiError::new(
            StatusCode::LOCKED,
            "ほかのアプリで開いているため操作できません。閉じてからもう一度試してください",
        );
    }
    match e.kind() {
        ErrorKind::InvalidInput => ApiError::new(StatusCode::BAD_REQUEST, e.to_string()),
        ErrorKind::AlreadyExists => ApiError::new(StatusCode::CONFLICT, e.to_string()),
        // ほかの人のロック（FN0301-BR38）
        ErrorKind::ResourceBusy => ApiError::new(StatusCode::LOCKED, e.to_string()),
        ErrorKind::NotFound => {
            ApiError::new(StatusCode::NOT_FOUND, "ファイル・フォルダが見つかりません")
        }
        // Windows は中のファイルを開いているフォルダの移動・名前の変更も「アクセスが拒否された」になる
        ErrorKind::PermissionDenied if cfg!(windows) => ApiError::new(
            StatusCode::FORBIDDEN,
            "操作できません。ほかのアプリで開いていないか、権限があるかを確かめてください",
        ),
        ErrorKind::PermissionDenied => ApiError::new(
            StatusCode::FORBIDDEN,
            "ファイル・フォルダを操作する権限がありません",
        ),
        _ => ApiError::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            "ファイル・フォルダを操作できませんでした",
        ),
    }
}

// 親フォルダからの相対パス（ルートは空）
fn join_path(parent: &str, name: &str) -> String {
    let parent = parent.trim_matches('/');
    if parent.is_empty() {
        name.to_string()
    } else {
        format!("{parent}/{name}")
    }
}

fn require_login(state: &AppState, headers: &HeaderMap) -> Result<(), ApiError> {
    let conn = connection::connect();
    auth::get_login_user(&conn, state, headers)
        .map(|_| ())
        .ok_or_else(|| StatusCode::UNAUTHORIZED.into())
}

// ファイルを渡す前の確認。ログインと、スマホからのダウンロードを止めていないか（FN1201-BR10）
fn require_download(state: &AppState, headers: &HeaderMap) -> Result<(), ApiError> {
    require_login(state, headers)?;
    crate::api::auth::refuse_mobile_download(&connection::connect(), state, headers)
}

// 変更の記録に出す種類（FN0905）
fn kind_label(node_type: &str) -> &'static str {
    if node_type == "folder" {
        "フォルダ"
    } else {
        "ファイル"
    }
}

// ダウンロードの応答（ファイル名は日本語でも崩れないよう RFC 5987 の形で付ける）
pub fn attachment(name: &str, content_type: &str, body: impl IntoResponse) -> Response {
    let disposition = format!("attachment; filename*=UTF-8''{}", percent_encode(name));
    (
        [
            (CONTENT_TYPE, content_type.to_string()),
            (CONTENT_DISPOSITION, disposition),
        ],
        body,
    )
        .into_response()
}

// URL のパーセントエンコード（英数字と - . _ ~ 以外）
fn percent_encode(value: &str) -> String {
    value
        .bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

fn to_lock_error(error: node_lock::LockError) -> ApiError {
    match error {
        node_lock::LockError::Invalid(message) => ApiError::new(StatusCode::BAD_REQUEST, message),
        node_lock::LockError::Forbidden(message) => ApiError::new(StatusCode::FORBIDDEN, message),
        node_lock::LockError::Busy(message) => ApiError::new(StatusCode::CONFLICT, message),
        node_lock::LockError::NotFound => {
            ApiError::new(StatusCode::NOT_FOUND, "ファイルが見つかりません")
        }
        node_lock::LockError::Db(e) => {
            crate::elog!("node lock error: {e:?}");
            StatusCode::INTERNAL_SERVER_ERROR.into()
        }
    }
}

fn require_shared(state: &AppState) -> Result<(), ApiError> {
    if state.config.mode.is_local() {
        return Err(ApiError::new(
            StatusCode::FORBIDDEN,
            "ファイルのロックは共有サーバーで使えます",
        ));
    }
    Ok(())
}

fn format_time(seconds: i64) -> String {
    node_lock::format_time(seconds)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percent_encode_japanese_name() {
        assert_eq!(percent_encode("a b.txt"), "a%20b.txt");
        assert_eq!(
            percent_encode("議事録.xlsx"),
            "%E8%AD%B0%E4%BA%8B%E9%8C%B2.xlsx"
        );
    }
}

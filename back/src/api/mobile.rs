use axum::{
    extract::{Path, State},
    http::{
        HeaderValue, StatusCode,
        header::{CACHE_CONTROL, CONTENT_SECURITY_POLICY, CONTENT_TYPE},
    },
    response::{IntoResponse, Response},
};
use rust_embed::RustEmbed;

use crate::config::app_state::AppState;

// スマホ用の画面（FN1201）。front の npm run build が作る dist-mobile/ を実行ファイルに埋め込む。
// 画面をビルドしていないとき（サーバーだけの開発）は空で、開くと案内を出す
#[derive(RustEmbed)]
#[folder = "../front/dist-mobile"]
#[allow_missing = true]
struct MobileFiles;

// 画面の入口（Vite は m/index.html の形のまま出す）
const INDEX: &str = "m/index.html";

// 画面の守り。読み込むのはこのサーバーの物だけにし、ほかのサイトの枠の中に入れさせない
const PAGE_CSP: &str = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'";

const MISSING: &str =
    "スマホ用の画面が入っていません（画面をビルドしてからサーバーをビルドしてください）";

fn content_type(path: &str) -> &'static str {
    match path.rsplit('.').next().unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "ico" => "image/x-icon",
        "json" | "webmanifest" => "application/json",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "wasm" => "application/wasm",
        _ => "application/octet-stream",
    }
}

fn serve(state: &AppState, path: &str) -> Response {
    // 個人用（ローカルモード）はこの PC の中だけで使うので出さない
    if state.config.mode.is_local() {
        return StatusCode::NOT_FOUND.into_response();
    }
    let path = path.trim_start_matches('/');
    if path.split(['/', '\\']).any(|part| part == "..") {
        return StatusCode::NOT_FOUND.into_response();
    }
    // 画面の中の場所（/m/tasks など）は入口を返す。ファイル（拡張子つき）が無ければ 404
    let (name, file) = match MobileFiles::get(path).filter(|_| !path.is_empty()) {
        Some(file) => (path, file),
        None if path
            .rsplit('/')
            .next()
            .is_some_and(|last| last.contains('.')) =>
        {
            return StatusCode::NOT_FOUND.into_response();
        }
        None => match MobileFiles::get(INDEX) {
            Some(file) => (INDEX, file),
            None => {
                return (
                    StatusCode::NOT_FOUND,
                    [(CONTENT_TYPE, "text/plain; charset=utf-8")],
                    MISSING,
                )
                    .into_response();
            }
        },
    };
    let mut response = (
        [(CONTENT_TYPE, HeaderValue::from_static(content_type(name)))],
        file.data.into_owned(),
    )
        .into_response();
    let headers = response.headers_mut();
    if name == INDEX {
        // 入口は毎回確かめる（サーバーを更新したら新しい画面を読む）
        headers.insert(CACHE_CONTROL, HeaderValue::from_static("no-cache"));
        headers.insert(CONTENT_SECURITY_POLICY, HeaderValue::from_static(PAGE_CSP));
    } else {
        // assets/ の名前には中身のハッシュが付くので、長く覚えておいてよい
        headers.insert(
            CACHE_CONTROL,
            HeaderValue::from_static("public, max-age=31536000, immutable"),
        );
    }
    response
}

pub async fn get_index(State(state): State<AppState>) -> Response {
    serve(&state, "")
}

pub async fn get_file(State(state): State<AppState>, Path(path): Path<String>) -> Response {
    serve(&state, &path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn content_types() {
        assert_eq!(
            content_type("assets/index-abc.js"),
            "text/javascript; charset=utf-8"
        );
        assert_eq!(content_type("m/index.html"), "text/html; charset=utf-8");
        assert_eq!(content_type("assets/x"), "application/octet-stream");
    }
}

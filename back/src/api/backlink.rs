use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

use crate::{
    api::error::ApiError, config::app_state::AppState, database::connection, service::auth,
};

// このページへのリンク（FN0404-BR10）。本文に ari://wiki/{ID}・ari://note/{ID}（FN0004）を書いた Note・Wiki を返す。
// Wiki は全員の分、Note は本人の分だけを探す（ほかの人の Note は見せない）

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BacklinkRequest {
    // "wiki" か "note"
    pub kind: String,
    pub id: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BacklinkItem {
    pub kind: &'static str,
    pub id: String,
    pub title: String,
    pub updated_at: String,
}

// ID に使う文字（ここで切れていなければ、別の長い ID の頭が合っただけ）
fn id_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '-' || c == '_'
}

// 本文がこの ID へのリンクを含むか（ari://wiki/abc は ari://wiki/abcd に合わせない）
pub fn links_to(content: &str, needle: &str) -> bool {
    content.match_indices(needle).any(|(at, _)| {
        !content[at + needle.len()..]
            .chars()
            .next()
            .is_some_and(id_char)
    })
}

fn find(
    conn: &Connection,
    user_id: &str,
    kind: &str,
    id: &str,
) -> rusqlite::Result<Vec<BacklinkItem>> {
    let needle = format!("ari://{kind}/{id}");
    let mut items = Vec::new();
    // instr は LIKE と違い _ や % を特別な文字にしない
    let mut wikis = conn.prepare(
        "SELECT wiki_id, title, content, updated_at FROM wiki WHERE instr(content, ?1) > 0",
    )?;
    let rows = wikis.query_map(params![needle], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, String>(3)?,
        ))
    })?;
    for row in rows {
        let (wiki_id, title, content, updated_at) = row?;
        if !(kind == "wiki" && wiki_id == id) && links_to(&content, &needle) {
            items.push(BacklinkItem {
                kind: "wiki",
                id: wiki_id,
                title,
                updated_at,
            });
        }
    }
    let mut notes = conn.prepare(
        "SELECT note_id, title, content, updated_at FROM note WHERE user_id = ?2 AND instr(content, ?1) > 0",
    )?;
    let rows = notes.query_map(params![needle, user_id], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, String>(3)?,
        ))
    })?;
    for row in rows {
        let (note_id, title, content, updated_at) = row?;
        if !(kind == "note" && note_id == id) && links_to(&content, &needle) {
            items.push(BacklinkItem {
                kind: "note",
                id: note_id,
                title,
                updated_at,
            });
        }
    }
    // 新しく更新したものから
    items.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(items)
}

pub async fn get_backlinks(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<BacklinkRequest>,
) -> Result<Json<Vec<BacklinkItem>>, ApiError> {
    let conn = connection::connect();
    let user = auth::get_login_user(&conn, &state, &headers).ok_or(StatusCode::UNAUTHORIZED)?;
    if !matches!(request.kind.as_str(), "wiki" | "note") || !request.id.chars().all(id_char) {
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "対象が正しくありません",
        ));
    }
    let items = find(&conn, &user.user_id, &request.kind, &request.id).map_err(|e| {
        crate::elog!("get_backlinks error: {:?}", e);
        ApiError::from(StatusCode::INTERNAL_SERVER_ERROR)
    })?;
    Ok(Json(items))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_whole_ids_count_as_links() {
        let needle = "ari://wiki/abc";
        assert!(links_to("見て [手順](ari://wiki/abc?server=local)", needle));
        assert!(links_to("ari://wiki/abc", needle));
        assert!(links_to("ari://wiki/abcd と ari://wiki/abc)", needle));
        assert!(!links_to("ari://wiki/abcd", needle));
        assert!(!links_to("ari://wiki/abc_2", needle));
    }
}

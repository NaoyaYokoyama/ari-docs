use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

// 表のページ（軽いデータベース。FN1101）。列（名前・種類・選択肢）を決めて行を並べ、表・ボード・カレンダーで見る。
// 各行に本文（Markdown）を書ける。全員が見る・変える（Wiki と同じ）。計算式・表どうしのつなぎ・集計は作らない

pub const TITLE_MAX: usize = 50;
pub const COLUMN_MAX: usize = 30;
pub const COLUMN_NAME_MAX: usize = 30;
pub const OPTION_MAX: usize = 50;
pub const OPTION_NAME_MAX: usize = 30;
pub const ROW_MAX: usize = 5_000;
pub const ROW_TITLE_MAX: usize = 200;
pub const TEXT_MAX: usize = 1_000;
pub const BODY_MAX: usize = 100_000;
// 列の種類。文字・数・日付・選択・チェック・人
pub const COLUMN_TYPES: [&str; 6] = ["text", "number", "date", "select", "check", "person"];

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Column {
    pub id: String,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    // 選択の列の選択肢（並びのとおりにボードの列になる）
    #[serde(default)]
    pub options: Vec<String>,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SheetSummary {
    pub sheet_id: String,
    pub title: String,
    pub row_count: i64,
    pub updated_at: String,
    pub updated_by: String,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    pub row_id: String,
    pub title: String,
    pub values: Map<String, Value>,
    pub body: String,
    pub sort_order: i64,
    pub updated_at: String,
    pub updated_by: String,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Sheet {
    pub sheet_id: String,
    pub title: String,
    pub columns: Vec<Column>,
    pub rows: Vec<Row>,
    pub updated_at: String,
    pub updated_by: String,
}

// 行を作る・変える。変えないものは None
#[derive(Default)]
pub struct RowInput {
    pub title: Option<String>,
    // 送った列だけを変える（null はその列を空にする）
    pub values: Option<Map<String, Value>>,
    pub body: Option<String>,
}

#[derive(Debug)]
pub enum SheetError {
    Invalid(String),
    NotFound,
    Db(rusqlite::Error),
}

impl From<rusqlite::Error> for SheetError {
    fn from(error: rusqlite::Error) -> Self {
        Self::Db(error)
    }
}

fn invalid<T>(message: impl Into<String>) -> Result<T, SheetError> {
    Err(SheetError::Invalid(message.into()))
}

fn new_id(prefix: &str) -> String {
    format!("{prefix}_{}", uuid::Uuid::new_v4().simple())
}

// 更新した人の名前（消えた人は ID のまま）。SQL は決まった文だけで作る（database/sql_guard.rs）
const SELECT_SHEETS: &str = "SELECT sheet_id, title, (SELECT COUNT(*) FROM sheet_row WHERE sheet_row.sheet_id = sheet.sheet_id), updated_at,
    COALESCE((SELECT display_name FROM user WHERE user.user_id = sheet.updated_by), sheet.updated_by) FROM sheet ORDER BY updated_at DESC, title";
const SELECT_SHEET: &str = "SELECT title, columns, updated_at, COALESCE((SELECT display_name FROM user WHERE user.user_id = sheet.updated_by), sheet.updated_by) FROM sheet WHERE sheet_id = ?1";
const SELECT_ROWS: &str = "SELECT row_id, title, \"values\", body, sort_order, updated_at, COALESCE((SELECT display_name FROM user WHERE user.user_id = sheet_row.updated_by), sheet_row.updated_by) FROM sheet_row
    WHERE sheet_id = ?1 ORDER BY sort_order, created_at";
const SELECT_ROW: &str = "SELECT row_id, title, \"values\", body, sort_order, updated_at, COALESCE((SELECT display_name FROM user WHERE user.user_id = sheet_row.updated_by), sheet_row.updated_by), sheet_id FROM sheet_row WHERE row_id = ?1";

fn validate_title(title: &str) -> Result<String, SheetError> {
    let title = title.trim();
    if title.is_empty() {
        return invalid("名前を入力してください");
    }
    if title.chars().count() > TITLE_MAX {
        return invalid(format!("名前は {TITLE_MAX} 文字までです"));
    }
    Ok(title.to_string())
}

fn validate_columns(columns: &[Column]) -> Result<(), SheetError> {
    if columns.len() > COLUMN_MAX {
        return invalid(format!("列は {COLUMN_MAX} 個までです"));
    }
    let mut ids = std::collections::HashSet::new();
    for column in columns {
        if column.id.is_empty() || column.id.len() > 64 || !ids.insert(column.id.as_str()) {
            return invalid("列の ID が正しくありません");
        }
        let name = column.name.trim();
        if name.is_empty() {
            return invalid("列の名前を入力してください");
        }
        if name.chars().count() > COLUMN_NAME_MAX {
            return invalid(format!("列の名前は {COLUMN_NAME_MAX} 文字までです"));
        }
        if !COLUMN_TYPES.contains(&column.kind.as_str()) {
            return invalid("列の種類が正しくありません");
        }
        if column.options.len() > OPTION_MAX {
            return invalid(format!("選択肢は {OPTION_MAX} 個までです"));
        }
        let mut names = std::collections::HashSet::new();
        for option in &column.options {
            let option = option.trim();
            if option.is_empty() || option.chars().count() > OPTION_NAME_MAX {
                return invalid(format!("選択肢は 1〜{OPTION_NAME_MAX} 文字にしてください"));
            }
            if !names.insert(option) {
                return invalid(format!("選択肢「{option}」が重なっています"));
            }
        }
    }
    Ok(())
}

// 列の種類に合う値か。合わなければ画面に出す文言
fn validate_value(column: &Column, value: &Value) -> Result<(), String> {
    let ok = match (column.kind.as_str(), value) {
        (_, Value::Null) => true,
        ("text" | "person", Value::String(text)) => {
            let max = if column.kind == "person" {
                OPTION_NAME_MAX * 2
            } else {
                TEXT_MAX
            };
            if text.chars().count() > max {
                return Err(format!("「{}」は {max} 文字までです", column.name));
            }
            true
        }
        ("number", Value::Number(_)) => true,
        ("date", Value::String(text)) => {
            chrono::NaiveDate::parse_from_str(text, "%Y-%m-%d").is_ok()
        }
        ("select", Value::String(text)) => column.options.contains(text),
        ("check", Value::Bool(_)) => true,
        _ => false,
    };
    if ok {
        Ok(())
    } else {
        Err(format!("「{}」の値が正しくありません", column.name))
    }
}

fn read_columns(text: &str) -> Vec<Column> {
    serde_json::from_str(text).unwrap_or_default()
}

// 検索（FN1101-BR10）。名前の合う表のページと、名前・値・本文の合う行。名前に合うものを先に、同じなら新しい順。
// 行の名前は「表のページ / 行」
const SEARCH: &str = "SELECT sheet_id, '' AS row_id, title, updated_at, 1 AS by_title FROM sheet
    WHERE title LIKE '%' || ?1 || '%' ESCAPE '\\'
    UNION ALL
    SELECT r.sheet_id, r.row_id, s.title || ' / ' || CASE WHEN r.title = '' THEN '（名前なし）' ELSE r.title END, r.updated_at,
      r.title LIKE '%' || ?1 || '%' ESCAPE '\\'
    FROM sheet_row r JOIN sheet s ON s.sheet_id = r.sheet_id
    WHERE r.title LIKE '%' || ?1 || '%' ESCAPE '\\' OR r.\"values\" LIKE '%' || ?1 || '%' ESCAPE '\\' OR r.body LIKE '%' || ?1 || '%' ESCAPE '\\'
    ORDER BY 5 DESC, 4 DESC LIMIT ?2";

pub struct SearchHit {
    pub sheet_id: String,
    // 表のページそのものなら空
    pub row_id: String,
    pub title: String,
    pub updated_at: String,
}

pub fn search(
    conn: &Connection,
    keyword: &str,
    limit: i64,
) -> Result<Vec<SearchHit>, rusqlite::Error> {
    let mut stmt = conn.prepare(SEARCH)?;
    stmt.query_map(
        rusqlite::params![crate::repository::search::escape_like(keyword), limit],
        |row| {
            Ok(SearchHit {
                sheet_id: row.get(0)?,
                row_id: row.get(1)?,
                title: row.get(2)?,
                updated_at: row.get(3)?,
            })
        },
    )?
    .collect()
}

pub fn list(conn: &Connection) -> Result<Vec<SheetSummary>, rusqlite::Error> {
    let mut stmt = conn.prepare(SELECT_SHEETS)?;
    let rows = stmt.query_map([], |row| {
        Ok(SheetSummary {
            sheet_id: row.get(0)?,
            title: row.get(1)?,
            row_count: row.get(2)?,
            updated_at: row.get(3)?,
            updated_by: row.get(4)?,
        })
    })?;
    rows.collect()
}

fn find_columns(conn: &Connection, sheet_id: &str) -> Result<Vec<Column>, SheetError> {
    let columns: Option<String> = conn
        .query_row(
            "SELECT columns FROM sheet WHERE sheet_id = ?1",
            [sheet_id],
            |row| row.get(0),
        )
        .optional()?;
    columns
        .map(|text| read_columns(&text))
        .ok_or(SheetError::NotFound)
}

fn rows(conn: &Connection, sheet_id: &str) -> Result<Vec<Row>, rusqlite::Error> {
    let mut stmt = conn.prepare(SELECT_ROWS)?;
    let rows = stmt.query_map([sheet_id], to_row)?;
    rows.collect()
}

fn to_row(row: &rusqlite::Row) -> rusqlite::Result<Row> {
    let values: String = row.get(2)?;
    Ok(Row {
        row_id: row.get(0)?,
        title: row.get(1)?,
        values: serde_json::from_str(&values).unwrap_or_default(),
        body: row.get(3)?,
        sort_order: row.get(4)?,
        updated_at: row.get(5)?,
        updated_by: row.get(6)?,
    })
}

pub fn find(conn: &Connection, sheet_id: &str) -> Result<Sheet, SheetError> {
    let found = conn
        .query_row(SELECT_SHEET, [sheet_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
            ))
        })
        .optional()?;
    let (title, columns, updated_at, updated_by) = found.ok_or(SheetError::NotFound)?;
    Ok(Sheet {
        sheet_id: sheet_id.to_string(),
        title,
        columns: read_columns(&columns),
        rows: rows(conn, sheet_id)?,
        updated_at,
        updated_by,
    })
}

// 新しい表のページ。はじめは「状態」（未着手・進行中・完了）と「期限」の列を置く（ボード・カレンダーですぐ使えるように）
pub fn create(conn: &Connection, user_id: &str, title: &str) -> Result<Sheet, SheetError> {
    let title = validate_title(title)?;
    let sheet_id = new_id("sh");
    let columns = vec![
        Column {
            id: "status".into(),
            name: "状態".into(),
            kind: "select".into(),
            options: vec!["未着手".into(), "進行中".into(), "完了".into()],
        },
        Column {
            id: "due".into(),
            name: "期限".into(),
            kind: "date".into(),
            options: vec![],
        },
    ];
    conn.execute(
        "INSERT INTO sheet (sheet_id, title, columns, created_by, updated_by) VALUES (?1, ?2, ?3, ?4, ?4)",
        params![sheet_id, title, serde_json::to_string(&columns).unwrap_or_default(), user_id],
    )?;
    find(conn, &sheet_id)
}

fn touch(conn: &Connection, sheet_id: &str, user_id: &str) -> Result<(), rusqlite::Error> {
    conn.execute(
        "UPDATE sheet SET updated_at = CURRENT_TIMESTAMP, updated_by = ?2 WHERE sheet_id = ?1",
        [sheet_id, user_id],
    )?;
    Ok(())
}

// 名前・列を変える。消した列・選択肢から消えた値は、行からも消す
pub fn update(
    conn: &Connection,
    user_id: &str,
    sheet_id: &str,
    title: Option<&str>,
    columns: Option<Vec<Column>>,
) -> Result<Sheet, SheetError> {
    let current = find_columns(conn, sheet_id)?;
    if let Some(title) = title {
        let title = validate_title(title)?;
        conn.execute(
            "UPDATE sheet SET title = ?2 WHERE sheet_id = ?1",
            [sheet_id, &title],
        )?;
    }
    if let Some(mut columns) = columns {
        for column in &mut columns {
            column.name = column.name.trim().to_string();
            column.options = column
                .options
                .iter()
                .map(|option| option.trim().to_string())
                .collect();
        }
        validate_columns(&columns)?;
        conn.execute(
            "UPDATE sheet SET columns = ?2 WHERE sheet_id = ?1",
            [
                sheet_id,
                &serde_json::to_string(&columns).unwrap_or_default(),
            ],
        )?;
        if columns != current {
            clean_values(conn, sheet_id, &columns)?;
        }
    }
    touch(conn, sheet_id, user_id)?;
    find(conn, sheet_id)
}

// 列の決まりに合わなくなった値（消した列・種類を変えた列・無くなった選択肢）を除く
fn clean_values(
    conn: &Connection,
    sheet_id: &str,
    columns: &[Column],
) -> Result<(), rusqlite::Error> {
    for row in rows(conn, sheet_id)? {
        let values: Map<String, Value> = row
            .values
            .iter()
            .filter(|(id, value)| {
                columns
                    .iter()
                    .find(|column| &column.id == *id)
                    .is_some_and(|column| validate_value(column, value).is_ok())
            })
            .map(|(id, value)| (id.clone(), value.clone()))
            .collect();
        if values != row.values {
            conn.execute(
                "UPDATE sheet_row SET \"values\" = ?2 WHERE row_id = ?1",
                [&row.row_id, &Value::Object(values).to_string()],
            )?;
        }
    }
    Ok(())
}

pub fn delete(conn: &Connection, sheet_id: &str) -> Result<(), SheetError> {
    find_columns(conn, sheet_id)?;
    conn.execute("DELETE FROM sheet_row WHERE sheet_id = ?1", [sheet_id])?;
    conn.execute("DELETE FROM sheet WHERE sheet_id = ?1", [sheet_id])?;
    Ok(())
}

// 送った値を今の値に重ねる（null はその列を空にする）
fn merge_values(
    columns: &[Column],
    current: &Map<String, Value>,
    changes: &Map<String, Value>,
) -> Result<Map<String, Value>, SheetError> {
    let mut values = current.clone();
    for (id, value) in changes {
        let Some(column) = columns.iter().find(|column| &column.id == id) else {
            return invalid("無い列の値です");
        };
        validate_value(column, value).map_err(SheetError::Invalid)?;
        let empty = value.is_null() || value.as_str().is_some_and(|text| text.is_empty());
        if empty {
            values.remove(id);
        } else {
            values.insert(id.clone(), value.clone());
        }
    }
    Ok(values)
}

fn validate_row(input: &RowInput) -> Result<(), SheetError> {
    if input
        .title
        .as_ref()
        .is_some_and(|title| title.chars().count() > ROW_TITLE_MAX)
    {
        return invalid(format!("名前は {ROW_TITLE_MAX} 文字までです"));
    }
    if input
        .body
        .as_ref()
        .is_some_and(|body| body.chars().count() > BODY_MAX)
    {
        return invalid(format!("本文は {BODY_MAX} 文字までです"));
    }
    Ok(())
}

pub fn find_row(conn: &Connection, row_id: &str) -> Result<(String, Row), SheetError> {
    conn.query_row(SELECT_ROW, [row_id], |row| {
        Ok((row.get::<_, String>(7)?, to_row(row)?))
    })
    .optional()?
    .ok_or(SheetError::NotFound)
}

// 行を一番下に足す
pub fn create_row(
    conn: &Connection,
    user_id: &str,
    sheet_id: &str,
    input: RowInput,
) -> Result<Row, SheetError> {
    let columns = find_columns(conn, sheet_id)?;
    validate_row(&input)?;
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM sheet_row WHERE sheet_id = ?1",
        [sheet_id],
        |row| row.get(0),
    )?;
    if count as usize >= ROW_MAX {
        return invalid(format!("行は {ROW_MAX} 行までです"));
    }
    let values = merge_values(&columns, &Map::new(), &input.values.unwrap_or_default())?;
    let row_id = new_id("sr");
    let order: i64 = conn.query_row(
        "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM sheet_row WHERE sheet_id = ?1",
        [sheet_id],
        |row| row.get(0),
    )?;
    conn.execute(
        "INSERT INTO sheet_row (row_id, sheet_id, title, \"values\", body, sort_order, updated_by) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            row_id,
            sheet_id,
            input.title.unwrap_or_default().trim(),
            Value::Object(values).to_string(),
            input.body.unwrap_or_default(),
            order,
            user_id,
        ],
    )?;
    touch(conn, sheet_id, user_id)?;
    Ok(find_row(conn, &row_id)?.1)
}

pub fn update_row(
    conn: &Connection,
    user_id: &str,
    row_id: &str,
    input: RowInput,
) -> Result<Row, SheetError> {
    let (sheet_id, current) = find_row(conn, row_id)?;
    validate_row(&input)?;
    let columns = find_columns(conn, &sheet_id)?;
    let values = match &input.values {
        Some(changes) => merge_values(&columns, &current.values, changes)?,
        None => current.values.clone(),
    };
    conn.execute(
        "UPDATE sheet_row SET title = ?2, \"values\" = ?3, body = ?4, updated_by = ?5, updated_at = CURRENT_TIMESTAMP WHERE row_id = ?1",
        params![
            row_id,
            input.title.as_deref().map(str::trim).unwrap_or(&current.title),
            Value::Object(values).to_string(),
            input.body.as_deref().unwrap_or(&current.body),
            user_id,
        ],
    )?;
    touch(conn, &sheet_id, user_id)?;
    Ok(find_row(conn, row_id)?.1)
}

pub fn delete_row(conn: &Connection, user_id: &str, row_id: &str) -> Result<(), SheetError> {
    let (sheet_id, _) = find_row(conn, row_id)?;
    conn.execute("DELETE FROM sheet_row WHERE row_id = ?1", [row_id])?;
    touch(conn, &sheet_id, user_id)?;
    Ok(())
}

// 行の並びを送った順にする（送らなかった行はその後ろ）
pub fn reorder_rows(
    conn: &Connection,
    user_id: &str,
    sheet_id: &str,
    row_ids: &[String],
) -> Result<(), SheetError> {
    find_columns(conn, sheet_id)?;
    let mut order: Vec<String> = row_ids.to_vec();
    for row in rows(conn, sheet_id)? {
        if !order.contains(&row.row_id) {
            order.push(row.row_id);
        }
    }
    for (index, row_id) in order.iter().enumerate() {
        conn.execute(
            "UPDATE sheet_row SET sort_order = ?3 WHERE row_id = ?1 AND sheet_id = ?2",
            params![row_id, sheet_id, index as i64],
        )?;
    }
    touch(conn, sheet_id, user_id)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::migration::migrate;
    use serde_json::json;

    fn values(value: Value) -> Map<String, Value> {
        value.as_object().unwrap().clone()
    }

    #[test]
    fn search_sheets_and_rows() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn);
        let sheet = create(&conn, "u1", "顧客").unwrap();
        create_row(
            &conn,
            "u1",
            &sheet.sheet_id,
            RowInput {
                title: Some("A 社".into()),
                values: Some(values(json!({ "status": "進行中" }))),
                body: Some("見積りは 100% 値引き".into()),
            },
        )
        .unwrap();
        let titles = |word: &str| -> Vec<String> {
            search(&conn, word, 10)
                .unwrap()
                .into_iter()
                .map(|hit| hit.title)
                .collect()
        };
        assert_eq!(titles("顧客"), vec!["顧客"]);
        assert_eq!(titles("A 社"), vec!["顧客 / A 社"]);
        // 値・本文でも見つかる。% はそのままの文字として探す
        assert_eq!(titles("進行中"), vec!["顧客 / A 社"]);
        assert_eq!(titles("100%"), vec!["顧客 / A 社"]);
        assert!(titles("200%").is_empty());
        let hit = &search(&conn, "見積り", 10).unwrap()[0];
        assert_eq!(hit.sheet_id, sheet.sheet_id);
        assert!(!hit.row_id.is_empty());
    }

    #[test]
    fn create_rows_and_values() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn);
        let sheet = create(&conn, "u1", " 案件 ").unwrap();
        assert_eq!(sheet.title, "案件");
        assert_eq!(sheet.columns.len(), 2);
        let row = create_row(
            &conn,
            "u1",
            &sheet.sheet_id,
            RowInput {
                title: Some("A 社".into()),
                values: Some(values(json!({ "status": "進行中", "due": "2026-12-05" }))),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(row.values["status"], "進行中");
        // 選択肢に無い値・日付でないものは断る
        for wrong in [
            json!({ "status": "保留" }),
            json!({ "due": "12/5" }),
            json!({ "nothing": "x" }),
        ] {
            assert!(matches!(
                update_row(
                    &conn,
                    "u1",
                    &row.row_id,
                    RowInput {
                        values: Some(values(wrong)),
                        ..Default::default()
                    }
                ),
                Err(SheetError::Invalid(_))
            ));
        }
        // null・空の文字は消す。送らなかった列はそのまま
        let row = update_row(
            &conn,
            "u1",
            &row.row_id,
            RowInput {
                values: Some(values(json!({ "due": null }))),
                body: Some("メモ".into()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(row.values.get("due"), None);
        assert_eq!(row.values["status"], "進行中");
        assert_eq!(row.body, "メモ");
        assert_eq!(row.title, "A 社");
        assert_eq!(list(&conn).unwrap()[0].row_count, 1);
    }

    #[test]
    fn changing_columns_cleans_values() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn);
        let sheet = create(&conn, "u1", "案件").unwrap();
        let row = create_row(
            &conn,
            "u1",
            &sheet.sheet_id,
            RowInput {
                values: Some(values(json!({ "status": "完了", "due": "2026-12-05" }))),
                ..Default::default()
            },
        )
        .unwrap();
        // 「完了」を選択肢から外し、期限の列を消す
        let columns = vec![Column {
            id: "status".into(),
            name: "状態".into(),
            kind: "select".into(),
            options: vec!["未着手".into(), "進行中".into()],
        }];
        update(&conn, "u1", &sheet.sheet_id, None, Some(columns)).unwrap();
        let (_, row) = find_row(&conn, &row.row_id).unwrap();
        assert!(row.values.is_empty());
        // 同じ選択肢・空の名前・知らない種類は断る
        for wrong in [
            Column {
                id: "a".into(),
                name: "a".into(),
                kind: "select".into(),
                options: vec!["x".into(), "x".into()],
            },
            Column {
                id: "a".into(),
                name: " ".into(),
                kind: "text".into(),
                options: vec![],
            },
            Column {
                id: "a".into(),
                name: "a".into(),
                kind: "formula".into(),
                options: vec![],
            },
        ] {
            assert!(matches!(
                update(&conn, "u1", &sheet.sheet_id, None, Some(vec![wrong])),
                Err(SheetError::Invalid(_))
            ));
        }
    }

    #[test]
    fn reorder_and_delete() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn);
        let sheet = create(&conn, "u1", "案件").unwrap();
        let ids: Vec<String> = ["a", "b", "c"]
            .iter()
            .map(|title| {
                create_row(
                    &conn,
                    "u1",
                    &sheet.sheet_id,
                    RowInput {
                        title: Some(title.to_string()),
                        ..Default::default()
                    },
                )
                .unwrap()
                .row_id
            })
            .collect();
        reorder_rows(
            &conn,
            "u1",
            &sheet.sheet_id,
            &[ids[2].clone(), ids[0].clone()],
        )
        .unwrap();
        let titles: Vec<String> = find(&conn, &sheet.sheet_id)
            .unwrap()
            .rows
            .into_iter()
            .map(|row| row.title)
            .collect();
        assert_eq!(titles, ["c", "a", "b"]);
        delete_row(&conn, "u1", &ids[0]).unwrap();
        assert_eq!(find(&conn, &sheet.sheet_id).unwrap().rows.len(), 2);
        delete(&conn, &sheet.sheet_id).unwrap();
        assert!(matches!(
            find(&conn, &sheet.sheet_id),
            Err(SheetError::NotFound)
        ));
        assert!(matches!(
            find_row(&conn, &ids[1]),
            Err(SheetError::NotFound)
        ));
    }
}

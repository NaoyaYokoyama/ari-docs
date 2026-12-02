use serde::Deserialize;
use serde_json::{Map, Value};

use crate::service::sheet::{Column, RowInput};

// 表のページ（FN1101）
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetCreateRequest {
    pub title: String,
}

// 名前・列を変える。変えないものは送らない
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetUpdateRequest {
    pub sheet_id: String,
    pub title: Option<String>,
    pub columns: Option<Vec<Column>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetIdRequest {
    pub sheet_id: String,
}

// 行を作る（sheetId）・変える（rowId）。変えないものは送らない
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RowRequest {
    #[serde(default)]
    pub sheet_id: String,
    #[serde(default)]
    pub row_id: String,
    pub title: Option<String>,
    pub values: Option<Map<String, Value>>,
    pub body: Option<String>,
}

impl RowRequest {
    pub fn input(self) -> RowInput {
        RowInput {
            title: self.title,
            values: self.values,
            body: self.body,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RowIdRequest {
    pub row_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RowOrderRequest {
    pub sheet_id: String,
    pub row_ids: Vec<String>,
}

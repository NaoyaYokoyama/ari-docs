-- ============================================
-- Migration : T031
-- Description : 表のページ（軽いデータベース。FN1101）。全員が見る・変える（Wiki と同じ）。
--               列の決まり（名前・種類・選択肢）は columns（JSON）、行の値は values（JSON。列 ID → 値）に入れる
-- ============================================

CREATE TABLE IF NOT EXISTS sheet (
    sheet_id TEXT PRIMARY KEY,

    title TEXT NOT NULL,

    -- 列の決まり。[{"id","name","type","options"}]。type は text / number / date / select / check / person
    columns TEXT NOT NULL DEFAULT '[]',

    created_by TEXT NOT NULL,

    updated_by TEXT NOT NULL,

    -- 日時はほかの表と同じく UTC
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sheet_row (
    row_id TEXT PRIMARY KEY,

    sheet_id TEXT NOT NULL,

    -- 行の名前（1 つ目の列。いつもある）
    title TEXT NOT NULL DEFAULT '',

    -- 列 ID → 値（文字・数・日付 YYYY-MM-DD・選択肢の名前・true/false・人の名前）
    "values" TEXT NOT NULL DEFAULT '{}',

    -- 行の本文（Markdown）
    body TEXT NOT NULL DEFAULT '',

    -- 並び（小さいほど上）
    sort_order INTEGER NOT NULL DEFAULT 0,

    updated_by TEXT NOT NULL,

    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_sheet_row_sheet ON sheet_row (sheet_id, sort_order);

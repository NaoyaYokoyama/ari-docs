-- ============================================
-- Migration : T030
-- Description : 見張り（FN0603）。見張る Wiki・フォルダと、変更をどこまで見たか（変更の記録 audit_log の log_id）
-- ============================================

DROP TABLE IF EXISTS watch;
DROP TABLE IF EXISTS watch_seen;

CREATE TABLE watch (
  user_id TEXT NOT NULL,
  -- wiki か folder
  kind TEXT NOT NULL,
  -- Wiki ID か、folder/ からのフォルダのパス（一番上は空）
  target TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, kind, target)
);

CREATE TABLE watch_seen (
  user_id TEXT PRIMARY KEY,
  -- ここまでの変更は見た（これより大きい log_id が新しいもの）
  seen_id INTEGER NOT NULL DEFAULT 0
);

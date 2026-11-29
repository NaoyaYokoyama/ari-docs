-- ============================================
-- Migration : T029
-- Description : 変更の記録（監査ログ。FN0905）。共有モードで、だれが・いつ・何を変えたか（ファイル・Wiki・ユーザー・設定・ログイン）
-- ============================================

DROP TABLE IF EXISTS audit_log;

CREATE TABLE audit_log (
  log_id INTEGER PRIMARY KEY AUTOINCREMENT,
  -- UTC の "YYYY-MM-DD HH:MM:SS"
  at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- した人（ユーザーを消しても名前が分かるよう、その時の表示名も残す。ログインの失敗は打った ID）
  user_id TEXT NOT NULL DEFAULT '',
  user_name TEXT NOT NULL DEFAULT '',
  -- 操作（file.move・wiki.update など。service/audit.rs）
  action TEXT NOT NULL,
  -- 対象（ファイルは folder/ からのパス、Wiki は ID、ユーザーは ID）と、その名前
  target TEXT NOT NULL DEFAULT '',
  target_name TEXT NOT NULL DEFAULT '',
  -- 移動・名前の変更の前のパス（見張り（FN0603）で元の場所も見るため）
  source TEXT NOT NULL DEFAULT '',
  -- 詳しく（件数・変えた設定など）
  detail TEXT NOT NULL DEFAULT ''
);

CREATE INDEX idx_audit_log_at ON audit_log(at);

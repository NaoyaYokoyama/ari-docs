-- ============================================
-- Migration : T033
-- Description : 表のページ（T031。v0.5.14 だけにあった）をやめたので、表 sheet・sheet_row を消す
-- ============================================

DROP INDEX IF EXISTS idx_sheet_row_sheet;
DROP TABLE IF EXISTS sheet_row;
DROP TABLE IF EXISTS sheet;

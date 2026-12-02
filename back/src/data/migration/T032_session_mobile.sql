-- ============================================
-- Migration : T032
-- Description : スマホ用の画面（FN1201）からのログインか。サーバーの設定でスマホからのダウンロードを止めるのに使う（FN1201-BR10）
-- ============================================

ALTER TABLE session ADD COLUMN mobile INTEGER NOT NULL DEFAULT 0;

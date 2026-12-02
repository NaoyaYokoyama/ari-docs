-- ============================================
-- Migration : T034
-- Description : Note・Wiki の一番上の「ひな形」フォルダを「テンプレート」に名前を変える（FN0401-BR16）。
--               同じ場所に「テンプレート」がもうあれば変えない（Wiki は全員で 1 つ、Note は人ごと）
-- ============================================

UPDATE content_folder
SET name = 'テンプレート'
WHERE parent_id = ''
  AND name = 'ひな形'
  AND NOT EXISTS (
    SELECT 1
    FROM content_folder AS other
    WHERE other.kind = content_folder.kind
      AND other.parent_id = ''
      AND other.name = 'テンプレート'
      AND (content_folder.kind = 'wiki' OR other.user_id = content_folder.user_id)
  );

---
id: TBL1102
title: 表のページの行
type: テーブル
status: 草案
related: [FN1101, TBL1101]
updated: 2026-12-02
---

# TBL1102 表のページの行

## 1. 概要

| 項目 | 値 |
|---|---|
| 物理名 | `sheet_row` |
| 概要 | 表のページ（FN1101）の 1 行。名前・列の値・本文 |
| 定義（正） | `back/src/data/migration/T031_sheet.sql` |

## 2. カラム

| 物理名 | 論理名 | 型 | NULL | 既定値 | 意味・値のルール |
|---|---|---|---|---|---|
| `row_id` | 行 ID | TEXT | 不可 | - | `sr_` で始まる ID |
| `sheet_id` | 表のページ ID | TEXT | 不可 | - | `sheet.sheet_id`。表のページを消すと行も消す |
| `title` | 名前 | TEXT | 不可 | 空 | 200 文字まで |
| `values` | 値 | TEXT | 不可 | `{}` | JSON。列 ID → 値（文字・数・`YYYY-MM-DD`・選択肢の名前・true/false・人の名前）。空の列は入れない。列の決まりに合わない値は入れない（列を変えたときに消す） |
| `body` | 本文 | TEXT | 不可 | 空 | Markdown。10 万文字まで |
| `sort_order` | 並び | INTEGER | 不可 | 0 | 小さいほど上。足すと一番下 |
| `updated_by` | 更新した人 | TEXT | 不可 | - | `user.user_id` |
| `created_at`・`updated_at` | 作成・更新日時 | TEXT | 不可 | 今 | UTC |

## 3. インデックス

| 名前 | 列 |
|---|---|
| `idx_sheet_row_sheet` | `sheet_id`, `sort_order` |

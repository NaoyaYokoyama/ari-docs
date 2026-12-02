---
id: TBL1101
title: 表のページ
type: テーブル
status: 草案
related: [FN1101, TBL1102]
updated: 2026-12-02
---

# TBL1101 表のページ

## 1. 概要

| 項目 | 値 |
|---|---|
| 物理名 | `sheet` |
| 概要 | 表のページ（FN1101）の名前と列の決まり。全員のもの |
| 定義（正） | `back/src/data/migration/T031_sheet.sql` |

## 2. カラム

| 物理名 | 論理名 | 型 | NULL | 既定値 | 意味・値のルール |
|---|---|---|---|---|---|
| `sheet_id` | 表のページ ID | TEXT | 不可 | - | `sh_` で始まる ID |
| `title` | 名前 | TEXT | 不可 | - | 50 文字まで |
| `columns` | 列の決まり | TEXT | 不可 | `[]` | JSON。`[{"id","name","type","options"}]`。type は `text`・`number`・`date`・`select`・`check`・`person`。30 列まで |
| `created_by` | 作った人 | TEXT | 不可 | - | `user.user_id` |
| `updated_by` | 更新した人 | TEXT | 不可 | - | 名前・列・行を変えた人 |
| `created_at`・`updated_at` | 作成・更新日時 | TEXT | 不可 | 今 | UTC。行を変えたときも更新する |

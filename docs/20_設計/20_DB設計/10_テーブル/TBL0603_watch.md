---
id: TBL0603
title: 見張り
type: テーブル
status: レビュー中
related: [FN0603, API0614, API0615]
updated: 2026-11-29
---

# TBL0603 見張り

## 1. 概要

| 項目 | 値 |
|---|---|
| 物理名 | `watch` |
| 概要 | 見張る Wiki・フォルダ（FN0603）。本人だけのもの |
| 定義（正） | `back/src/data/migration/T030_watch.sql` |

## 2. カラム

| 物理名 | 論理名 | 型 | NULL | 既定値 | 意味・値のルール |
|---|---|---|---|---|---|
| `user_id` | 見張る人 | TEXT | 不可 | - | ユーザー ID |
| `kind` | 種類 | TEXT | 不可 | - | `wiki` / `folder` |
| `target` | 対象 | TEXT | 不可 | - | Wiki ID か folder/ からのフォルダのパス（一番上は空）。フォルダを ari-works で移したら付け替える |
| `created_at` | 付けた日時 | TEXT | 不可 | CURRENT_TIMESTAMP | UTC |

## 3. キー・インデックス

- 主キー: (`user_id`, `kind`, `target`)

## 4. 未決事項

-

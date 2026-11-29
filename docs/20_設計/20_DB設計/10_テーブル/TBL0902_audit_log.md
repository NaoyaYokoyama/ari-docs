---
id: TBL0902
title: 変更の記録
type: テーブル
status: レビュー中
related: [FN0905, API0917, FN0603]
updated: 2026-11-29
---

# TBL0902 変更の記録

## 1. 概要

| 項目 | 値 |
|---|---|
| 物理名 | `audit_log` |
| 概要 | 共有モードの変更の記録（監査ログ。FN0905）。バックアップから復元しても今のものを残す（KEEP_TABLES） |
| 定義（正） | `back/src/data/migration/T029_audit_log.sql` |

## 2. カラム

| 物理名 | 論理名 | 型 | NULL | 既定値 | 意味・値のルール |
|---|---|---|---|---|---|
| `log_id` | 番号 | INTEGER | 不可 | AUTOINCREMENT | 新しいほど大きい。消しても使い回さない（見張りのどこまで見たかに使うため） |
| `at` | 日時 | TEXT | 不可 | CURRENT_TIMESTAMP | UTC |
| `user_id` | した人 | TEXT | 不可 | '' | ユーザー ID（ログインの失敗は打った ID） |
| `user_name` | した人の名前 | TEXT | 不可 | '' | その時の表示名 |
| `action` | 操作 | TEXT | 不可 | - | `file.move` など（`service/audit.rs`） |
| `target` | 対象 | TEXT | 不可 | '' | ファイルは folder/ からのパス、Wiki は ID、ユーザーは ID |
| `target_name` | 対象の名前 | TEXT | 不可 | '' | ファイル名・Wiki のタイトル・表示名 |
| `source` | 前のパス | TEXT | 不可 | '' | 移動・名前の変更の前 |
| `detail` | 詳しく | TEXT | 不可 | '' | 件数・前の場所・変えた設定・接続元など |

## 3. キー・インデックス

- 主キー: `log_id`
- インデックス: `idx_audit_log_at`（`at`。日数を過ぎたものを消すため）

## 4. 未決事項

-

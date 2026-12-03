// 画面に出す日時の文字。サーバーの時刻（現地時刻）の "YYYY/MM/DD HH:MM" にそろえる

use std::time::SystemTime;

use chrono::{DateTime, Local, NaiveDateTime};

const MINUTES: &str = "%Y/%m/%d %H:%M";

/// UNIX 秒を "YYYY/MM/DD HH:MM" にする。読めなければ空
pub fn local_minutes(seconds: i64) -> String {
    DateTime::from_timestamp(seconds, 0)
        .map(|time| time.with_timezone(&Local).format(MINUTES).to_string())
        .unwrap_or_default()
}

/// ファイルの更新日時などを "YYYY/MM/DD HH:MM" にする
pub fn local_minutes_of(time: SystemTime) -> String {
    DateTime::<Local>::from(time).format(MINUTES).to_string()
}

/// DB の UTC の日時（"YYYY-MM-DD HH:MM:SS"。Note・Wiki の updated_at など）を UNIX 秒にする
pub fn utc_text_seconds(text: &str) -> Option<i64> {
    NaiveDateTime::parse_from_str(text, "%Y-%m-%d %H:%M:%S")
        .ok()
        .map(|time| time.and_utc().timestamp())
}

/// DB の UTC の日時を "YYYY/MM/DD HH:MM" にする。読めなければそのまま
pub fn local_minutes_from_utc(utc: &str) -> String {
    match utc_text_seconds(utc) {
        Some(seconds) => local_minutes(seconds),
        None => utc.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn utc_text_is_shown_in_local_minutes() {
        assert!(local_minutes_from_utc("2026-10-30 01:02:03").starts_with("2026/10/30"));
        assert_eq!(local_minutes_from_utc("bad"), "bad");
        assert_eq!(utc_text_seconds("1970-01-01 00:01:00"), Some(60));
        assert_eq!(local_minutes(0).len(), "1970/01/01 09:00".len());
    }
}

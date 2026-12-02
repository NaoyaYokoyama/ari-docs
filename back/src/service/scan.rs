use std::sync::Mutex;

use crate::search::{
    extract,
    ocr::{self, Engine},
};

// 文字を読み取る道具（FN1008）。画像・PDF の文字を、このサーバー（個人用ならこの PC）の文字認識で読む。
// 外のサイトには送らない。読んだものはどこにも残さない（画面で Note に残すかを決める）

// 受け取る大きさの上限
pub const MAX_BYTES: usize = 30 * 1024 * 1024;

// 重いので同時に 1 つだけ読む（ほかの人の分は前が終わるまで待つ）
static RUNNING: Mutex<()> = Mutex::new(());

#[derive(Debug)]
pub enum ScanError {
    // 文字認識のモデルが無い（理由）
    Unavailable(String),
    TooLarge,
    // 読めない形式・壊れたファイル（理由）
    Invalid(String),
    Failed(String),
}

fn is_pdf(name: &str, bytes: &[u8]) -> bool {
    bytes.starts_with(b"%PDF") || name.to_lowercase().ends_with(".pdf")
}

// name はファイル名（拡張子で PDF か画像かを見る。画面の写しを貼ったときは空でもよい）
pub fn scan(name: &str, bytes: &[u8]) -> Result<String, ScanError> {
    if !ocr::available() {
        return Err(ScanError::Unavailable(ocr::status().message.clone()));
    }
    if bytes.len() > MAX_BYTES {
        return Err(ScanError::TooLarge);
    }
    let _running = RUNNING
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut engine = Engine::new();
    let text = if is_pdf(name, bytes) {
        extract::pdf_text_with_ocr(bytes, name, &mut engine).map_err(ScanError::Invalid)?
    } else {
        match engine.recognize_bytes(bytes) {
            Some(result) => result.map_err(ScanError::Failed)?,
            None => {
                return Err(ScanError::Invalid(
                    "画像として読めませんでした（PNG・JPEG・BMP・GIF・TIFF・WebP の画像か PDF を選んでください。とても大きい画像も読めません）"
                        .to_string(),
                ));
            }
        }
    };
    Ok(tidy(&text))
}

// 行の前後の空白を落とし、3 行以上の空行を 1 つにする
fn tidy(text: &str) -> String {
    let mut out: Vec<&str> = Vec::new();
    for line in text.lines().map(str::trim_end) {
        if line.trim().is_empty() && out.last().is_none_or(|last| last.trim().is_empty()) {
            continue;
        }
        out.push(line);
    }
    while out.last().is_some_and(|last| last.trim().is_empty()) {
        out.pop();
    }
    out.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tidy_removes_extra_blank_lines() {
        assert_eq!(tidy("\n\na  \n\n\n\nb\n\n"), "a\n\nb");
    }

    #[test]
    fn pdf_is_found_by_content_or_name() {
        assert!(is_pdf("", b"%PDF-1.7"));
        assert!(is_pdf("見積.PDF", b""));
        assert!(!is_pdf("画面.png", b"\x89PNG"));
    }
}

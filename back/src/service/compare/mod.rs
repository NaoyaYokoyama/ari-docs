// 比べる（docs の FN0304）。WinMerge のように、2 つのファイル・フォルダの違いを、非エンジニアにもわかる形で返す。
// - Excel など: シートごとに行をそろえ、変わったセルの場所を返す（画面は表で並べて色を付ける）
// - Word・PowerPoint・PDF・テキスト: 文字を取り出して返す（行・文字の違いは画面で出す。front の lib/lineDiff.ts）
// - そのほか（画像など）: 同じか違うかと大きさだけ
// - フォルダ: 中のファイルを、同じ・違う・片方だけに分ける
use serde::Serialize;
use std::fs;
use std::io::{self, Read};
use std::path::Path;

use crate::search::extract;

mod diff;
mod folder;
mod sheet;

pub use folder::{FolderCompare, compare_folders};
pub use sheet::SheetCompare;
use sheet::compare_workbooks;

#[derive(Serialize, Debug)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum FileCompare {
    // 文字のファイル（Word・PowerPoint・PDF・テキスト）
    #[serde(rename_all = "camelCase")]
    Text { left: String, right: String },
    // 表計算（Excel など）
    #[serde(rename_all = "camelCase")]
    Sheets { sheets: Vec<SheetCompare> },
    // そのほか。中身が同じか
    #[serde(rename_all = "camelCase")]
    Binary {
        same: bool,
        left_size: u64,
        right_size: u64,
    },
}

// 2 つのファイルを比べる
pub fn compare_files(left: &Path, right: &Path) -> Result<FileCompare, String> {
    if extract::is_spreadsheet(left) && extract::is_spreadsheet(right) {
        return Ok(FileCompare::Sheets {
            sheets: compare_workbooks(left, right)?,
        });
    }
    if let (Some(left_text), Some(right_text)) = (
        extract::extract_for_compare(left)?,
        extract::extract_for_compare(right)?,
    ) {
        return Ok(FileCompare::Text {
            left: left_text,
            right: right_text,
        });
    }
    let size = |path: &Path| fs::metadata(path).map(|meta| meta.len()).unwrap_or(0);
    Ok(FileCompare::Binary {
        same: same_content(left, right).map_err(|e| e.to_string())?,
        left_size: size(left),
        right_size: size(right),
    })
}

// 中身が同じか（大きさが違えば読まない）。少しずつ読んで比べ、違うところがあればそこでやめる
fn same_content(left: &Path, right: &Path) -> io::Result<bool> {
    if fs::metadata(left)?.len() != fs::metadata(right)?.len() {
        return Ok(false);
    }
    let (mut a, mut b) = (fs::File::open(left)?, fs::File::open(right)?);
    let (mut buf_a, mut buf_b) = (vec![0u8; 64 * 1024], vec![0u8; 64 * 1024]);
    loop {
        let read = read_full(&mut a, &mut buf_a)?;
        if read != read_full(&mut b, &mut buf_b)? || buf_a[..read] != buf_b[..read] {
            return Ok(false);
        }
        if read == 0 {
            return Ok(true);
        }
    }
}

// buffer がいっぱいになるか、終わりまで読む
fn read_full(file: &mut fs::File, buffer: &mut [u8]) -> io::Result<usize> {
    let mut total = 0;
    while total < buffer.len() {
        let read = file.read(&mut buffer[total..])?;
        if read == 0 {
            break;
        }
        total += read;
    }
    Ok(total)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folders_are_compared_by_content() {
        let dir = std::env::temp_dir().join(format!("ari-compare-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let (left, right) = (dir.join("left"), dir.join("right"));
        fs::create_dir_all(left.join("sub/deep")).unwrap();
        fs::create_dir_all(right.join("other")).unwrap();
        fs::write(left.join("same.txt"), "a").unwrap();
        fs::write(right.join("same.txt"), "a").unwrap();
        fs::write(left.join("diff.txt"), "a").unwrap();
        fs::write(right.join("diff.txt"), "b").unwrap();
        fs::write(left.join("sub/deep/x.txt"), "x").unwrap();
        fs::write(right.join("other/y.txt"), "y").unwrap();
        let result = compare_folders(&left, &right).unwrap();
        let list: Vec<(&str, &str)> = result
            .entries
            .iter()
            .map(|entry| (entry.path.as_str(), entry.status))
            .collect();
        assert_eq!(
            list,
            [
                ("diff.txt", "changed"),
                ("other", "onlyRight"),
                ("same.txt", "same"),
                ("sub", "onlyLeft"),
            ]
        );
        assert!(!result.truncated);
        // 文字のファイル・そのほか
        let text = compare_files(&left.join("diff.txt"), &right.join("diff.txt")).unwrap();
        assert!(matches!(text, FileCompare::Text { .. }));
        fs::write(left.join("a.bin"), [0u8, 1]).unwrap();
        fs::write(right.join("a.bin"), [0u8, 1]).unwrap();
        let binary = compare_files(&left.join("a.bin"), &right.join("a.bin")).unwrap();
        assert!(matches!(binary, FileCompare::Binary { same: true, .. }));
        fs::remove_dir_all(&dir).unwrap();
    }
}

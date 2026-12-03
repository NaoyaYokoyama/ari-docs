// フォルダを比べる。中のファイルを、同じ・違う・片方だけに分ける
use serde::Serialize;
use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use super::same_content;

// フォルダの中のファイルの数の上限
const MAX_ENTRIES: usize = 5000;

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FolderEntry {
    // 比べたフォルダからの相対パス（/ 区切り）
    pub path: String,
    // same / changed / onlyLeft / onlyRight
    pub status: &'static str,
    pub is_dir: bool,
    pub left_size: Option<u64>,
    pub right_size: Option<u64>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FolderCompare {
    pub entries: Vec<FolderEntry>,
    pub truncated: bool,
}

// 2 つのフォルダを比べる。中のファイル・フォルダを相対パスで組にし、パスの順に返す
pub fn compare_folders(left: &Path, right: &Path) -> io::Result<FolderCompare> {
    let mut truncated = false;
    let left_items = walk(left, &mut truncated)?;
    let right_items = walk(right, &mut truncated)?;
    let mut paths: Vec<&String> = left_items.keys().chain(right_items.keys()).collect();
    paths.sort();
    paths.dedup();
    let mut entries = Vec::new();
    for path in paths {
        let entry = match (left_items.get(path), right_items.get(path)) {
            (Some(l), Some(r)) if l.is_dir && r.is_dir => FolderEntry {
                path: path.clone(),
                status: "same",
                is_dir: true,
                left_size: None,
                right_size: None,
            },
            (Some(l), Some(r)) if !l.is_dir && !r.is_dir => FolderEntry {
                path: path.clone(),
                status: if same_content(&l.full, &r.full)? {
                    "same"
                } else {
                    "changed"
                },
                is_dir: false,
                left_size: Some(l.size),
                right_size: Some(r.size),
            },
            // 片方はフォルダ、片方はファイル
            (Some(l), Some(r)) => FolderEntry {
                path: path.clone(),
                status: "changed",
                is_dir: l.is_dir && r.is_dir,
                left_size: (!l.is_dir).then_some(l.size),
                right_size: (!r.is_dir).then_some(r.size),
            },
            (Some(l), None) => FolderEntry {
                path: path.clone(),
                status: "onlyLeft",
                is_dir: l.is_dir,
                left_size: (!l.is_dir).then_some(l.size),
                right_size: None,
            },
            (None, Some(r)) => FolderEntry {
                path: path.clone(),
                status: "onlyRight",
                is_dir: r.is_dir,
                left_size: None,
                right_size: (!r.is_dir).then_some(r.size),
            },
            (None, None) => continue,
        };
        entries.push(entry);
    }
    // 片方にだけあるフォルダの中身は、フォルダの行だけにする（同じことを何行も並べないため）
    let only: Vec<String> = entries
        .iter()
        .filter(|entry| entry.is_dir && entry.status.starts_with("only"))
        .map(|entry| format!("{}/", entry.path))
        .collect();
    entries.retain(|entry| !only.iter().any(|dir| entry.path.starts_with(dir.as_str())));
    Ok(FolderCompare { entries, truncated })
}

struct Item {
    full: PathBuf,
    is_dir: bool,
    size: u64,
}

fn walk(root: &Path, truncated: &mut bool) -> io::Result<BTreeMap<String, Item>> {
    let mut items = BTreeMap::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        for entry in fs::read_dir(&dir)? {
            let entry = entry?;
            if items.len() >= MAX_ENTRIES {
                *truncated = true;
                return Ok(items);
            }
            let full = entry.path();
            // シンボリックリンクはたどらない（フォルダの外を読まないため）
            let meta = fs::symlink_metadata(&full)?;
            if meta.file_type().is_symlink() {
                continue;
            }
            let Some(relative) = crate::common::fs_util::relative_slash_path(root, &full) else {
                continue;
            };
            if meta.is_dir() {
                stack.push(full.clone());
            }
            items.insert(
                relative,
                Item {
                    full,
                    is_dir: meta.is_dir(),
                    size: meta.len(),
                },
            );
        }
    }
    Ok(items)
}

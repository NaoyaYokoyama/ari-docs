// 表計算（Excel など）を比べる。シートごとに行をそろえ、変わったセルと数式の違いを返す（FN0304-BR07）
use calamine::{Reader, open_workbook_auto};
use serde::Serialize;
use std::path::Path;

use super::diff::{Op, diff};

// 表の大きさの上限（画面に出せる量に抑える）。超えた分は出さず truncated にする
const MAX_ROWS: usize = 3000;
const MAX_COLUMNS: usize = 100;
const MAX_CELL_CHARS: usize = 200;

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SheetCompare {
    pub name: String,
    // same（同じ）/ changed（違う）/ onlyLeft・onlyRight（片方にだけあるシート）
    pub status: &'static str,
    // 一番多い列の数（画面の列の見出し A, B, … に使う）
    pub columns: usize,
    pub rows: Vec<RowCompare>,
    // 上限を超えて、出していない行・列がある
    pub truncated: bool,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RowCompare {
    // same / changed（同じ行で値が違う）/ removed（左にだけある）/ added（右にだけある）
    pub kind: &'static str,
    // 1 から数えた行番号（無い側は null）
    pub left_row: Option<usize>,
    pub right_row: Option<usize>,
    pub left: Option<Vec<String>>,
    pub right: Option<Vec<String>>,
    // 値の違う列（0 から）。changed のときだけ
    pub changed: Vec<usize>,
    // 数式の違うセル（FN0304-BR07。値が同じでも数式が変わっていれば changed にする）
    pub formulas: Vec<FormulaChange>,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FormulaChange {
    // 0 から数えた列
    pub column: usize,
    // 先頭に = を付けた数式（数式でないセルは空）
    pub left: String,
    pub right: String,
}

type Grid = Vec<Vec<String>>;

// 1 つのシートの値と数式（数式は値と同じ行・列の位置。数式の無いセルは空）
struct SheetData {
    values: Grid,
    formulas: Grid,
    truncated: bool,
}

// ブックのシートを名前で組にして比べる。並びは左のシートの順、右にだけあるものは後ろ
pub(super) fn compare_workbooks(left: &Path, right: &Path) -> Result<Vec<SheetCompare>, String> {
    let left = read_workbook(left)?;
    let right = read_workbook(right)?;
    let mut sheets = Vec::new();
    for (name, left_sheet) in &left {
        match right.iter().find(|(other, _)| other == name) {
            Some((_, right_sheet)) => {
                let mut rows = compare_rows(&left_sheet.values, &right_sheet.values);
                compare_formulas(&mut rows, &left_sheet.formulas, &right_sheet.formulas);
                let same = rows.iter().all(|row| row.kind == "same");
                sheets.push(sheet(
                    name,
                    if same { "same" } else { "changed" },
                    rows,
                    left_sheet.truncated || right_sheet.truncated,
                ));
            }
            None => sheets.push(sheet(
                name,
                "onlyLeft",
                one_side(&left_sheet.values, true),
                left_sheet.truncated,
            )),
        }
    }
    for (name, right_sheet) in &right {
        if !left.iter().any(|(other, _)| other == name) {
            sheets.push(sheet(
                name,
                "onlyRight",
                one_side(&right_sheet.values, false),
                right_sheet.truncated,
            ));
        }
    }
    Ok(sheets)
}

fn sheet(name: &str, status: &'static str, rows: Vec<RowCompare>, truncated: bool) -> SheetCompare {
    let columns = rows
        .iter()
        .flat_map(|row| [row.left.as_ref(), row.right.as_ref()])
        .flatten()
        .map(Vec::len)
        .max()
        .unwrap_or(0);
    SheetCompare {
        name: name.to_string(),
        status,
        columns,
        rows,
        truncated,
    }
}

// シートの名前と、セルの文字・数式（行の後ろの空のセルは除く）。上限を超えたら切って truncated
fn read_workbook(path: &Path) -> Result<Vec<(String, SheetData)>, String> {
    let mut workbook =
        open_workbook_auto(path).map_err(|e| format!("{} を読めません: {e}", file_name(path)))?;
    let mut sheets = Vec::new();
    for name in workbook.sheet_names() {
        let (values, truncated) = match workbook.worksheet_range(&name) {
            Ok(range) => to_grid(&range, |cell| cell.to_string()),
            Err(_) => (Vec::new(), false),
        };
        // 数式を読めない形式・シートは、値だけで比べる
        let formulas = match workbook.worksheet_formula(&name) {
            Ok(range) => {
                to_grid(&range, |formula: &String| {
                    if formula.is_empty() || formula.starts_with('=') {
                        formula.clone()
                    } else {
                        format!("={formula}")
                    }
                })
                .0
            }
            Err(_) => Vec::new(),
        };
        sheets.push((
            name,
            SheetData {
                values,
                formulas,
                truncated,
            },
        ));
    }
    Ok(sheets)
}

// 表の始まりが A1 でないとき（上・左が空）も、行番号・列をシートのとおりにする。上限を超えたら切って true
fn to_grid<T>(range: &calamine::Range<T>, text: impl Fn(&T) -> String) -> (Grid, bool)
where
    T: calamine::CellType,
{
    let (top, left) = range
        .start()
        .map(|(row, col)| (row as usize, col as usize))
        .unwrap_or((0, 0));
    let mut truncated = false;
    let mut grid: Grid = vec![Vec::new(); top.min(MAX_ROWS)];
    for row in range.rows() {
        if grid.len() >= MAX_ROWS {
            truncated = true;
            break;
        }
        let mut cells: Vec<String> = vec![String::new(); left.min(MAX_COLUMNS)];
        for cell in row {
            if cells.len() >= MAX_COLUMNS {
                truncated = true;
                break;
            }
            let mut value = text(cell);
            if let Some((index, _)) = value.char_indices().nth(MAX_CELL_CHARS) {
                value.truncate(index);
                value.push('…');
            }
            cells.push(value);
        }
        while cells.last().is_some_and(String::is_empty) {
            cells.pop();
        }
        grid.push(cells);
    }
    while grid.last().is_some_and(Vec::is_empty) {
        grid.pop();
    }
    (grid, truncated)
}

// そろえた行の組（same・changed）で、数式の違うセルを足す。値が同じでも数式が違えば changed にする（FN0304-BR07）
fn compare_formulas(rows: &mut [RowCompare], left: &Grid, right: &Grid) {
    let empty: Vec<String> = Vec::new();
    let blank = String::new();
    for row in rows.iter_mut() {
        let (Some(l), Some(r)) = (row.left_row, row.right_row) else {
            continue;
        };
        let left_row = left.get(l - 1).unwrap_or(&empty);
        let right_row = right.get(r - 1).unwrap_or(&empty);
        for column in 0..left_row.len().max(right_row.len()) {
            let before = left_row.get(column).unwrap_or(&blank);
            let after = right_row.get(column).unwrap_or(&blank);
            if before != after {
                row.formulas.push(FormulaChange {
                    column,
                    left: before.clone(),
                    right: after.clone(),
                });
            }
        }
        if !row.formulas.is_empty() {
            row.kind = "changed";
        }
    }
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_default()
}

fn one_side(grid: &Grid, left: bool) -> Vec<RowCompare> {
    grid.iter()
        .enumerate()
        .map(|(index, cells)| RowCompare {
            kind: if left { "removed" } else { "added" },
            left_row: left.then_some(index + 1),
            right_row: (!left).then_some(index + 1),
            left: left.then(|| cells.clone()),
            right: (!left).then(|| cells.clone()),
            changed: Vec::new(),
            formulas: Vec::new(),
        })
        .collect()
}

// 行をそろえて比べる。同じ行は same、消えた行・足した行が続くところは、同じ数だけ組にして changed（セルの違い）にする
// （1 行のどこかを書き換えたときに「消して足した」ではなく「この行のこのセルが変わった」と見せるため）
fn compare_rows(left: &Grid, right: &Grid) -> Vec<RowCompare> {
    let ops = diff(left, right);
    let mut rows = Vec::new();
    let mut index = 0;
    while index < ops.len() {
        match ops[index] {
            Op::Same(l, r) => {
                rows.push(RowCompare {
                    kind: "same",
                    left_row: Some(l + 1),
                    right_row: Some(r + 1),
                    left: Some(left[l].clone()),
                    right: Some(right[r].clone()),
                    changed: Vec::new(),
                    formulas: Vec::new(),
                });
                index += 1;
            }
            _ => {
                let mut removed = Vec::new();
                let mut added = Vec::new();
                while index < ops.len() {
                    match ops[index] {
                        Op::Remove(l) => removed.push(l),
                        Op::Add(r) => added.push(r),
                        Op::Same(..) => break,
                    }
                    index += 1;
                }
                for pair in 0..removed.len().max(added.len()) {
                    rows.push(match (removed.get(pair), added.get(pair)) {
                        (Some(&l), Some(&r)) => RowCompare {
                            kind: "changed",
                            left_row: Some(l + 1),
                            right_row: Some(r + 1),
                            changed: changed_cells(&left[l], &right[r]),
                            left: Some(left[l].clone()),
                            right: Some(right[r].clone()),
                            formulas: Vec::new(),
                        },
                        (Some(&l), None) => RowCompare {
                            kind: "removed",
                            left_row: Some(l + 1),
                            right_row: None,
                            left: Some(left[l].clone()),
                            right: None,
                            changed: Vec::new(),
                            formulas: Vec::new(),
                        },
                        (None, Some(&r)) => RowCompare {
                            kind: "added",
                            left_row: None,
                            right_row: Some(r + 1),
                            left: None,
                            right: Some(right[r].clone()),
                            changed: Vec::new(),
                            formulas: Vec::new(),
                        },
                        (None, None) => unreachable!(),
                    });
                }
            }
        }
    }
    rows
}

fn changed_cells(left: &[String], right: &[String]) -> Vec<usize> {
    let empty = String::new();
    (0..left.len().max(right.len()))
        .filter(|&index| left.get(index).unwrap_or(&empty) != right.get(index).unwrap_or(&empty))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn grid(rows: &[&[&str]]) -> Grid {
        rows.iter()
            .map(|row| row.iter().map(|cell| cell.to_string()).collect())
            .collect()
    }

    // 1 行のセルを書き換え、1 行足したとき: 書き換えた行は changed（そのセルだけ）、足した行は added
    #[test]
    fn rows_are_aligned_and_changed_cells_found() {
        let left = grid(&[&["品名", "数"], &["りんご", "3"], &["みかん", "5"]]);
        let right = grid(&[
            &["品名", "数"],
            &["りんご", "4"],
            &["みかん", "5"],
            &["ぶどう", "1"],
        ]);
        let rows = compare_rows(&left, &right);
        let kinds: Vec<&str> = rows.iter().map(|row| row.kind).collect();
        assert_eq!(kinds, ["same", "changed", "same", "added"]);
        assert_eq!(rows[1].changed, [1]);
        assert_eq!(rows[3].right_row, Some(4));
        // 行を 1 つ消すと、あとの行はずれずに same のまま
        let removed = grid(&[&["品名", "数"], &["みかん", "5"]]);
        let kinds: Vec<&str> = compare_rows(&left, &removed)
            .iter()
            .map(|row| row.kind)
            .collect();
        assert_eq!(kinds, ["same", "removed", "same"]);
    }

    // 値が同じでも数式が違うセルは、数式の違いとして出し、行を changed にする
    #[test]
    fn formula_changes_are_found_even_when_values_are_same() {
        let values = grid(&[&["品名", "合計"], &["りんご", "10"]]);
        let mut rows = compare_rows(&values, &values);
        let left = grid(&[&[], &["", "=B2*2"]]);
        let right = grid(&[&[], &["", "=5+5"]]);
        compare_formulas(&mut rows, &left, &right);
        assert_eq!(rows[0].kind, "same");
        assert_eq!(rows[1].kind, "changed");
        assert!(rows[1].changed.is_empty());
        assert_eq!(
            rows[1].formulas,
            [FormulaChange {
                column: 1,
                left: "=B2*2".to_string(),
                right: "=5+5".to_string()
            }]
        );
    }
}

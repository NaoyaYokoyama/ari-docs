// 2 つの並びの違いの少ないそろえ方（Myers の方法）。表の行をそろえるのに使う

// これより違いが多い表は、細かく行をそろえない（計算を抑えるため）
const MAX_EDITS: usize = 2000;

#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) enum Op {
    Same(usize, usize),
    Remove(usize),
    Add(usize),
}

// 違いの少ない並び（Myers の方法）。違いが MAX_EDITS を超えたら、そろえずに左を全部消して右を全部足す
pub(super) fn diff<T: PartialEq>(a: &[T], b: &[T]) -> Vec<Op> {
    // 先頭と末尾の同じものは先に除く
    let mut start = 0;
    while start < a.len() && start < b.len() && a[start] == b[start] {
        start += 1;
    }
    let (mut end_a, mut end_b) = (a.len(), b.len());
    while end_a > start && end_b > start && a[end_a - 1] == b[end_b - 1] {
        end_a -= 1;
        end_b -= 1;
    }
    let mut ops: Vec<Op> = (0..start).map(|i| Op::Same(i, i)).collect();
    ops.extend(
        middle(&a[start..end_a], &b[start..end_b])
            .into_iter()
            .map(|op| match op {
                Op::Same(x, y) => Op::Same(x + start, y + start),
                Op::Remove(x) => Op::Remove(x + start),
                Op::Add(y) => Op::Add(y + start),
            }),
    );
    ops.extend((0..a.len() - end_a).map(|i| Op::Same(end_a + i, end_b + i)));
    ops
}

fn middle<T: PartialEq>(a: &[T], b: &[T]) -> Vec<Op> {
    let (n, m) = (a.len() as isize, b.len() as isize);
    let all = || {
        (0..a.len())
            .map(Op::Remove)
            .chain((0..b.len()).map(Op::Add))
            .collect::<Vec<_>>()
    };
    if n == 0 || m == 0 {
        return all();
    }
    let limit = ((n + m) as usize).min(MAX_EDITS) as isize;
    let offset = limit + 1;
    let mut v = vec![0isize; (2 * limit + 3) as usize];
    let mut trace: Vec<Vec<isize>> = Vec::new();
    for d in 0..=limit {
        trace.push(v.clone());
        let mut k = -d;
        while k <= d {
            let down =
                k == -d || (k != d && v[(k - 1 + offset) as usize] < v[(k + 1 + offset) as usize]);
            let mut x = if down {
                v[(k + 1 + offset) as usize]
            } else {
                v[(k - 1 + offset) as usize] + 1
            };
            let mut y = x - k;
            while x < n && y < m && a[x as usize] == b[y as usize] {
                x += 1;
                y += 1;
            }
            v[(k + offset) as usize] = x;
            if x >= n && y >= m {
                return backtrack(&trace, n, m, offset);
            }
            k += 2;
        }
    }
    all()
}

fn backtrack(trace: &[Vec<isize>], n: isize, m: isize, offset: isize) -> Vec<Op> {
    let mut ops = Vec::new();
    let (mut x, mut y) = (n, m);
    for d in (0..trace.len()).rev() {
        let v = &trace[d];
        let d = d as isize;
        let k = x - y;
        let down =
            k == -d || (k != d && v[(k - 1 + offset) as usize] < v[(k + 1 + offset) as usize]);
        let prev_k = if down { k + 1 } else { k - 1 };
        let prev_x = v[(prev_k + offset) as usize];
        let prev_y = prev_x - prev_k;
        while x > prev_x && y > prev_y {
            ops.push(Op::Same((x - 1) as usize, (y - 1) as usize));
            x -= 1;
            y -= 1;
        }
        if d > 0 {
            if x == prev_x {
                ops.push(Op::Add(prev_y as usize));
            } else {
                ops.push(Op::Remove(prev_x as usize));
            }
        }
        x = prev_x;
        y = prev_y;
    }
    ops.reverse();
    ops
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn diff_matches_simple_cases() {
        assert_eq!(diff::<u8>(&[], &[]), []);
        assert_eq!(
            diff(&[1, 2, 3], &[1, 3]),
            [Op::Same(0, 0), Op::Remove(1), Op::Same(2, 1)]
        );
        assert_eq!(diff(&[1], &[2]), [Op::Remove(0), Op::Add(0)]);
    }
}

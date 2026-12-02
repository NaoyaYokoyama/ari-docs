// PDF をまとめる（FN1005）のページの指定。「1-3,5,8-」のような書き方を、0 から数えたページの番号にする

// 空ならすべてのページ。読めなければ例外（画面に出す文言）
export function parsePageRange(text: string, pageCount: number): number[] {
  const value = text.replace(/\s/g, "").replace(/[，、]/g, ",").replace(/[－ー〜~]/g, "-");
  if (!value) {
    return Array.from({ length: pageCount }, (_, index) => index);
  }
  const pages: number[] = [];
  for (const part of value.split(",").filter(Boolean)) {
    const match = /^(\d*)(-?)(\d*)$/.exec(part);
    if (!match || (!match[1] && !match[3])) {
      throw new Error(`ページの指定が読めません:「${part}」（例: 1-3,5,8-）`);
    }
    const from = match[1] ? Number(match[1]) : 1;
    const to = match[2] ? (match[3] ? Number(match[3]) : pageCount) : from;
    if (from < 1 || to > pageCount || from > to) {
      throw new Error(`ページ「${part}」はありません（1〜${pageCount} ページ）`);
    }
    for (let page = from; page <= to; page += 1) {
      pages.push(page - 1);
    }
  }
  return pages;
}

// 今日の Note に書き足す 1 件のメモ（FN1201-BR07）。「- 時:分 本文」の箇条書きにし、2 行目からは字下げして同じ項目に入れる
export function appendMemo(content: string, text: string, now = new Date()) {
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const lines = text.trim().replace(/\r\n?/g, "\n").split("\n");
  const item = [`- ${time} ${lines[0]}`, ...lines.slice(1).map((line) => (line ? `  ${line}` : ""))].join("\n");
  if (!content.trim()) {
    return `${item}\n`;
  }
  return `${content.replace(/\n*$/, "\n")}${item}\n`;
}

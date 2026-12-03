// この PC の日付を YYYY-MM-DD の文字にする（タスクの期限・テンプレートの {{日付}}・時報など、日付だけを扱う所で使う）
export function dateText(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// 今日（この PC の日付。YYYY-MM-DD）
export function today() {
  return dateText(new Date());
}

// 今日から days 日後（YYYY-MM-DD）
export function dateAfter(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return dateText(date);
}

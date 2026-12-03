import { CalendarDays, Link2, Repeat } from "lucide-react";
import { twMerge } from "tailwind-merge";

import { ariLinkLabel } from "@/lib/ariLink";
import { DUE_CLASS, dueInfo, findAriLinks, priorityOf, repeatLabel } from "@/pages/task/taskView";
import type { Task as TaskItem, TaskPriority } from "@/types/task";

// ボード・一覧のカードと行に出す小さい部品（優先度・期限・メモの 1 行目）

export function PriorityBadge({ value }: { value: TaskPriority }) {
  const item = priorityOf(value);
  return (
    <span className={twMerge("shrink-0 rounded px-1.5 py-0.5 text-[0.6875rem] font-medium", item.className)} title={`優先度: ${item.label}`}>
      {item.label}
    </span>
  );
}

export function DueLabel({ task }: { task: TaskItem }) {
  const due = dueInfo(task);
  const repeat = task.repeat ? (
    <span className="flex shrink-0 items-center text-muted-foreground" title={`繰り返し: ${repeatLabel(task.repeat)}`}>
      <Repeat size={12} />
    </span>
  ) : null;
  if (!due) {
    return repeat;
  }
  return (
    <span className={twMerge("flex shrink-0 items-center gap-1 text-xs tabular-nums", DUE_CLASS[due.state])} title="期限">
      <CalendarDays size={12} />
      {due.label}
      {due.note && <span className="font-medium">{due.note}</span>}
      {repeat}
    </span>
  );
}

// カードのメモの 1 行目。ari:// のリンクは名前と印にする（FN0602-BR12）
export function MemoSummary({ text }: { text: string }) {
  if (!text) {
    return null;
  }
  const links = findAriLinks(text);
  let rest = text;
  for (const { text: raw } of links) {
    rest = rest.split(raw).join(" ");
  }
  rest = rest.replace(/\s+/g, " ").trim();
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-muted-foreground">
      {links.length > 0 && (
        <span className="flex shrink-0 items-center gap-0.5 text-brand" title={links.map((item) => item.text).join("\n")}>
          <Link2 size={12} />
          {!rest && <span className="truncate">{ariLinkLabel(links[0].link)}</span>}
        </span>
      )}
      {rest && <span className="truncate">{rest}</span>}
    </span>
  );
}

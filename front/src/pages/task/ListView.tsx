import { ArrowDown, ArrowUp, Link2, ListTodo, Trash2 } from "lucide-react";
import { twMerge } from "tailwind-merge";

import EmptyState from "@/components/common/EmptyState";
import { DueLabel, PriorityBadge } from "@/pages/task/TaskLabels";
import { compareForList, findAriLinks, LIST_SORTS, type ListSort, STATUSES } from "@/pages/task/taskView";
import type { Task as TaskItem, TaskStatus } from "@/types/task";

// 一覧。期限・優先度・状態・追加で並べ替える（同じものをもう一度押すと逆順）。チェックで完了・未着手を切り替える
export default function ListView({
  tasks,
  hideDone,
  onHideDoneChange,
  sort,
  onSortChange,
  onOpen,
  onStatus,
  onRemoveDone,
}: {
  tasks: TaskItem[];
  hideDone: boolean;
  onHideDoneChange: (value: boolean) => void;
  sort: ListSort;
  onSortChange: (sort: ListSort) => void;
  onOpen: (task: TaskItem) => void;
  onStatus: (task: TaskItem, status: TaskStatus) => void;
  onRemoveDone: () => void;
}) {
  const shown = tasks.filter((task) => !hideDone || task.status !== "done").sort(compareForList(sort));
  const current = LIST_SORTS.find((item) => item.value === sort.key) ?? LIST_SORTS[0];
  const SortArrow = sort.desc ? ArrowUp : ArrowDown;
  return (
    <div className="mx-auto max-w-4xl p-4">
      <div className="mb-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <div role="radiogroup" aria-label="並べ方" className="flex items-center gap-1">
          <span>並び</span>
          {LIST_SORTS.map((item) => {
            const active = item.value === sort.key;
            const label = active ? (sort.desc ? item.desc : item.asc) : item.asc;
            return (
              <button
                key={item.value}
                type="button"
                role="radio"
                aria-checked={active}
                title={active ? `${label}（押すと逆順）` : label}
                onClick={() => onSortChange(active ? { key: item.value, desc: !sort.desc } : { key: item.value, desc: false })}
                className={twMerge(
                  "flex items-center gap-0.5 rounded-md border px-2 py-1",
                  active ? "border-border bg-accent font-medium text-foreground" : "border-transparent hover:text-foreground",
                )}
              >
                {item.label}
                {active && <SortArrow size={12} />}
              </button>
            );
          })}
          <span className="ml-1 mr-3">{sort.desc ? current.desc : current.asc}</span>
        </div>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={hideDone} onChange={(e) => onHideDoneChange(e.target.checked)} className="accent-brand" />
          完了を隠す
        </label>
        <span className="flex-1" />
        <button type="button" onClick={onRemoveDone} className="flex items-center gap-1 hover:text-foreground">
          <Trash2 size={12} />
          完了をまとめて削除
        </button>
      </div>
      {shown.length === 0 ? (
        <EmptyState icon={ListTodo} title="タスクはありません" description="上の欄に入力して Enter で追加できます" />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {shown.map((task) => {
            const status = STATUSES.find((item) => item.value === task.status);
            return (
              <li key={task.taskId} className="flex items-center gap-3 px-3 py-2 hover:bg-accent/50">
                <input
                  type="checkbox"
                  aria-label={task.status === "done" ? "未着手に戻す" : "完了にする"}
                  title={task.status === "done" ? "未着手に戻す" : "完了にする"}
                  checked={task.status === "done"}
                  onChange={() => onStatus(task, task.status === "done" ? "todo" : "done")}
                  className="size-4 shrink-0 cursor-pointer accent-brand"
                />
                <button type="button" onClick={() => onOpen(task)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  <PriorityBadge value={task.priority} />
                  <span className={twMerge("min-w-0 flex-1 truncate text-sm", task.status === "done" && "text-muted-foreground line-through")}>
                    {task.title}
                  </span>
                  {findAriLinks(task.description).length > 0 && (
                    <Link2 size={13} className="shrink-0 text-brand" aria-label="リンクあり" />
                  )}
                  <DueLabel task={task} />
                  <span className="w-14 shrink-0 text-right text-xs text-muted-foreground">{status?.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

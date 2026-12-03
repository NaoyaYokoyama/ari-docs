import { Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { twMerge } from "tailwind-merge";

import { DueLabel, MemoSummary, PriorityBadge } from "@/pages/task/TaskLabels";
import { STATUSES } from "@/pages/task/taskView";
import type { Task as TaskItem, TaskStatus } from "@/types/task";

const DRAG_TYPE = "application/x-ari-task";

// カンバン。カードをドラッグして列（状態）と並びを変える。押すと詳細
export default function BoardView({
  tasks,
  onOpen,
  onMove,
  onRemoveDone,
}: {
  tasks: TaskItem[];
  onOpen: (task: TaskItem) => void;
  onMove: (taskId: string, status: TaskStatus, index: number) => void;
  onRemoveDone: () => void;
}) {
  // ドロップする場所（列と、その列の何番目に入れるか）
  const [target, setTarget] = useState<{ status: TaskStatus; index: number } | null>(null);
  const dragging = useRef<string | null>(null);

  return (
    <div className="grid h-full min-w-[720px] grid-cols-3 gap-4 p-4">
      {STATUSES.map((column) => {
        const items = tasks.filter((task) => task.status === column.value).sort((a, b) => a.sortOrder - b.sortOrder);
        const over = target?.status === column.value;
        return (
          <section
            key={column.value}
            aria-label={column.label}
            className={twMerge(
              "flex min-h-0 flex-col rounded-xl border border-border bg-muted/40",
              over && "border-brand bg-brand/5",
            )}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes(DRAG_TYPE)) {
                return;
              }
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              // カードの上でなければ列の最後
              if (!(e.target as HTMLElement).closest("[data-task]")) {
                setTarget({ status: column.value, index: items.length });
              }
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setTarget(null);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              const id = dragging.current;
              if (id && target) {
                onMove(id, target.status, target.index);
              }
              setTarget(null);
              dragging.current = null;
            }}
          >
            <header className="flex items-center gap-2 px-3 pt-3 pb-2 text-sm font-medium">
              {column.label}
              <span className="rounded-full bg-background px-2 text-xs font-normal text-muted-foreground">{items.length}</span>
              <span className="flex-1" />
              {column.value === "done" && items.length > 0 && (
                <button
                  type="button"
                  onClick={onRemoveDone}
                  title="完了したタスクをまとめて削除"
                  className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-normal text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <Trash2 size={12} />
                  まとめて削除
                </button>
              )}
            </header>
            <ul className="min-h-16 flex-1 space-y-2 overflow-y-auto px-3 pb-3">
              {items.map((task, index) => (
                <li key={task.taskId} data-task={task.taskId}>
                  {over && target?.index === index && <div className="mb-2 h-0.5 rounded bg-brand" />}
                  <button
                    type="button"
                    draggable
                    onDragStart={(e) => {
                      dragging.current = task.taskId;
                      e.dataTransfer.setData(DRAG_TYPE, task.taskId);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragEnd={() => {
                      dragging.current = null;
                      setTarget(null);
                    }}
                    onDragOver={(e) => {
                      if (!e.dataTransfer.types.includes(DRAG_TYPE)) {
                        return;
                      }
                      e.preventDefault();
                      const rect = e.currentTarget.getBoundingClientRect();
                      const after = e.clientY > rect.top + rect.height / 2;
                      setTarget({ status: column.value, index: index + (after ? 1 : 0) });
                    }}
                    onClick={() => onOpen(task)}
                    onKeyDown={(e) => {
                      // キーで動かす（FN0602-BR04）。Alt+←→ で隣の列の一番上へ、Alt+↑↓ で列の中の並び
                      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
                        return;
                      }
                      const columnIndex = STATUSES.findIndex((item) => item.value === column.value);
                      let next: { status: TaskStatus; index: number } | null = null;
                      if (e.key === "ArrowLeft" && columnIndex > 0) {
                        next = { status: STATUSES[columnIndex - 1].value, index: 0 };
                      } else if (e.key === "ArrowRight" && columnIndex < STATUSES.length - 1) {
                        next = { status: STATUSES[columnIndex + 1].value, index: 0 };
                      } else if (e.key === "ArrowUp" && index > 0) {
                        next = { status: column.value, index: index - 1 };
                      } else if (e.key === "ArrowDown" && index < items.length - 1) {
                        next = { status: column.value, index: index + 1 };
                      }
                      if (!next) {
                        return;
                      }
                      e.preventDefault();
                      e.stopPropagation();
                      onMove(task.taskId, next.status, next.index);
                      // 動かした先のカードにフォーカスを残す
                      requestAnimationFrame(() =>
                        document.querySelector<HTMLElement>(`[data-task="${task.taskId}"] button`)?.focus(),
                      );
                    }}
                    title="押すと詳細。ドラッグか Alt+矢印で動かせます"
                    className={twMerge(
                      "block w-full cursor-grab rounded-lg border border-border bg-background p-3 text-left shadow-sm transition hover:border-brand/60 active:cursor-grabbing",
                      task.status === "done" && "opacity-70",
                    )}
                  >
                    <span className="flex items-start gap-2">
                      <PriorityBadge value={task.priority} />
                      <span className={twMerge("min-w-0 flex-1 text-sm break-words", task.status === "done" && "line-through")}>
                        {task.title}
                      </span>
                    </span>
                    {(task.dueDate || task.description || task.repeat) && (
                      <span className="mt-2 flex items-center gap-2">
                        <DueLabel task={task} />
                        <MemoSummary text={task.description} />
                      </span>
                    )}
                  </button>
                </li>
              ))}
              {over && target?.index === items.length && <li className="h-0.5 rounded bg-brand" />}
              {items.length === 0 && !over && (
                <li className="py-6 text-center text-xs text-muted-foreground">
                  {tasks.length === 0 && column.value === "todo" ? "上の欄に入力して Enter で追加できます" : "ここへドラッグ"}
                </li>
              )}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

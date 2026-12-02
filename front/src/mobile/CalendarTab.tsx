import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { twMerge } from "tailwind-merge";

import { getTasks } from "@/api/task";
import Spinner from "@/components/common/Spinner";
import { errorMessage } from "@/lib/format";
import { useMobileToast } from "@/mobile/mobileToast";
import { today } from "@/pages/task/taskView";
import type { Task } from "@/types/task";

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

function ymd(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

// 月の表に出す日（日曜から 6 週）
function monthDays(year: number, month: number) {
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - first.getDay());
  return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}

// スマホ用の画面の予定（FN1201-BR05）。自分のタスクを期限の日に並べる。日を押すと、その日のタスクを下に出す
export default function CalendarTab() {
  const showMessage = useMobileToast();
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const now = new Date();
  const [month, setMonth] = useState({ year: now.getFullYear(), month: now.getMonth() });
  const [selected, setSelected] = useState(today());

  useEffect(() => {
    getTasks()
      .then(setTasks)
      .catch((e) => showMessage("error", errorMessage(e, "タスクを読めませんでした")));
  }, []);

  if (!tasks) {
    return <Spinner />;
  }
  const byDay = new Map<string, Task[]>();
  for (const task of tasks) {
    if (task.dueDate) {
      byDay.set(task.dueDate, [...(byDay.get(task.dueDate) ?? []), task]);
    }
  }
  const move = (step: number) =>
    setMonth(({ year, month: m }) => {
      const date = new Date(year, m + step, 1);
      return { year: date.getFullYear(), month: date.getMonth() };
    });
  const todayText = today();
  const dayTasks = byDay.get(selected) ?? [];

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between px-2 py-2">
        <button type="button" onClick={() => move(-1)} aria-label="前の月" className="flex size-10 items-center justify-center rounded-md active:bg-accent">
          <ChevronLeft size={20} />
        </button>
        <span className="font-semibold">
          {month.year} 年 {month.month + 1} 月
        </span>
        <button type="button" onClick={() => move(1)} aria-label="次の月" className="flex size-10 items-center justify-center rounded-md active:bg-accent">
          <ChevronRight size={20} />
        </button>
      </div>
      <div className="grid grid-cols-7 px-1 text-center text-[11px] text-muted-foreground">
        {WEEKDAYS.map((day) => (
          <span key={day} className="py-1">
            {day}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-px px-1" role="grid" aria-label="月の予定">
        {monthDays(month.year, month.month).map((date) => {
          const key = ymd(date);
          const items = byDay.get(key) ?? [];
          const open = items.filter((task) => task.status !== "done").length;
          const outside = date.getMonth() !== month.month;
          return (
            <button
              key={key}
              type="button"
              role="gridcell"
              aria-selected={key === selected}
              aria-label={`${date.getMonth() + 1}月${date.getDate()}日 ${items.length} 件`}
              onClick={() => setSelected(key)}
              className={twMerge(
                "flex h-12 flex-col items-center justify-start rounded-md pt-1 text-sm",
                outside && "text-muted-foreground/50",
                key === selected && "bg-brand/15",
              )}
            >
              <span className={twMerge("flex size-6 items-center justify-center rounded-full", key === todayText && "bg-brand font-semibold text-brand-foreground")}>
                {date.getDate()}
              </span>
              {items.length > 0 && (
                <span className={twMerge("mt-0.5 size-1.5 rounded-full", open > 0 ? "bg-brand" : "bg-muted-foreground/40")} />
              )}
            </button>
          );
        })}
      </div>
      <h2 className="mt-3 border-t border-border px-4 pt-3 text-sm font-semibold">
        {Number(selected.slice(5, 7))}月{Number(selected.slice(8))}日 が期限のタスク
      </h2>
      {dayTasks.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">ありません</p>
      ) : (
        <ul className="px-4 py-2" aria-label="その日のタスク">
          {dayTasks.map((task) => (
            <li key={task.taskId} className={twMerge("py-2 text-[15px]", task.status === "done" && "text-muted-foreground line-through")}>
              {task.title}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

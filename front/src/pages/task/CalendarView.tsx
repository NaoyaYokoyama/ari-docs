import { ChevronLeft, ChevronRight, Repeat } from "lucide-react";
import { useMemo, useState } from "react";
import { twMerge } from "tailwind-merge";

import Button from "@/components/common/Button";
import Dialog from "@/components/common/Dialog";
import { isHoliday } from "@/lib/holiday";
import { priorityOf, STATUSES, today } from "@/pages/task/taskView";
import type { Task } from "@/types/task";

// タスクのカレンダー（FN0602-BR15）。月の表に、期限の日（開始日があれば開始日から期限までの帯）でタスクを出す。
// 帯をドラッグすると長さを保ったまま日を動かし、期限の無いタスクを日へドラッグすると期限になる。日を押すと追加の欄の期限にする

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];
// 1 つの週に出す帯の段の数。多い日は「ほか N 件」から一覧で見る
export const MAX_LANES = 3;
const DRAG_TYPE = "application/x-ari-calendar-task";
const PRIORITY_RANK = { high: 0, medium: 1, low: 2 } as const;

export function toText(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function toDate(text: string) {
  const [y, m, d] = text.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function shiftDate(text: string, days: number) {
  const date = toDate(text);
  date.setDate(date.getDate() + days);
  return toText(date);
}

export function daysBetween(from: string, to: string) {
  return Math.round((toDate(to).getTime() - toDate(from).getTime()) / 86_400_000);
}

function shortDate(text: string) {
  const date = toDate(text);
  return `${date.getMonth() + 1}/${date.getDate()}（${WEEKDAYS[date.getDay()]}）`;
}

type Span = { task: Task; start: string; end: string };

// タスクがカレンダーに占める日。開始日だけ・期限だけならその日。逆に書いてあれば入れ替える
export function spanOf(task: Task): Span | null {
  const start = task.startDate || task.dueDate;
  const end = task.dueDate || task.startDate;
  if (!start) {
    return null;
  }
  return start <= end ? { task, start, end } : { task, start: end, end: start };
}

export type Segment = {
  span: Span;
  // 週の中の列（0 = 日曜）
  from: number;
  to: number;
  lane: number;
  // 前の週・次の週へ続く
  continuesBefore: boolean;
  continuesAfter: boolean;
};

// 1 つの週の帯。長いもの・優先度の高いものから、重ならないよう上の段に詰める
export function layoutWeek(spans: Span[], weekStart: string): Segment[] {
  const weekEnd = shiftDate(weekStart, 6);
  const segments: Segment[] = spans
    .filter((span) => span.start <= weekEnd && span.end >= weekStart)
    .map((span) => ({
      span,
      from: span.start < weekStart ? 0 : daysBetween(weekStart, span.start),
      to: span.end > weekEnd ? 6 : daysBetween(weekStart, span.end),
      lane: 0,
      continuesBefore: span.start < weekStart,
      continuesAfter: span.end > weekEnd,
    }))
    .sort(
      (a, b) =>
        a.from - b.from ||
        b.to - b.from - (a.to - a.from) ||
        Number(a.span.task.status === "done") - Number(b.span.task.status === "done") ||
        PRIORITY_RANK[a.span.task.priority] - PRIORITY_RANK[b.span.task.priority] ||
        a.span.task.title.localeCompare(b.span.task.title),
    );
  // 段ごとの、最後に埋まっている列
  const lanes: number[] = [];
  for (const segment of segments) {
    let lane = lanes.findIndex((last) => last < segment.from);
    if (lane === -1) {
      lane = lanes.length;
      lanes.push(segment.to);
    } else {
      lanes[lane] = segment.to;
    }
    segment.lane = lane;
  }
  return segments;
}

// 月の表の週（日曜から）。その月の日を含む週だけ
export function monthWeeks(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(first);
  start.setDate(first.getDate() - first.getDay());
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const count = Math.ceil((first.getDay() + days) / 7);
  return Array.from({ length: count }, (_, week) => {
    const date = new Date(start);
    date.setDate(start.getDate() + week * 7);
    return toText(date);
  });
}

type Props = {
  tasks: Task[];
  hideDone: boolean;
  onHideDoneChange: (value: boolean) => void;
  onOpen: (task: Task) => void;
  // 日を動かした（ドラッグ）。変えたものだけを渡す
  onDates: (task: Task, dates: { dueDate?: string; startDate?: string }) => void;
  // 日を押した（追加の欄の期限にする）
  onPickDay: (date: string) => void;
};

export default function CalendarView({ tasks, hideDone, onHideDoneChange, onOpen, onDates, onPickDay }: Props) {
  const todayText = today();
  const [month, setMonth] = useState(() => {
    const now = toDate(todayText);
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  // 「ほか N 件」で開いている日
  const [dayList, setDayList] = useState<string | null>(null);
  // ドラッグ中のタスクと、つかんだ日（期限の無いタスクは null）
  const [drag, setDrag] = useState<{ taskId: string; from: string | null } | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const spans = useMemo(
    () =>
      tasks
        .filter((task) => !(hideDone && task.status === "done"))
        .map(spanOf)
        .filter((span): span is Span => span !== null),
    [tasks, hideDone],
  );
  const undated = tasks.filter((task) => !task.dueDate && !task.startDate && task.status !== "done");
  const weeks = monthWeeks(month);

  const moveMonth = (step: number) => setMonth((current) => new Date(current.getFullYear(), current.getMonth() + step, 1));

  // 週の中のマウスの位置の日
  const dayAt = (event: React.DragEvent<HTMLElement>, weekStart: string) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const column = Math.min(6, Math.max(0, Math.floor(((event.clientX - rect.left) / rect.width) * 7)));
    return shiftDate(weekStart, column);
  };

  const drop = (day: string) => {
    const task = drag && tasks.find((item) => item.taskId === drag.taskId);
    setDrag(null);
    setOver(null);
    if (!task) {
      return;
    }
    if (drag.from === null) {
      onDates(task, { dueDate: day });
      return;
    }
    const delta = daysBetween(drag.from, day);
    if (delta === 0) {
      return;
    }
    onDates(task, {
      ...(task.dueDate ? { dueDate: shiftDate(task.dueDate, delta) } : {}),
      ...(task.startDate ? { startDate: shiftDate(task.startDate, delta) } : {}),
    });
  };

  // 「ほか N 件」の一覧。帯と同じく、終わっていないもの・優先度の高いものから
  const listed = dayList
    ? spans
        .filter((span) => span.start <= dayList && span.end >= dayList)
        .sort(
          (a, b) =>
            Number(a.task.status === "done") - Number(b.task.status === "done") ||
            PRIORITY_RANK[a.task.priority] - PRIORITY_RANK[b.task.priority] ||
            a.task.title.localeCompare(b.task.title),
        )
    : [];

  return (
    <div
      className="flex h-full min-h-0"
      tabIndex={-1}
      onKeyDown={(event) => {
        // PageUp・PageDown で前の月・次の月
        if (event.key === "PageUp" || event.key === "PageDown") {
          event.preventDefault();
          moveMonth(event.key === "PageUp" ? -1 : 1);
        }
      }}
    >
      <div className="flex min-w-0 flex-1 flex-col px-6 py-3">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" aria-label="前の月" title="前の月（PageUp）" onClick={() => moveMonth(-1)}>
            <ChevronLeft size={15} />
          </Button>
          <h2 className="min-w-28 text-center text-base font-semibold tabular-nums" aria-live="polite">
            {month.getFullYear()}年{month.getMonth() + 1}月
          </h2>
          <Button variant="secondary" size="sm" aria-label="次の月" title="次の月（PageDown）" onClick={() => moveMonth(1)}>
            <ChevronRight size={15} />
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              const now = toDate(todayText);
              setMonth(new Date(now.getFullYear(), now.getMonth(), 1));
            }}
          >
            今日
          </Button>
          <span className="ml-2 text-xs text-muted-foreground">日を押すと、その日を期限にして上の欄から足せます。帯はドラッグで日を動かせます</span>
          <span className="flex-1" />
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={hideDone}
              onChange={(event) => onHideDoneChange(event.target.checked)}
              className="size-3.5 accent-brand"
            />
            完了を隠す
          </label>
        </div>

        <div className="grid grid-cols-7 border-b border-border text-center text-xs text-muted-foreground">
          {WEEKDAYS.map((name, index) => (
            <span
              key={name}
              className={twMerge("py-1", index === 0 && "text-destructive", index === 6 && "text-brand")}
            >
              {name}
            </span>
          ))}
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {weeks.map((weekStart) => {
            const days = Array.from({ length: 7 }, (_, index) => shiftDate(weekStart, index));
            const segments = layoutWeek(spans, weekStart);
            const hidden = days.map(
              (_, column) =>
                segments.filter((segment) => segment.lane >= MAX_LANES && segment.from <= column && segment.to >= column)
                  .length,
            );
            return (
              <div
                key={weekStart}
                data-week={weekStart}
                className="relative min-h-[7.25rem] flex-1 border-b border-border"
                onDragOver={(event) => {
                  if (!drag) {
                    return;
                  }
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  setOver(dayAt(event, weekStart));
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                    setOver(null);
                  }
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  drop(dayAt(event, weekStart));
                }}
              >
                {/* 日の枠（背景）。押すとその日を期限にして追加の欄へ */}
                <div className="absolute inset-0 grid grid-cols-7">
                  {days.map((day) => {
                    const date = toDate(day);
                    const holiday = isHoliday(date);
                    const outside = date.getMonth() !== month.getMonth();
                    const isToday = day === todayText;
                    return (
                      <div
                        key={day}
                        onClick={() => onPickDay(day)}
                        className={twMerge(
                          "cursor-pointer border-r border-border last:border-r-0 hover:bg-accent/40",
                          (date.getDay() === 0 || date.getDay() === 6 || holiday) && "bg-muted/40",
                          outside && "bg-muted/60",
                          over === day && "bg-brand/10",
                        )}
                      >
                        <button
                          type="button"
                          aria-label={`${shortDate(day)}${holiday ? "（祝日）" : ""}を期限にしてタスクを足す`}
                          title={holiday ? "祝日" : undefined}
                          onClick={(event) => {
                            event.stopPropagation();
                            onPickDay(day);
                          }}
                          className={twMerge(
                            "m-1 flex size-6 items-center justify-center rounded-full text-xs tabular-nums",
                            outside ? "text-muted-foreground/60" : "text-foreground",
                            !outside && (date.getDay() === 0 || holiday) && "text-destructive",
                            !outside && date.getDay() === 6 && !holiday && "text-brand",
                            isToday && "bg-brand font-semibold text-brand-foreground",
                          )}
                        >
                          {date.getDate()}
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* タスクの帯 */}
                <div
                  className="pointer-events-none absolute inset-0 grid grid-cols-7"
                  style={{ gridTemplateRows: `2rem repeat(${MAX_LANES}, 1.375rem) 1.25rem` }}
                >
                  {segments
                    .filter((segment) => segment.lane < MAX_LANES)
                    .map((segment) => {
                      const { task } = segment.span;
                      const done = task.status === "done";
                      const overdue = !done && segment.span.end < todayText;
                      const priority = priorityOf(task.priority);
                      const status = STATUSES.find((item) => item.value === task.status)?.label;
                      const range =
                        segment.span.start === segment.span.end
                          ? shortDate(segment.span.end)
                          : `${shortDate(segment.span.start)}〜${shortDate(segment.span.end)}`;
                      return (
                        <button
                          key={task.taskId}
                          type="button"
                          draggable
                          title={`${task.title}（${range}・優先度 ${priority.label}・${status}${overdue ? "・期限切れ" : ""}）`}
                          onClick={() => onOpen(task)}
                          onDragStart={(event) => {
                            const week = event.currentTarget.closest<HTMLElement>("[data-week]");
                            const rect = week?.getBoundingClientRect();
                            const column = rect
                              ? Math.min(6, Math.max(0, Math.floor(((event.clientX - rect.left) / rect.width) * 7)))
                              : segment.from;
                            event.dataTransfer.effectAllowed = "move";
                            event.dataTransfer.setData(DRAG_TYPE, task.taskId);
                            setDrag({ taskId: task.taskId, from: shiftDate(weekStart, column) });
                          }}
                          onDragEnd={() => {
                            setDrag(null);
                            setOver(null);
                          }}
                          style={{ gridColumn: `${segment.from + 1} / ${segment.to + 2}`, gridRow: segment.lane + 2 }}
                          className={twMerge(
                            "pointer-events-auto mx-1 my-px flex min-w-0 items-center gap-1 rounded px-1.5 text-left text-[0.6875rem] leading-none",
                            done
                              ? "bg-muted text-muted-foreground line-through"
                              : overdue
                                ? // 期限切れは塗りつぶし（優先度「高」の薄い赤と見分ける）
                                  "bg-destructive font-medium text-white"
                                : priority.className,
                            segment.continuesBefore && "ml-0 rounded-l-none",
                            segment.continuesAfter && "mr-0 rounded-r-none",
                            drag?.taskId === task.taskId && "opacity-50",
                          )}
                        >
                          {task.repeat && <Repeat size={10} className="shrink-0" aria-label="繰り返し" />}
                          <span className="truncate">{task.title}</span>
                        </button>
                      );
                    })}
                  {hidden.map((count, column) =>
                    count > 0 ? (
                      <button
                        key={days[column]}
                        type="button"
                        onClick={() => setDayList(days[column])}
                        style={{ gridColumn: column + 1, gridRow: MAX_LANES + 2 }}
                        className="pointer-events-auto mx-1 truncate rounded px-1 text-left text-[0.6875rem] text-muted-foreground hover:bg-accent hover:text-foreground"
                      >
                        ほか {count} 件
                      </button>
                    ) : null,
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 期限の無いタスク。日へドラッグすると期限になる */}
      <aside className="flex w-60 shrink-0 flex-col border-l border-border">
        <h3 className="border-b border-border px-3 py-2 text-xs font-medium text-muted-foreground">
          期限の無いタスク（{undated.length}）
        </h3>
        {undated.length === 0 ? (
          <p className="px-3 py-3 text-xs text-muted-foreground">ありません</p>
        ) : (
          <>
            <p className="px-3 pt-2 text-[0.6875rem] text-muted-foreground">日へドラッグすると、その日が期限になります</p>
            <ul className="min-h-0 flex-1 overflow-y-auto p-2">
              {undated.map((task) => (
                <li key={task.taskId}>
                  <button
                    type="button"
                    draggable
                    onClick={() => onOpen(task)}
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData(DRAG_TYPE, task.taskId);
                      setDrag({ taskId: task.taskId, from: null });
                    }}
                    onDragEnd={() => {
                      setDrag(null);
                      setOver(null);
                    }}
                    className={twMerge(
                      "flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-xs hover:bg-accent",
                      drag?.taskId === task.taskId && "opacity-50",
                    )}
                  >
                    <span className={twMerge("shrink-0 rounded px-1 text-[0.625rem]", priorityOf(task.priority).className)}>
                      {priorityOf(task.priority).label}
                    </span>
                    <span className="truncate">{task.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </aside>

      <Dialog open={dayList !== null} title={dayList ? `${shortDate(dayList)}のタスク` : ""} onClose={() => setDayList(null)}>
        <ul className="space-y-1">
          {listed.map(({ task }) => (
            <li key={task.taskId}>
              <button
                type="button"
                onClick={() => {
                  setDayList(null);
                  onOpen(task);
                }}
                className={twMerge(
                  "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent",
                  task.status === "done" && "text-muted-foreground line-through",
                )}
              >
                <span className={twMerge("shrink-0 rounded px-1.5 text-xs", priorityOf(task.priority).className)}>
                  {priorityOf(task.priority).label}
                </span>
                <span className="truncate">{task.title}</span>
              </button>
            </li>
          ))}
        </ul>
      </Dialog>
    </div>
  );
}

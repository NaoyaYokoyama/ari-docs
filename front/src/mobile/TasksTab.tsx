import { Plus } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { twMerge } from "tailwind-merge";

import { createTask, deleteTask, getTasks, updateTask } from "@/api/task";
import Button from "@/components/common/Button";
import Input from "@/components/common/Input";
import Spinner from "@/components/common/Spinner";
import { errorMessage } from "@/lib/format";
import { useMobileToast } from "@/mobile/mobileToast";
import { compareForList, DEFAULT_LIST_SORT, DUE_CLASS, dueInfo, parseTaskText, STATUSES } from "@/pages/task/taskView";
import type { Task, TaskInput } from "@/types/task";

// スマホ用の画面のタスク（FN1201-BR04）。自分のタスクを期限の近い順に出し、足す・済みにする・期限と状態を変える
export default function TasksTab() {
  const showMessage = useMobileToast();
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [text, setText] = useState("");
  const [showDone, setShowDone] = useState(false);
  const [openId, setOpenId] = useState("");

  const load = () =>
    getTasks()
      .then(setTasks)
      .catch((e) => showMessage("error", errorMessage(e, "タスクを読めませんでした")));

  useEffect(() => {
    void load();
  }, []);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseTaskText(text);
    if (!parsed.title) {
      return;
    }
    try {
      const created = await createTask({
        title: parsed.title,
        dueDate: parsed.dueDate,
        ...(parsed.priority ? { priority: parsed.priority } : {}),
      });
      setTasks((current) => [...(current ?? []), created]);
      setText("");
    } catch (e) {
      showMessage("error", errorMessage(e, "タスクを足せませんでした"));
    }
  };

  const change = async (task: Task, input: TaskInput) => {
    try {
      const updated = await updateTask(task.taskId, input);
      // 繰り返しのタスクを済みにすると次の回ができるので、読み直す
      if (task.repeat && input.status === "done") {
        await load();
      } else {
        setTasks((current) => current?.map((item) => (item.taskId === task.taskId ? updated : item)) ?? null);
      }
    } catch (e) {
      showMessage("error", errorMessage(e, "タスクを変えられませんでした"));
    }
  };

  const remove = async (task: Task) => {
    try {
      await deleteTask(task.taskId);
      setTasks((current) => current?.filter((item) => item.taskId !== task.taskId) ?? null);
    } catch (e) {
      showMessage("error", errorMessage(e, "タスクを消せませんでした"));
    }
  };

  if (!tasks) {
    return <Spinner />;
  }
  const shown = tasks
    .filter((task) => showDone || task.status !== "done")
    .sort(compareForList(DEFAULT_LIST_SORT));

  return (
    <div className="flex flex-col">
      <form onSubmit={(event) => void add(event)} className="flex gap-2 border-b border-border p-3">
        <Input
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="やること（例: 見積りを送る 明日）"
          aria-label="新しいタスク"
          enterKeyHint="done"
          className="h-11 min-w-0 flex-1 text-base"
        />
        <Button type="submit" size="lg" className="px-3" aria-label="足す" disabled={!text.trim()}>
          <Plus size={18} />
        </Button>
      </form>
      {shown.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">タスクはありません</p>
      ) : (
        <ul aria-label="タスクの一覧">
          {shown.map((task) => (
            <TaskRow
              key={task.taskId}
              task={task}
              open={openId === task.taskId}
              onToggle={() => setOpenId((current) => (current === task.taskId ? "" : task.taskId))}
              onChange={(input) => void change(task, input)}
              onDelete={() => void remove(task)}
            />
          ))}
        </ul>
      )}
      <label className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
        <input type="checkbox" checked={showDone} onChange={(event) => setShowDone(event.target.checked)} className="size-4" />
        完了したものも出す
      </label>
    </div>
  );
}

function TaskRow({
  task,
  open,
  onToggle,
  onChange,
  onDelete,
}: {
  task: Task;
  open: boolean;
  onToggle: () => void;
  onChange: (input: TaskInput) => void;
  onDelete: () => void;
}) {
  const due = dueInfo(task);
  const done = task.status === "done";
  return (
    <li className="border-b border-border">
      <div className="flex min-h-12 items-center gap-3 px-4">
        <input
          type="checkbox"
          checked={done}
          onChange={(event) => onChange({ status: event.target.checked ? "done" : "todo" })}
          aria-label={`${task.title} を済みにする`}
          className="size-5 shrink-0 accent-brand"
        />
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-w-0 flex-1 flex-col items-start py-2 text-left">
          <span className={twMerge("w-full truncate text-[15px]", done && "text-muted-foreground line-through")}>
            {task.title}
          </span>
          {(due || task.status === "doing") && (
            <span className="flex gap-2 text-xs">
              {task.status === "doing" && <span className="text-brand">進行中</span>}
              {due && (
                <span className={DUE_CLASS[due.state]}>
                  {due.label}
                  {due.note && ` ${due.note}`}
                </span>
              )}
            </span>
          )}
        </button>
      </div>
      {open && (
        <div className="flex flex-col gap-3 bg-muted/40 px-4 py-3">
          {task.description && <p className="text-sm whitespace-pre-wrap text-muted-foreground">{task.description}</p>}
          <label className="flex items-center gap-3 text-sm">
            <span className="w-10 shrink-0 text-muted-foreground">期限</span>
            <Input
              type="date"
              value={task.dueDate}
              onChange={(event) => onChange({ dueDate: event.target.value })}
              className="h-10 flex-1 text-base"
            />
          </label>
          <div className="flex items-center gap-3 text-sm">
            <span className="w-10 shrink-0 text-muted-foreground">状態</span>
            <div role="group" aria-label="状態" className="flex flex-1 gap-1">
              {STATUSES.map((status) => (
                <button
                  key={status.value}
                  type="button"
                  aria-pressed={task.status === status.value}
                  onClick={() => onChange({ status: status.value })}
                  className={twMerge(
                    "h-9 flex-1 rounded-md border border-border text-sm",
                    task.status === status.value && "border-brand bg-brand/10 font-semibold text-brand",
                  )}
                >
                  {status.label}
                </button>
              ))}
            </div>
          </div>
          <Button variant="ghost" size="sm" className="self-end text-destructive" onClick={onDelete}>
            このタスクを消す
          </Button>
        </div>
      )}
    </li>
  );
}

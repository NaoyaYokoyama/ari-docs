import { CalendarDays, Columns3, List, ListTodo, ListTree, Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { twMerge } from "tailwind-merge";

import {
  createTask,
  deleteDoneTasks,
  deleteTask,
  getTasks,
  moveTaskInWbs,
  onTasksChanged,
  reorderTasks,
  updateTask,
} from "@/api/task";
import { useApp } from "@/app/AppContext";
import { personalSettingsChanged } from "@/app/personalSettings";
import { usePreferences } from "@/app/preferences";
import Button from "@/components/common/Button";
import Input from "@/components/common/Input";
import Spinner from "@/components/common/Spinner";
import { errorMessage } from "@/lib/format";
import { readStorage, readStorageJson, writeStorage, writeStorageJson } from "@/lib/storage";
import BoardView from "@/pages/task/BoardView";
import CalendarView from "@/pages/task/CalendarView";
import ListView from "@/pages/task/ListView";
import TaskDialog from "@/pages/task/TaskDialog";
import { DEFAULT_LIST_SORT, dueInfo, LIST_SORTS, type ListSort, parseTaskText, PRIORITIES } from "@/pages/task/taskView";
import WbsView, { childrenMap } from "@/pages/task/WbsView";
import { SHORTCUT, shortcutLabel } from "@/shortcut/shortcut";
import { usePageShortcuts } from "@/shortcut/usePageShortcuts";
import type { Task as TaskItem, TaskInput, TaskPriority, TaskStatus } from "@/types/task";

type View = "board" | "list" | "wbs" | "calendar";
const VIEW_KEY = "task-view";

function readView(): View {
  const value = readStorage(VIEW_KEY);
  return value === "list" || value === "wbs" || value === "calendar" ? value : "board";
}

const SORT_KEY = "task-list-sort";

// 一覧の並べ方（この PC に覚える）
function readSort(): ListSort {
  const value = readStorageJson(SORT_KEY) as Partial<ListSort> | null;
  if (value && LIST_SORTS.some((item) => item.value === value.key)) {
    return { key: value.key!, desc: !!value.desc };
  }
  return DEFAULT_LIST_SORT;
}

// 個人のタスク（FN0602）。優先度（高・中・低）と期限を付け、カンバン（未着手・進行中・完了）・一覧・WBS・カレンダー（BR15）で見る
export default function Task() {
  const { showMessage, showConfirm } = useApp();
  const [tasks, setTasks] = useState<TaskItem[] | null>(null);
  const [savedView, setView] = useState<View>(readView);
  // WBS を使わない設定（FN0602-BR14）ならボードにする
  const { taskWbs } = usePreferences();
  const view: View = savedView === "wbs" && !taskWbs ? "board" : savedView;
  const [editing, setEditing] = useState<TaskItem | null>(null);
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [dueDate, setDueDate] = useState("");
  const [hideDone, setHideDone] = useState(false);
  const [sort, setSort] = useState<ListSort>(readSort);
  const titleRef = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    getTasks()
      .then(setTasks)
      .catch((error) => {
        console.error(error);
        setTasks([]);
        showMessage("error", errorMessage(error, "タスクを読み込めませんでした"));
      });
  }, [showMessage]);

  useEffect(load, [load]);
  useEffect(() => onTasksChanged(load), [load]);

  // ホーム・探して開くから来たとき（FN0602-BR08）。taskId はそのタスクの詳細、create は追加の欄へ
  const location = useLocation();
  const state = location.state as { taskId?: string; create?: boolean } | null;
  const loaded = tasks !== null;
  const handledKey = useRef("");
  useEffect(() => {
    if (!loaded || handledKey.current === location.key) {
      return;
    }
    handledKey.current = location.key;
    if (state?.taskId) {
      const task = tasks.find((item) => item.taskId === state.taskId);
      if (task) {
        setEditing(task);
      } else {
        showMessage("error", "タスクが見つかりませんでした（削除された可能性があります）");
      }
    } else if (state?.create) {
      titleRef.current?.focus();
    }
    // 読み込んだとき・別の画面から開き直したときだけ動かす
  }, [loaded, location.key]);

  const changeView = (next: View) => {
    setView(next);
    writeStorage(VIEW_KEY, next);
    personalSettingsChanged();
  };

  const changeSort = (next: ListSort) => {
    setSort(next);
    writeStorageJson(SORT_KEY, next);
    personalSettingsChanged();
  };

  // Ctrl+N で追加の欄へ
  usePageShortcuts([
    {
      shortcut: SHORTCUT.CREATE,
      handler: () => titleRef.current?.focus(),
      whileTyping: true,
      enabled: editing === null,
    },
  ]);

  // 文の終わりの「明日」「金曜」「!高」などを期限・優先度にする（FN0602-BR11）。選んだ期限があればそちらが先
  const parsed = useMemo(() => parseTaskText(title), [title]);
  const effectiveDue = dueDate || parsed.dueDate;
  const effectivePriority = parsed.priority ?? priority;

  const add = async () => {
    const text = parsed.title.trim();
    if (!text) {
      return;
    }
    try {
      const task = await createTask({ title: text, priority: effectivePriority, dueDate: effectiveDue });
      setTasks((current) => [task, ...(current ?? [])]);
      // WBS では足した行を選ぶ（続けて Tab で段を下げられるように）
      if (view === "wbs") {
        requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-wbs-row="${task.taskId}"]`)?.focus());
      }
      setTitle("");
      setDueDate("");
      setPriority("medium");
    } catch (error) {
      showMessage("error", errorMessage(error, "タスクを追加できませんでした"));
    }
  };

  const save = async (task: TaskItem, input: TaskInput) => {
    try {
      const saved = await updateTask(task.taskId, input);
      setTasks((current) => current?.map((item) => (item.taskId === saved.taskId ? saved : item)) ?? null);
      // 繰り返しのタスクを完了にしたら、サーバーが作った次の回を読み込む（FN0602-BR10）
      if (saved.status === "done" && task.status !== "done" && (input.repeat ?? task.repeat)) {
        load();
      }
      setEditing(null);
      return true;
    } catch (error) {
      showMessage("error", errorMessage(error, "タスクを保存できませんでした"));
      return false;
    }
  };

  const remove = async (task: TaskItem) => {
    if (!(await showConfirm(`「${task.title}」を削除しますか？（元に戻せません）`))) {
      return;
    }
    try {
      await deleteTask(task.taskId);
      setTasks((current) => current?.filter((item) => item.taskId !== task.taskId) ?? null);
      setEditing(null);
      // 子があれば消したものの位置へ繰り上がるので読み直す（FN0602-BR14）
      if (tasks?.some((item) => item.parentId === task.taskId)) {
        load();
      }
    } catch (error) {
      showMessage("error", errorMessage(error, "タスクを削除できませんでした"));
    }
  };

  const removeDone = async () => {
    const count = tasks?.filter((task) => task.status === "done").length ?? 0;
    if (count === 0 || !(await showConfirm(`完了したタスク ${count} 件を削除しますか？（元に戻せません）`))) {
      return;
    }
    try {
      await deleteDoneTasks();
      setTasks((current) => current?.filter((task) => task.status !== "done") ?? null);
      load();
    } catch (error) {
      showMessage("error", errorMessage(error, "削除できませんでした"));
    }
  };

  // 状態だけを変える（一覧のチェック）
  const setStatus = (task: TaskItem, status: TaskStatus) => void save(task, { status });

  // カンバンで動かした（列の中の並び・ほかの列へ）。先に画面を変え、失敗したら読み直す
  const move = async (taskId: string, status: TaskStatus, index: number) => {
    if (!tasks) {
      return;
    }
    const column = tasks
      .filter((task) => task.status === status && task.taskId !== taskId)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((task) => task.taskId);
    column.splice(Math.min(index, column.length), 0, taskId);
    setTasks(
      tasks.map((task) => {
        const order = column.indexOf(task.taskId);
        return order === -1 ? task : { ...task, status, sortOrder: order };
      }),
    );
    try {
      await reorderTasks(status, column);
      // 繰り返しのタスクを完了の列へ動かしたら、次の回を読み込む
      const moved = tasks.find((task) => task.taskId === taskId);
      if (status === "done" && moved && moved.status !== "done" && moved.repeat) {
        load();
      }
    } catch (error) {
      showMessage("error", errorMessage(error, "動かせませんでした"));
      load();
    }
  };

  // WBS の子を足す（FN0602-BR14）
  const addChild = async (input: TaskInput) => {
    try {
      const task = await createTask(input);
      setTasks((current) => [task, ...(current ?? [])]);
      return task;
    } catch (error) {
      showMessage("error", errorMessage(error, "タスクを追加できませんでした"));
      return null;
    }
  };

  // WBS の中で動かす（段を下げる・上げる・並べ替え）。先に画面を変え、失敗したら読み直す
  const moveWbs = async (taskId: string, parentId: string, index: number) => {
    if (!tasks) {
      return;
    }
    const siblings = (childrenMap(tasks).get(parentId) ?? [])
      .filter((task) => task.taskId !== taskId)
      .map((task) => task.taskId);
    siblings.splice(Math.min(index, siblings.length), 0, taskId);
    setTasks(
      tasks.map((task) => {
        const order = siblings.indexOf(task.taskId);
        return order === -1 ? task : { ...task, parentId, wbsOrder: order };
      }),
    );
    try {
      await moveTaskInWbs(taskId, parentId, index);
    } catch (error) {
      showMessage("error", errorMessage(error, "動かせませんでした"));
      load();
    }
  };

  const counts = useMemo(() => {
    const result = { todo: 0, doing: 0, done: 0, overdue: 0 };
    for (const task of tasks ?? []) {
      result[task.status] += 1;
      if (dueInfo(task)?.state === "overdue") {
        result.overdue += 1;
      }
    }
    return result;
  }, [tasks]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-border px-6 py-3">
        <h1 className="flex items-center gap-2 text-lg font-semibold">
          <ListTodo size={20} className="text-brand" />
          タスク
        </h1>
        <span className="text-xs text-muted-foreground">
          未着手 {counts.todo}・進行中 {counts.doing}・完了 {counts.done}
          {counts.overdue > 0 && <span className="ml-2 text-destructive">期限切れ {counts.overdue}</span>}
        </span>
        <span className="flex-1" />
        <div role="radiogroup" aria-label="表示" className="flex rounded-md border border-border p-0.5">
          {(
            [
              ["board", "ボード", Columns3],
              ["list", "一覧", List],
              ["wbs", "WBS", ListTree],
              ["calendar", "カレンダー", CalendarDays],
            ] as const
          ).filter(([value]) => value !== "wbs" || taskWbs).map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={view === value}
              onClick={() => changeView(value)}
              className={twMerge(
                "flex items-center gap-1.5 rounded px-2.5 py-1 text-xs",
                view === value ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon size={14} />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* 追加の欄（Ctrl+N） */}
      <form
        className="flex flex-wrap items-center gap-2 border-b border-border px-6 py-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <Input
          ref={titleRef}
          aria-label="新しいタスクのタイトル"
          value={title}
          maxLength={100}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={`新しいタスク（例: 資料を送る 明日 !高）。Enter で追加・${shortcutLabel(SHORTCUT.CREATE)} でここへ`}
          className="min-w-48 flex-1"
        />
        <div role="radiogroup" aria-label="優先度" className="flex gap-1">
          {PRIORITIES.map((item) => (
            <button
              key={item.value}
              type="button"
              role="radio"
              aria-checked={effectivePriority === item.value}
              title={`優先度: ${item.label}`}
              onClick={() => setPriority(item.value)}
              className={twMerge(
                "h-9 w-9 rounded-md border text-sm",
                effectivePriority === item.value
                  ? twMerge("border-transparent font-medium", item.className)
                  : "border-border text-muted-foreground hover:bg-accent",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
        <Input
          type="date"
          aria-label="期限"
          title="期限"
          value={effectiveDue}
          onChange={(e) => setDueDate(e.target.value)}
          className={twMerge("w-40", !dueDate && parsed.dueDate && "border-brand")}
        />
        <Button type="submit" disabled={!title.trim()}>
          <Plus size={16} />
          追加
        </Button>
      </form>

      <div className="min-h-0 flex-1 overflow-auto">
        {!tasks ? (
          <Spinner />
        ) : view === "wbs" ? (
          <WbsView tasks={tasks} onOpen={setEditing} onStatus={setStatus} onMove={moveWbs} onAdd={addChild} />
        ) : view === "calendar" ? (
          <CalendarView
            tasks={tasks}
            hideDone={hideDone}
            onHideDoneChange={setHideDone}
            onOpen={setEditing}
            onDates={(task, dates) => void save(task, dates)}
            onPickDay={(date) => {
              setDueDate(date);
              titleRef.current?.focus();
            }}
          />
        ) : view === "board" ? (
          <BoardView tasks={tasks} onOpen={setEditing} onMove={(id, status, index) => void move(id, status, index)} onRemoveDone={() => void removeDone()} />
        ) : (
          <ListView
            tasks={tasks}
            hideDone={hideDone}
            onHideDoneChange={setHideDone}
            sort={sort}
            onSortChange={changeSort}
            onOpen={setEditing}
            onStatus={setStatus}
            onRemoveDone={() => void removeDone()}
          />
        )}
      </div>

      <TaskDialog task={editing} onClose={() => setEditing(null)} onSave={save} onDelete={(task) => void remove(task)} />
    </div>
  );
}

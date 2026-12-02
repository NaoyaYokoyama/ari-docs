import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { twMerge } from "tailwind-merge";

import { createTask, notifyTasksChanged } from "@/api/task";
import { useApp } from "@/app/AppContext";
import { useGuardedNavigate } from "@/app/useGuardedNavigate";
import Button from "@/components/common/Button";
import IconButton from "@/components/common/IconButton";
import Input from "@/components/common/Input";
import { toAriLink } from "@/lib/ariLink";
import { errorMessage } from "@/lib/format";
import { type ContentKind, NOTE, WIKI } from "@/pages/content/contentKinds";

type Todo = { text: string; owner: string; due: string; task: boolean };

type Draft = {
  title: string;
  date: string;
  time: string;
  place: string;
  attendees: string;
  discussion: string;
  decisions: string[];
  todos: Todo[];
};

// 書きかけ（画面を閉じても消えないように。この PC だけ）
const DRAFT_KEY = "minutes-draft";
// タスクのタイトルの上限（サーバーの service/task.rs の TITLE_MAX）
const TASK_TITLE_MAX = 100;

function today() {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return { date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`, time: `${pad(now.getHours())}:${pad(now.getMinutes())}` };
}

function emptyDraft(): Draft {
  return { title: "", ...today(), place: "", attendees: "", discussion: "", decisions: [""], todos: [{ text: "", owner: "", due: "", task: true }] };
}

function readDraft(): Draft {
  try {
    const value = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null") as Partial<Draft> | null;
    if (value && typeof value === "object") {
      return { ...emptyDraft(), ...value };
    }
  } catch {
    // 読めなければ新しく
  }
  return emptyDraft();
}

// 議事録の本文（Markdown）。やることはチェックボックスの箇条書き
export function minutesMarkdown(draft: Draft) {
  const lines = ["## 会議の情報", "", `- 日時: ${draft.date} ${draft.time}`.trimEnd()];
  if (draft.place.trim()) {
    lines.push(`- 場所: ${draft.place.trim()}`);
  }
  if (draft.attendees.trim()) {
    lines.push(`- 出席者: ${draft.attendees.trim()}`);
  }
  lines.push("", "## 話したこと", "", draft.discussion.trim() || "（なし）", "", "## 決まったこと", "");
  const decisions = draft.decisions.map((item) => item.trim()).filter(Boolean);
  lines.push(...(decisions.length > 0 ? decisions.map((item) => `- ${item}`) : ["- （なし）"]));
  lines.push("", "## やること", "");
  const todos = draft.todos.filter((todo) => todo.text.trim());
  lines.push(
    ...(todos.length > 0
      ? todos.map((todo) => {
          const notes = [todo.owner.trim() && `担当: ${todo.owner.trim()}`, todo.due && `期限: ${todo.due}`].filter(Boolean);
          return `- [ ] ${todo.text.trim()}${notes.length > 0 ? `（${notes.join("、")}）` : ""}`;
        })
      : ["- （なし）"]),
  );
  return `${lines.join("\n")}\n`;
}

// 議事録（FN1006）。会議の情報・話したこと・決まったこと・やることを書き、Note か Wiki に残す。
// やることは、選んだものを自分のタスク（期限付き。議事録へのリンク入り）にする
export default function MinutesTool() {
  const { showMessage } = useApp();
  const navigate = useGuardedNavigate();
  const [draft, setDraft] = useState<Draft>(readDraft);
  const [kind, setKind] = useState<ContentKind>(WIKI);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // 残せなくても書ける
    }
  }, [draft]);

  const change = (changes: Partial<Draft>) => setDraft((current) => ({ ...current, ...changes }));
  const setDecision = (index: number, value: string) =>
    change({ decisions: draft.decisions.map((item, i) => (i === index ? value : item)) });
  const setTodo = (index: number, changes: Partial<Todo>) =>
    change({ todos: draft.todos.map((todo, i) => (i === index ? { ...todo, ...changes } : todo)) });

  // タイトルは「12/02 定例会議」（25 文字まで。Note・Wiki の決まり）
  const title = `${draft.date.slice(5).replace("-", "/")} ${draft.title.trim()}`.slice(0, kind.createMaxLength);

  const save = async () => {
    if (!draft.title.trim()) {
      showMessage("error", "会議の名前を入れてください");
      return;
    }
    setSaving(true);
    try {
      const created = await kind.create(title);
      await kind.update(created.id, title, minutesMarkdown(draft), created.updatedAt);
      const link = toAriLink({ kind: kind.kind, id: created.id });
      const tasks = draft.todos.filter((todo) => todo.task && todo.text.trim());
      let failed = 0;
      for (const todo of tasks) {
        try {
          await createTask({
            title: todo.text.trim().slice(0, TASK_TITLE_MAX),
            dueDate: todo.due,
            description: `${title} の議事録から（${todo.owner.trim() ? `担当: ${todo.owner.trim()}。` : ""}${link}）`,
          });
        } catch (error) {
          console.error(error);
          failed += 1;
        }
      }
      if (tasks.length > 0) {
        notifyTasksChanged();
      }
      setDraft(emptyDraft());
      showMessage(
        failed > 0 ? "error" : "info",
        `${kind.label}「${title}」に残しました${tasks.length > 0 ? `。タスクを ${tasks.length - failed} 件作りました` : ""}${failed > 0 ? `（${failed} 件は作れませんでした）` : ""}`,
      );
      void navigate(`/${kind.kind}`, { state: { [kind.stateKey]: created.id } });
    } catch (error) {
      showMessage("error", errorMessage(error, "議事録を残せませんでした"));
    } finally {
      setSaving(false);
    }
  };

  const label = "flex flex-col gap-1 text-xs font-medium text-muted-foreground";

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
        <label className={label}>
          会議の名前
          <Input value={draft.title} onChange={(event) => change({ title: event.target.value })} placeholder="例: 定例会議" />
        </label>
        <label className={label}>
          日付
          <Input type="date" value={draft.date} onChange={(event) => change({ date: event.target.value })} />
        </label>
        <label className={label}>
          時刻
          <Input type="time" value={draft.time} onChange={(event) => change({ time: event.target.value })} />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          場所
          <Input value={draft.place} onChange={(event) => change({ place: event.target.value })} placeholder="例: 第 1 会議室・オンライン" />
        </label>
        <label className={label}>
          出席者
          <Input value={draft.attendees} onChange={(event) => change({ attendees: event.target.value })} placeholder="例: 山田、佐藤、鈴木" />
        </label>
      </div>
      <label className={label}>
        話したこと
        <textarea
          value={draft.discussion}
          onChange={(event) => change({ discussion: event.target.value })}
          rows={6}
          placeholder="話した内容のメモ（Markdown で書けます）"
          className="rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/30"
        />
      </label>

      <section>
        <h2 className="text-xs font-medium text-muted-foreground">決まったこと</h2>
        <ul className="mt-1 flex flex-col gap-1.5" aria-label="決まったこと">
          {draft.decisions.map((item, index) => (
            <li key={index} className="flex items-center gap-1">
              <Input
                value={item}
                onChange={(event) => setDecision(index, event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    change({ decisions: [...draft.decisions.slice(0, index + 1), "", ...draft.decisions.slice(index + 1)] });
                  }
                }}
                aria-label={`決まったこと ${index + 1}`}
                className="flex-1"
              />
              <IconButton label="消す" onClick={() => change({ decisions: draft.decisions.filter((_, i) => i !== index) })}>
                <Trash2 size={15} />
              </IconButton>
            </li>
          ))}
        </ul>
        <Button variant="secondary" size="sm" className="mt-2" onClick={() => change({ decisions: [...draft.decisions, ""] })}>
          <Plus size={14} />
          足す
        </Button>
      </section>

      <section>
        <h2 className="text-xs font-medium text-muted-foreground">やること</h2>
        <ul className="mt-1 flex flex-col gap-1.5" aria-label="やること">
          {draft.todos.map((todo, index) => (
            <li key={index} className="flex flex-wrap items-center gap-1.5">
              <Input
                value={todo.text}
                onChange={(event) => setTodo(index, { text: event.target.value })}
                placeholder="やること"
                aria-label={`やること ${index + 1}`}
                className="min-w-48 flex-1"
              />
              <Input
                value={todo.owner}
                onChange={(event) => setTodo(index, { owner: event.target.value })}
                placeholder="担当"
                aria-label={`やること ${index + 1} の担当`}
                className="w-28"
              />
              <Input
                type="date"
                value={todo.due}
                onChange={(event) => setTodo(index, { due: event.target.value })}
                aria-label={`やること ${index + 1} の期限`}
                className="w-40"
              />
              <label className={twMerge("flex items-center gap-1 text-xs", !todo.task && "text-muted-foreground")}>
                <input
                  type="checkbox"
                  checked={todo.task}
                  onChange={(event) => setTodo(index, { task: event.target.checked })}
                  className="size-4 accent-brand"
                />
                自分のタスクにする
              </label>
              <IconButton label="消す" onClick={() => change({ todos: draft.todos.filter((_, i) => i !== index) })}>
                <Trash2 size={15} />
              </IconButton>
            </li>
          ))}
        </ul>
        <Button
          variant="secondary"
          size="sm"
          className="mt-2"
          onClick={() => change({ todos: [...draft.todos, { text: "", owner: "", due: "", task: true }] })}
        >
          <Plus size={14} />
          足す
        </Button>
      </section>

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        <div role="radiogroup" aria-label="残す場所" className="flex rounded-lg bg-muted p-0.5">
          {[WIKI, NOTE].map((item) => (
            <button
              key={item.kind}
              type="button"
              role="radio"
              aria-checked={kind === item}
              onClick={() => setKind(item)}
              className={twMerge(
                "rounded-md px-3 py-1 text-xs font-medium",
                kind === item ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {kind.label}「{title.trim() || "（会議の名前）"}」として残します
        </span>
        <Button variant="secondary" onClick={() => setDraft(emptyDraft())}>
          消して書き直す
        </Button>
        <Button onClick={() => void save()} disabled={saving}>
          {saving ? "残しています…" : `${kind.label}に残す`}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        書きかけはこの PC に残ります。「自分のタスクにする」を付けたやることは、期限と議事録へのリンク付きで自分のタスクになります（タスクは自分だけのものです）
      </p>
    </div>
  );
}

import { type FormEvent, useEffect, useState } from "react";

import { HttpError } from "@/api/client";
import { getNote, getNotes, updateNote } from "@/api/note";
import Button from "@/components/common/Button";
import Spinner from "@/components/common/Spinner";
import { errorMessage } from "@/lib/format";
import { LazyMarkdown } from "@/mobile/LazyMarkdown";
import { appendMemo } from "@/mobile/memo";
import { useMobileToast } from "@/mobile/mobileToast";
import { todayNoteId } from "@/pages/content/todayNote";
import { today } from "@/pages/task/taskView";
import type { NoteDetail } from "@/types/note";

// スマホ用の画面のメモ（FN1201-BR07）。書いたものを今日の Note（タイトルが今日の日付の Note）の終わりに足す
export default function MemoTab() {
  const showMessage = useMobileToast();
  const [text, setText] = useState("");
  const [note, setNote] = useState<NoteDetail | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  // 今日の Note は、まだ無ければ足すときに作る（開いただけでは作らない）
  const loadToday = async (create: boolean) => {
    if (!create) {
      const found = (await getNotes()).notes.find((item) => item.title === today());
      return found ? getNote(found.noteId) : null;
    }
    return getNote(await todayNoteId());
  };

  useEffect(() => {
    loadToday(false)
      .then(setNote)
      .catch(() => setNote(null));
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) {
      return;
    }
    setBusy(true);
    try {
      // 同じときに PC でも書いていたら（409）、読み直してもう 1 度足す
      for (let attempt = 0; ; attempt++) {
        const current = await loadToday(true);
        if (!current) {
          throw new Error("");
        }
        const content = appendMemo(current.content, text);
        try {
          const saved = await updateNote(current.noteId, current.title, content, current.updatedAt);
          setNote({ ...current, content, updatedAt: saved.data.updatedAt });
          break;
        } catch (e) {
          if (!(e instanceof HttpError && e.status === 409) || attempt >= 2) {
            throw e;
          }
        }
      }
      setText("");
      showMessage("info", "今日の Note に足しました");
    } catch (e) {
      showMessage("error", errorMessage(e, "メモを足せませんでした"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col">
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-2 border-b border-border p-3">
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={4}
          placeholder="思いついたことを書く"
          aria-label="メモ"
          className="rounded-md border border-input bg-background px-3 py-2 text-base outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
        />
        <Button type="submit" size="lg" disabled={busy || !text.trim()}>
          {busy ? "足しています…" : "今日の Note に足す"}
        </Button>
      </form>
      <section className="px-4 py-3" aria-label="今日の Note">
        <h2 className="mb-2 text-sm font-semibold text-muted-foreground">今日の Note</h2>
        {note === undefined ? (
          <Spinner />
        ) : note === null ? (
          <p className="text-sm text-muted-foreground">まだありません。メモを足すと作ります</p>
        ) : (
          <LazyMarkdown source={note.content} />
        )}
      </section>
    </div>
  );
}

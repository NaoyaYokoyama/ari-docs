import { BookOpen, CalendarDays, CheckSquare, LogOut, PenLine, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { HashRouter, Navigate, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { twMerge } from "tailwind-merge";

import { getMe, logout } from "@/api/auth";
import { setUnauthorizedHandler } from "@/api/client";
import type { LoginUser } from "@/app/AppContext";
import Spinner from "@/components/common/Spinner";
import Toast from "@/components/common/Toast";
import CalendarTab from "@/mobile/CalendarTab";
import MemoTab from "@/mobile/MemoTab";
import MobileLogin from "@/mobile/MobileLogin";
import { MobileToastContext, type ShowMessage } from "@/mobile/mobileToast";
import ReadTab, { Reader } from "@/mobile/ReadTab";
import SearchTab from "@/mobile/SearchTab";
import TasksTab from "@/mobile/TasksTab";

const TABS = [
  { path: "/tasks", label: "タスク", icon: CheckSquare },
  { path: "/calendar", label: "予定", icon: CalendarDays },
  { path: "/read", label: "読む", icon: BookOpen },
  { path: "/memo", label: "メモ", icon: PenLine },
  { path: "/search", label: "探す", icon: Search },
];

// スマホ用の画面（FN1201）。共有サーバーが /m/ で出す小さい入口。
// タスク・予定（タスクの期限）・Wiki と Note を読む・今日の Note へのメモ・検索だけにしぼる
export default function MobileApp() {
  const [user, setUser] = useState<LoginUser | null | undefined>(undefined);
  const [toast, setToast] = useState({ type: "info" as "info" | "error", message: "", id: 0 });

  useEffect(() => {
    // ログインが切れたら、この画面のログインを出す
    setUnauthorizedHandler(() => setUser(null));
    getMe()
      .then(setUser)
      .catch(() => setUser(null));
  }, []);

  const showMessage: ShowMessage = (type, message) =>
    setToast((current) => ({ type, message, id: current.id + 1 }));

  return (
    <MobileToastContext value={showMessage}>
      {user === undefined ? (
        <Spinner className="h-dvh" />
      ) : user === null ? (
        <MobileLogin onLogin={setUser} />
      ) : (
        <HashRouter>
          <Shell user={user} onLogout={() => setUser(null)} />
        </HashRouter>
      )}
      <Toast {...toast} className="bottom-[calc(4.5rem+env(safe-area-inset-bottom))]" onClose={() => setToast((current) => ({ ...current, message: "" }))} />
    </MobileToastContext>
  );
}

function Shell({ user, onLogout }: { user: LoginUser; onLogout: () => void }) {
  const location = useLocation();
  const title = TABS.find((tab) => location.pathname.startsWith(tab.path))?.label ?? "ari-works";

  const signOut = async () => {
    await logout().catch(() => {});
    onLogout();
  };

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-4 pt-[env(safe-area-inset-top)]">
        <h1 className="min-w-0 flex-1 truncate text-base font-semibold">{title}</h1>
        <span className="truncate text-xs text-muted-foreground">{user.displayName}</span>
        <button
          type="button"
          onClick={() => void signOut()}
          aria-label="ログアウト"
          className="flex size-9 items-center justify-center rounded-md text-muted-foreground active:bg-accent"
        >
          <LogOut size={18} />
        </button>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <Routes>
          <Route path="/tasks" element={<TasksTab />} />
          <Route path="/calendar" element={<CalendarTab />} />
          <Route path="/read" element={<ReadTab />} />
          <Route path="/read/:kind/:id" element={<Reader />} />
          <Route path="/memo" element={<MemoTab />} />
          <Route path="/search" element={<SearchTab canDownload={user.mobileDownload !== false} />} />
          <Route path="*" element={<Navigate to="/tasks" replace />} />
        </Routes>
      </main>
      <nav
        aria-label="画面"
        className="grid shrink-0 grid-cols-5 border-t border-border bg-background pb-[env(safe-area-inset-bottom)]"
      >
        {TABS.map(({ path, label, icon: Icon }) => (
          <NavLink
            key={path}
            to={path}
            className={({ isActive }) =>
              twMerge(
                "flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] text-muted-foreground",
                isActive && "font-semibold text-brand",
              )
            }
          >
            <Icon size={20} />
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

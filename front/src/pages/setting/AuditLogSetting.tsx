import { History, Search } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { type AuditItem, getAuditLog } from "@/api/audit";
import { getUsers } from "@/api/user";
import { useApp } from "@/app/AppContext";
import { linkHandlers } from "@/app/tabs";
import { useGuardedNavigate } from "@/app/useGuardedNavigate";
import Button from "@/components/common/Button";
import EmptyState from "@/components/common/EmptyState";
import Input from "@/components/common/Input";
import Spinner from "@/components/common/Spinner";
import { AUDIT_GROUPS,auditActionLabel, auditOpenTarget, auditTargetLabel } from "@/lib/auditActions";
import { errorMessage, formatDateTime } from "@/lib/format";
import { SettingPanel } from "@/pages/setting/SettingPanel";
import type { UserItem } from "@/types/user";

// その日の 0 時（この PC の時刻）を UTC の "YYYY-MM-DD HH:MM:SS" に。days 日後の 0 時も作る（期間の終わりは含まない）
function utcOf(date: string, days = 0) {
  if (!date) {
    return "";
  }
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d + days).toISOString().slice(0, 19).replace("T", " ");
}

// 変更の記録（監査ログ。FN0905）。共有サーバーの管理者が、だれが・いつ・何を変えたかを見る
export default function AuditLogSetting() {
  const { showMessage } = useApp();
  const navigate = useGuardedNavigate();
  const [users, setUsers] = useState<UserItem[]>([]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [userId, setUserId] = useState("");
  const [group, setGroup] = useState("");
  const [text, setText] = useState("");
  const [items, setItems] = useState<AuditItem[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    getUsers()
      .then(setUsers)
      .catch((error: unknown) => console.error(error));
  }, []);

  const query = useCallback(
    (before = 0) => getAuditLog({ from: utcOf(from), to: utcOf(to, 1), userId, group, text: text.trim(), before }),
    [from, to, userId, group, text],
  );

  const load = useCallback(() => {
    setItems(null);
    query()
      .then((result) => {
        setItems(result.items);
        setHasMore(result.hasMore);
      })
      .catch((error) => {
        setItems([]);
        showMessage("error", errorMessage(error, "変更の記録を読み込めませんでした"));
      });
  }, [query, showMessage]);

  // 絞り込みを変えたら読み直す（語は打ち終わるまで少し待つ）
  useEffect(() => {
    const timer = window.setTimeout(load, 300);
    return () => window.clearTimeout(timer);
  }, [load]);

  const more = () => {
    const last = items?.at(-1);
    if (!last) {
      return;
    }
    setLoadingMore(true);
    query(last.logId)
      .then((result) => {
        setItems((current) => [...(current ?? []), ...result.items]);
        setHasMore(result.hasMore);
      })
      .catch((error) => showMessage("error", errorMessage(error, "続きを読み込めませんでした")))
      .finally(() => setLoadingMore(false));
  };

  const select = "h-9 rounded-md border border-border bg-background px-2 text-sm";

  return (
    <SettingPanel
      title="変更の記録"
      description="共有サーバーで、だれが・いつ・何を変えたか（ファイル・フォルダ、Wiki、ゴミ箱、ユーザー、設定、バックアップ、ログイン）の記録です。管理者だけが見られます。Note とタスク（本人だけのもの）は記録しません。残す日数はサーバーの設定で決めます"
    >
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1 text-xs text-muted-foreground">
          期間
          <Input type="date" aria-label="期間の始め" value={from} onChange={(e) => setFrom(e.target.value)} className="w-36" />
          〜
          <Input type="date" aria-label="期間の終わり" value={to} onChange={(e) => setTo(e.target.value)} className="w-36" />
        </label>
        <select aria-label="人" value={userId} onChange={(e) => setUserId(e.target.value)} className={select}>
          <option value="">すべての人</option>
          {users.map((user) => (
            <option key={user.userId} value={user.userId}>
              {user.displayName}（{user.userId}）
            </option>
          ))}
        </select>
        <select aria-label="種類" value={group} onChange={(e) => setGroup(e.target.value)} className={select}>
          {AUDIT_GROUPS.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
        <div className="relative min-w-48 flex-1">
          <Search size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="名前・パス・内容で探す"
            aria-label="変更の記録を探す"
            className="w-full pl-8"
          />
        </div>
      </div>

      {!items ? (
        <Spinner />
      ) : items.length === 0 ? (
        <EmptyState icon={History} title="記録はありません" description="条件を変えてみてください" />
      ) : (
        <>
          <div className="overflow-hidden rounded-lg border border-border">
            <table className="w-full table-fixed text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="w-28 px-3 py-2 font-medium">日時</th>
                  <th className="w-24 px-3 py-2 font-medium">人</th>
                  <th className="w-28 px-3 py-2 font-medium">操作</th>
                  <th className="px-3 py-2 font-medium">対象・内容</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const target = auditTargetLabel(item);
                  const open = auditOpenTarget(item);
                  return (
                    <tr key={item.logId} className="border-t border-border/60 align-top">
                      <td className="px-3 py-2 text-xs text-muted-foreground tabular-nums">{formatDateTime(item.at)}</td>
                      <td className="truncate px-3 py-2" title={item.userId}>
                        {item.userName || item.userId}
                      </td>
                      <td className={item.action === "login.failure" ? "px-3 py-2 text-destructive" : "px-3 py-2"}>
                        {auditActionLabel(item.action)}
                      </td>
                      <td className="px-3 py-2">
                        {target &&
                          (open ? (
                            <button
                              type="button"
                              title="その場所を開く（Ctrl+クリックで新しいタブ）"
                              {...linkHandlers((event) => void navigate(open[0], open[1], event))}
                              className="text-left break-all text-brand hover:underline"
                            >
                              {target}
                            </button>
                          ) : (
                            <span className="break-all">{target}</span>
                          ))}
                        {item.detail && <p className="text-xs break-all text-muted-foreground">{item.detail}</p>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {hasMore && (
            <div className="mt-3 flex justify-center">
              <Button variant="secondary" size="sm" disabled={loadingMore} onClick={more}>
                {loadingMore ? "読み込んでいます…" : "もっと見る"}
              </Button>
            </div>
          )}
        </>
      )}
    </SettingPanel>
  );
}

import { type FormEvent, useEffect, useState } from "react";

import { getServerInfo, login } from "@/api/auth";
import type { LoginUser } from "@/app/AppContext";
import Button from "@/components/common/Button";
import Input from "@/components/common/Input";
import { errorMessage } from "@/lib/format";

// スマホ用の画面のログイン（FN1201）。最初の管理者の登録は PC のアプリでする
export default function MobileLogin({ onLogin }: { onLogin: (user: LoginUser) => void }) {
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [needsAdmin, setNeedsAdmin] = useState(false);

  useEffect(() => {
    getServerInfo()
      .then((info) => setNeedsAdmin(info.needsAdmin))
      .catch(() => {});
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      onLogin(await login(userId.trim(), password, true));
    } catch (e) {
      setError(errorMessage(e, "ログインできませんでした"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col justify-center bg-background px-6 text-foreground">
      <h1 className="mb-1 text-xl font-semibold">ari-works</h1>
      <p className="mb-6 text-sm text-muted-foreground">スマホ用の画面</p>
      {needsAdmin ? (
        <p className="text-sm">まだユーザーがいません。PC の ari-works で最初の管理者を登録してください。</p>
      ) : (
        <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            ユーザーID
            <Input
              value={userId}
              onChange={(event) => setUserId(event.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              className="h-11 text-base"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            パスワード
            <Input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              className="h-11 text-base"
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" disabled={busy || !userId || !password}>
            {busy ? "ログインしています…" : "ログイン"}
          </Button>
        </form>
      )}
    </div>
  );
}

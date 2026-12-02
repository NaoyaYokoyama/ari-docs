import { isTauri } from "@tauri-apps/api/core";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { useApp } from "@/app/AppContext";
import { startChime } from "@/app/chime";
import { useDesktop } from "@/app/DesktopContext";
import { startPomodoroWatch } from "@/app/pomodoro";
import { getPreferences, rememberLastPage, setPreference, startPath, stepZoom, usePreferences } from "@/app/preferences";
import { getTabList, openNewTab, reopenTab, selectTab, setBaseTitle, stepTab, tabKeyOf, tabsAvailable } from "@/app/tabs";
import { startTaskNotice } from "@/app/taskNotice";
import { hasPendingAriLink, useAriLinkPlace } from "@/app/useAriLink";
import { startWatchNotice } from "@/app/watches";
import { openCurrentInNewWindow } from "@/app/windows";
import { WHEEL_INTERVAL_MS, wheelZoomDirection, zoomDirection } from "@/app/zoomKeys";
import FavoritesBar from "@/pages/common/FavoritesBar";
import FindBar from "@/pages/common/FindBar";
import Header from "@/pages/common/Header";
import TabStrip, { useCloseTabs } from "@/pages/common/TabStrip";
import UpdateNotice from "@/pages/common/UpdateNotice";
import { isShortcut, navigationItems, SHORTCUT } from "@/shortcut/shortcut";
import VimLayer from "@/vim/VimLayer";

// 起動したときの画面へは 1 回だけ移る（あとで Home を開いたときは移らない）
let started = false;
// 管理者の PC でない旨は、起動したときに 1 回だけ知らせる
let adminNoticeShown = false;

type Props = {
  children: ReactNode;
  displayName: string;
  onLogout: () => void;
};

function MainLayout({
  children,
  displayName,
  onLogout,
}: Props) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, showMessage } = useApp();
  const desktop = useDesktop();
  const placeId = desktop?.place.id;
  const { favoritesBar } = usePreferences();

  // 今の画面を新しいウィンドウで開く（FN0301-BR36）。ヘッダーの右上のボタンと Ctrl+Shift+N
  const openNewWindow = useCallback(() => {
    openCurrentInNewWindow(placeId).catch((error: unknown) => {
      console.error(error);
      showMessage("error", "新しいウィンドウを開けませんでした");
    });
  }, [placeId, showMessage]);

  // キーは入力中でも効かせる
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (isShortcut(event, SHORTCUT.NEW_WINDOW) && !event.isComposing) {
        event.preventDefault();
        openNewWindow();
      }
      // お気に入りバーの出し入れ（FN0601-BR09）
      if (isShortcut(event, SHORTCUT.FAVORITES_BAR) && !event.isComposing) {
        event.preventDefault();
        setPreference("favoritesBar", !getPreferences().favoritesBar);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [openNewWindow]);
  // タブのキー（デスクトップアプリ。ブラウザと同じで設定では変えない。入力中でも効く。FN0301-BR42）。
  // Vim のエディタの中の Ctrl+W は単語の削除に使うので、タブを閉じない
  const closeTabsChecked = useCloseTabs();
  const closeRef = useRef(closeTabsChecked);
  closeRef.current = closeTabsChecked;
  useEffect(() => {
    if (!tabsAvailable()) {
      return;
    }
    const handleKey = (event: KeyboardEvent) => {
      const key = tabKeyOf(event);
      if (!key || event.isComposing) {
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      if (key.kind === "close" && event.key.toLowerCase() === "w" && target?.closest(".cm-editor")) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const run = async () => {
        switch (key.kind) {
          case "new":
            return openNewTab("/", null, true);
          case "reopen":
            return reopenTab();
          case "close": {
            const list = await getTabList();
            return list && closeRef.current([list.active]);
          }
          case "step":
            return stepTab(key.step);
          case "select":
            return selectTab(key.index);
        }
      };
      run().catch(console.error);
    };
    // ほかのキーの処理（画面の部品）より先に受ける
    window.addEventListener("keydown", handleKey, true);
    return () => window.removeEventListener("keydown", handleKey, true);
  }, []);
  // タブ・ウィンドウの題は、画面の名前（Note・Wiki・Folder の画面は開いているものの名前。usePageTitle）
  const docsEnabled = !!user?.docsEnabled;
  useEffect(() => {
    const item = navigationItems(docsEnabled).find(
      (menu) => location.pathname === menu.path || (menu.path !== "/" && location.pathname.startsWith(`${menu.path}/`)),
    );
    setBaseTitle(item?.label ?? (location.pathname === "/compare" ? "比べる" : ""));
  }, [docsEnabled, location.pathname]);

  // 画面の拡大・縮小（デスクトップアプリ。画面共有のときなどに。FN0701-BR17）。ブラウザではブラウザの拡大に任せる
  useEffect(() => {
    if (!isTauri()) {
      return;
    }
    const step = (direction: 1 | -1 | 0) => {
      const zoom = stepZoom(direction);
      showMessage("info", zoom === 100 ? "表示の大きさを 100% に戻しました" : `表示の大きさ: ${zoom}%（Ctrl+0 で 100% に戻す）`);
    };
    const handleKey = (event: KeyboardEvent) => {
      const direction = zoomDirection(event);
      if (direction === null || event.isComposing) {
        return;
      }
      event.preventDefault();
      step(direction);
    };
    // Ctrl+ホイール（タッチパッドの広げ・つまみも同じに届く）
    let pending = 0;
    let last = 0;
    const handleWheel = (event: WheelEvent) => {
      const result = wheelZoomDirection(event, pending);
      if (!result) {
        pending = 0;
        return;
      }
      event.preventDefault();
      pending = result.pending;
      if (result.direction === 0 || event.timeStamp - last < WHEEL_INTERVAL_MS) {
        return;
      }
      last = event.timeStamp;
      step(result.direction);
    };
    window.addEventListener("keydown", handleKey);
    // preventDefault するため passive にしない
    window.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("wheel", handleWheel);
    };
  }, [showMessage]);
  // ページの中を探す（Ctrl+F。FN0701-BR18）。Folder の Ctrl+F は絞り込みなので、Folder では開かない
  const contentRef = useRef<HTMLDivElement>(null);
  const [findRequest, setFindRequest] = useState(0);
  const onFolder = location.pathname === "/folder" || location.pathname.startsWith("/folder/");
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (onFolder || event.isComposing || event.defaultPrevented || !isShortcut(event, SHORTCUT.FIND)) {
        return;
      }
      // Vim のエディタの中の Ctrl+F は 1 画面下へ（Vim と同じ）
      if (event.target instanceof Element && event.target.closest(".cm-editor")) {
        return;
      }
      event.preventDefault();
      setFindRequest((value) => value + 1);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onFolder]);
  // ほかの画面へ移ったら閉じる
  useEffect(() => setFindRequest(0), [location.pathname]);

  // タスクの期限の通知（デスクトップアプリ。FN0602-BR13）
  useEffect(() => startTaskNotice(), []);
  // 時報（FN1003）
  useEffect(() => startChime(), []);
  // ポモドーロタイマーの時間が来たら次へ進めて知らせる（FN1004）
  useEffect(() => startPomodoroWatch(), []);
  // 見張っているものの変更の通知（デスクトップアプリ・共有サーバー。FN0603）
  const shared = user?.mode === "shared";
  useEffect(() => startWatchNotice(shared), [shared]);
  // リンクに入れる今の場所と、場所を切り替えて開くリンク（FN0004-BR07）
  useAriLinkPlace();

  // 起動したときに開く画面（設定の「操作」。FN0701）。URL で画面を指定して開いたときはそのまま
  useEffect(() => {
    if (started) {
      return;
    }
    started = true;
    // 場所を切り替えてリンクを開くときは、起動したときの画面へ移らない
    if (hasPendingAriLink()) {
      return;
    }
    const path = startPath(docsEnabled);
    if (location.pathname === "/" && !location.search && path !== "/") {
      void navigate(path, { replace: true });
    }
  }, [docsEnabled, location.pathname, location.search, navigate]);

  useEffect(() => {
    rememberLastPage(location.pathname, location.search);
  }, [location.pathname, location.search]);

  // 管理者だが、この PC を管理者の PC に登録していない（FN0102-BR12）
  useEffect(() => {
    if (user?.adminElsewhere && !adminNoticeShown) {
      adminNoticeShown = true;
      showMessage(
        "info",
        "この PC は管理者の PC ではないため、利用者として使っています。管理者の操作は、設定の「管理者の PC」でこの PC を登録するとできます",
      );
    }
  }, [user?.adminElsewhere, showMessage]);

  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      <TabStrip />
      <Header
        displayName={displayName}
        onLogout={onLogout}
        onNewWindow={openNewWindow}
      />

      {favoritesBar && <FavoritesBar />}

      <UpdateNotice />

      <div ref={contentRef} className="min-h-0 flex-1">
        {children}
      </div>

      <FindBar root={contentRef} request={findRequest} onClose={() => setFindRequest(0)} />

      <VimLayer />
    </div>
  );
}

export default MainLayout;

import { Download, FolderInput, Smartphone, TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { twMerge } from "tailwind-merge";

import { getBaseUrl } from "@/api/client";
import { useApp } from "@/app/AppContext";
import { useDesktop } from "@/app/DesktopContext";
import Button from "@/components/common/Button";
import Input from "@/components/common/Input";
import { errorMessage } from "@/lib/format";
import { isLoopback, QR_MARGIN, qrModules, qrPng } from "@/pages/tool/qrCode";
import { useToolSave } from "@/pages/tool/useToolSave";

// QR にできる長さの上限（QR の決まりで、日本語なら 800 文字ほどまで入る。読み取りやすさのため短めにする）
const MAX_LENGTH = 1000;

const NO_MOBILE =
  "スマホ用の画面は、共有サーバーで使っているときに出ます。共有サーバーにつなぐか、設定の「この PC の公開」で公開すると、スマホから使えます";

// スマホで開く（QR。FN1007）。スマホ用の画面（FN1201）の URL を QR コードにして、スマホのカメラで読んで開けるようにする。
// 好きな文字・URL も QR にできる。画面の中だけで作り、どこにも送らない
export default function QrTool() {
  const { user, showMessage } = useApp();
  const desktop = useDesktop();
  const mobileUrls = useMemo(() => {
    if (desktop) {
      if (desktop.place.local) {
        const { host } = desktop.status;
        return host.shared && host.published ? host.urls.map((url) => `${url.replace(/\/+$/, "")}/m/`) : [];
      }
      return [`${desktop.place.url.replace(/\/+$/, "")}/m/`];
    }
    if (user?.mode === "local") {
      return [];
    }
    return [`${(getBaseUrl() || window.location.origin).replace(/\/+$/, "")}/m/`];
  }, [desktop, user?.mode]);

  // "mobile" ならスマホ用の画面の URL、"text" なら入れた文字
  const [source, setSource] = useState<"mobile" | "text">("mobile");
  const [urlIndex, setUrlIndex] = useState(0);
  const [text, setText] = useState("");
  const { toFolder, toPc, dialogs, notice } = useToolSave();
  const value = source === "mobile" ? (mobileUrls[urlIndex] ?? "") : text.trim();

  const modules = useMemo(() => {
    if (!value || value.length > MAX_LENGTH) {
      return null;
    }
    try {
      return qrModules(value);
    } catch {
      return null;
    }
  }, [value]);

  // 画像（PNG）にして保存する（基本は Folder。PC にも保存できる）
  const save = async (target: "folder" | "pc") => {
    if (!modules) {
      return;
    }
    try {
      const blob = await qrPng(modules);
      if (target === "folder") {
        await toFolder("QR.png", blob);
      } else if (await toPc("QR.png", blob)) {
        showMessage("info", "QR コードの画像を保存しました");
      }
    } catch (error) {
      showMessage("error", errorMessage(error, "画像を保存できませんでした"));
    }
  };

  const size = modules ? modules.length + QR_MARGIN * 2 : 0;

  return (
    <div className="flex flex-col gap-5">
      {dialogs}
      <div role="radiogroup" aria-label="QR にするもの" className="flex flex-wrap gap-1.5">
        {(
          [
            ["mobile", "スマホ用の画面"],
            ["text", "好きな文字・URL"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={source === id}
            onClick={() => setSource(id)}
            className={twMerge(
              "rounded-full border px-3 py-1 text-sm transition outline-none focus-visible:ring-4 focus-visible:ring-ring/20",
              source === id ? "border-brand bg-brand/10 text-brand" : "border-border hover:bg-accent",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {source === "mobile" ? (
        mobileUrls.length === 0 ? (
          <p className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">{NO_MOBILE}</p>
        ) : (
          <div className="flex flex-col gap-2 text-sm">
            <p className="text-muted-foreground">
              スマホのカメラで読むと、スマホのブラウザでスマホ用の画面（タスク・予定・Wiki と Note を読む・メモ・検索）が開きます。会社の
              Wi-Fi か VPN につないだスマホで読んでください
            </p>
            {mobileUrls.length > 1 && (
              <select
                aria-label="URL"
                value={urlIndex}
                onChange={(event) => setUrlIndex(Number(event.target.value))}
                className="h-9 w-fit rounded-md border border-input bg-background px-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
              >
                {mobileUrls.map((url, index) => (
                  <option key={url} value={index}>
                    {url}
                  </option>
                ))}
              </select>
            )}
            {isLoopback(value) && (
              <p className="flex items-center gap-1.5 text-warning">
                <TriangleAlert size={15} />
                この URL はこの PC の中だけの名前なので、スマホからは開けません。PC の名前か IP アドレスの URL でつないでください
              </p>
            )}
          </div>
        )
      ) : (
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          QR にする文字・URL
          <Input
            value={text}
            maxLength={MAX_LENGTH}
            onChange={(event) => setText(event.target.value)}
            placeholder="例: https://example.com/ や、伝えたい文"
          />
        </label>
      )}

      {modules && (
        <div className="flex flex-col items-start gap-3">
          <svg
            role="img"
            aria-label={`QR コード: ${value}`}
            viewBox={`0 0 ${size} ${size}`}
            shapeRendering="crispEdges"
            className="size-56 rounded-lg border border-border bg-white"
          >
            {modules.flatMap((row, y) =>
              row.map((dark, x) =>
                dark ? <rect key={`${x}-${y}`} x={x + QR_MARGIN} y={y + QR_MARGIN} width={1} height={1} fill="#000" /> : null,
              ),
            )}
          </svg>
          <p className="flex max-w-full items-center gap-1.5 text-xs break-all text-muted-foreground">
            <Smartphone size={14} className="shrink-0" />
            {value}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => void save("folder")}>
              <FolderInput size={14} />
              画像（PNG）で Folder に保存
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void save("pc")}>
              <Download size={14} />
              PC に保存
            </Button>
          </div>
          {notice}
        </div>
      )}
    </div>
  );
}

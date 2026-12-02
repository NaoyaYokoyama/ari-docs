import { BellRing, FileStack, NotebookPen, Timer } from "lucide-react";
import { useSearchParams } from "react-router-dom";

import { usePageTitle } from "@/app/tabs";
import PageSidebar from "@/components/common/PageSidebar";
import SidebarItem from "@/components/common/SidebarItem";
import ChimeTool from "@/pages/tool/ChimeTool";
import MinutesTool from "@/pages/tool/MinutesTool";
import PdfTool from "@/pages/tool/PdfTool";
import PomodoroTool from "@/pages/tool/PomodoroTool";

// Tool（FN1001・FN1003〜FN1006）。便利な道具をまとめて置く場所（Microsoft の PowerToys のように）。
// 道具を足すときは TOOLS に足し、画面を作る。開いている道具は URL の ?tool=
const TOOLS = [
  {
    id: "pomodoro",
    label: "ポモドーロタイマー",
    icon: Timer,
    description: "集中と休憩を交互に計ります（はじめは 25 分と 5 分）。時間が来たら画面の右下に知らせます",
  },
  {
    id: "minutes",
    label: "議事録",
    icon: NotebookPen,
    description: "決まったこと・やることを書いて Note か Wiki に残します。やることはそのまま自分のタスクにできます",
  },
  {
    id: "pdf",
    label: "PDF をまとめる",
    icon: FileStack,
    description: "PDF を合わせる・ページを抜き出す・回す。サーバーや外のサイトには送りません",
  },
  {
    id: "chime",
    label: "時報",
    icon: BellRing,
    description: "決めた時刻に、画面の右下へ知らせます。音を鳴らすかは時刻ごとに選べます",
  },
] as const;

type ToolId = (typeof TOOLS)[number]["id"];

export default function Tool() {
  const [params, setParams] = useSearchParams();
  const current: ToolId = TOOLS.find((tool) => tool.id === params.get("tool"))?.id ?? "pomodoro";
  const tool = TOOLS.find((item) => item.id === current) ?? TOOLS[0];
  usePageTitle(tool.label);

  return (
    <div className="flex h-full min-h-0 overflow-hidden">
      <PageSidebar title="Tool" aria-label="道具">
        <div className="flex flex-col gap-0.5">
          {TOOLS.map((item) => (
            <SidebarItem
              key={item.id}
              label={item.label}
              icon={item.icon}
              selected={item.id === current}
              onClick={() => setParams({ tool: item.id }, { replace: true })}
            />
          ))}
        </div>
      </PageSidebar>
      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-6 py-6">
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <tool.icon size={20} className="text-brand" />
            {tool.label}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{tool.description}</p>
          <div className="mt-6">{current === "pomodoro" ? <PomodoroTool /> : current === "pdf" ? <PdfTool /> : current === "minutes" ? <MinutesTool /> : <ChimeTool />}</div>
        </div>
      </main>
    </div>
  );
}

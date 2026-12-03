import { GitBranch, Lightbulb, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { twMerge } from "tailwind-merge";

import Button from "@/components/common/Button";
import Dialog from "@/components/common/Dialog";
import Mermaid from "@/components/common/Mermaid";
import { type DiagramKind, DIAGRAMS } from "@/pages/content/markdown/commands";
import { COMMON_TIPS, DIAGRAM_GUIDES } from "@/pages/content/markdown/diagramGuide";

type Props = {
  open: boolean;
  onClose: () => void;
  // 例を本文に入れる（null なら入れられない。見るだけ）
  onInsert: ((code: string) => void) | null;
};

const KINDS = Object.keys(DIAGRAMS) as DiagramKind[];

// 図（mermaid）の書き方の手引き（FN0404-BR12）。左で図の種類を選ぶと、よく使う書き方・例・図になった見本・つまずきやすい所を出す。
// 例は書き換えて試せ、「この例を入れる」で本文に入れる。アプリの中だけで見られる（ネットにはつながない）
export default function DiagramGuideDialog({ open, onClose, onInsert }: Props) {
  const [kind, setKind] = useState<DiagramKind>("flowchart");
  const [code, setCode] = useState(DIAGRAM_GUIDES.flowchart.example);
  const guide = DIAGRAM_GUIDES[kind];

  useEffect(() => {
    setCode(DIAGRAM_GUIDES[kind].example);
  }, [kind]);

  return (
    <Dialog
      open={open}
      title="図の書き方"
      description="図は文字で書きます（mermaid という書き方）。種類を選ぶと、よく使う書き方と例が出ます。例は書き換えて試せます"
      onClose={onClose}
      className="max-w-5xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            閉じる
          </Button>
          {onInsert && (
            <Button
              onClick={() => {
                onInsert(code);
                onClose();
              }}
            >
              <GitBranch size={16} />
              この例を入れる
            </Button>
          )}
        </>
      }
    >
      <div className="flex max-h-[70vh] flex-col gap-4 md:flex-row">
        <nav aria-label="図の種類" className="flex shrink-0 gap-1 overflow-x-auto md:w-44 md:flex-col md:overflow-visible">
          {KINDS.map((item) => (
            <button
              key={item}
              type="button"
              aria-current={item === kind ? "true" : undefined}
              onClick={() => setKind(item)}
              className={twMerge(
                "shrink-0 rounded-md px-3 py-2 text-left text-sm hover:bg-accent",
                item === kind && "bg-accent font-medium",
              )}
            >
              {DIAGRAMS[item].label}
              <span className="hidden text-xs text-muted-foreground md:block">{DIAGRAMS[item].hint}</span>
            </button>
          ))}
        </nav>

        <div className="min-w-0 flex-1 space-y-4 overflow-y-auto pr-1 text-sm">
          <p>{guide.use}</p>

          <table aria-label="よく使う書き方" className="w-full border-collapse text-[0.8125rem]">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="py-1 pr-3 font-medium">書き方</th>
                <th className="py-1 font-medium">意味</th>
              </tr>
            </thead>
            <tbody>
              {guide.syntax.map(([syntax, meaning]) => (
                <tr key={syntax} className="border-b border-border/60 align-top">
                  <td className="py-1.5 pr-3">
                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono whitespace-pre-wrap">{syntax}</code>
                  </td>
                  <td className="py-1.5">{meaning}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="grid gap-3 lg:grid-cols-2">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>書いた例（書き換えて試せます）</span>
                {code !== guide.example && (
                  <Button variant="ghost" size="sm" onClick={() => setCode(guide.example)}>
                    <RotateCcw size={13} />
                    例に戻す
                  </Button>
                )}
              </div>
              <textarea
                aria-label="図の例"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                spellCheck={false}
                rows={12}
                className="w-full resize-y rounded-md border border-input bg-background px-3 py-2 font-mono text-[0.8125rem] outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-xs text-muted-foreground">図になった見本</span>
              <div aria-label="図の見本" className="overflow-auto rounded-md border border-border bg-background px-2">
                {open && <Mermaid chart={code} />}
              </div>
            </div>
          </div>

          <section aria-label="つまずきやすい所" className="rounded-md border border-border bg-muted/40 px-3 py-2">
            <h3 className="mb-1 flex items-center gap-1.5 text-xs font-medium">
              <Lightbulb size={14} className="text-brand" />
              つまずきやすい所
            </h3>
            <ul className="list-disc space-y-1 pl-5 text-[0.8125rem]">
              {[...guide.tips, ...COMMON_TIPS].map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </Dialog>
  );
}

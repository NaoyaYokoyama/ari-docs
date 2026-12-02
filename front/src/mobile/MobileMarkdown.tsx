import MDEditor from "@uiw/react-md-editor";
import type { ComponentProps } from "react";
import { useNavigate } from "react-router-dom";
import remarkBreaks from "remark-breaks";

import { MermaidPre } from "@/components/common/Mermaid";
import { ARI_LINK_PREFIX, parseAriLink } from "@/lib/ariLink";
import { safeRehypePlugins } from "@/lib/safeMarkdown";
import { useMobileToast } from "@/mobile/mobileToast";
import { ContentImage, urlTransform } from "@/pages/content/ContentMarkdown";

type LinkProps = ComponentProps<"a"> & { node?: unknown };

// 本文のリンク。Wiki・Note はこの画面で開き、ファイル・フォルダは PC で開いてもらう。ほかのサイトは別のタブで開く
function MobileLink({ href, children, ...props }: LinkProps) {
  const navigate = useNavigate();
  const showMessage = useMobileToast();
  const rest = { ...props };
  delete rest.node;
  if (href?.toLowerCase().startsWith(ARI_LINK_PREFIX)) {
    const link = parseAriLink(href);
    return (
      <a
        {...rest}
        href="#"
        onClick={(event) => {
          event.preventDefault();
          if (link && (link.kind === "wiki" || link.kind === "note")) {
            navigate(`/read/${link.kind}/${link.id}`);
          } else {
            showMessage("info", "ファイル・フォルダ・表のページは PC の ari-works で開いてください");
          }
        }}
      >
        {children}
      </a>
    );
  }
  if (href?.startsWith("#")) {
    return (
      <a {...rest} href={href}>
        {children}
      </a>
    );
  }
  return (
    <a {...rest} href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

// スマホ用の画面の本文の表示（FN1201-BR06）。PC と同じく、書かれた HTML は安全なものだけにする
export default function MobileMarkdown({ source }: { source: string }) {
  const dark = document.documentElement.classList.contains("dark");
  return (
    // 見出しのリンクの印（PC で指を置いたときに出るもの）は、スマホでは左にはみ出るので出さない
    <div data-color-mode={dark ? "dark" : "light"} className="[&_.anchor]:hidden">
      <MDEditor.Markdown
        source={source}
        remarkPlugins={[remarkBreaks]}
        rehypePlugins={[...safeRehypePlugins]}
        components={{ img: ContentImage, a: MobileLink, pre: MermaidPre }}
        urlTransform={urlTransform}
        style={{ background: "transparent", fontSize: 15 }}
      />
    </div>
  );
}

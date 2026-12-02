import { lazy, Suspense } from "react";

import Spinner from "@/components/common/Spinner";

// 本文の表示の部品は大きいので、読むときに読み込む（最初に開く画面を軽くする）
const MobileMarkdown = lazy(() => import("@/mobile/MobileMarkdown"));

export function LazyMarkdown({ source }: { source: string }) {
  return (
    <Suspense fallback={<Spinner />}>
      <MobileMarkdown source={source} />
    </Suspense>
  );
}

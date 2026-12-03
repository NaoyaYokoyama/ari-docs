import { twMerge } from "tailwind-merge";

import { SEARCH_AREAS, type SearchArea } from "@/lib/searchArea";

type Props = {
  value: SearchArea;
  onChange: (value: SearchArea) => void;
};

// 検索で探す場所の切り替え（すべて・Folder・Wiki・Note。FN0201-BR09）。押すとその場所だけで探し直す
export default function SearchAreaTabs({ value, onChange }: Props) {
  return (
    <div role="group" aria-label="探す場所" className="flex flex-wrap items-center gap-1.5">
      {SEARCH_AREAS.map((area) => (
        <button
          key={area.value}
          type="button"
          aria-pressed={value === area.value}
          onClick={() => onChange(area.value)}
          className={twMerge(
            "h-8 rounded-full border border-border px-4 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
            value === area.value && "border-brand bg-brand/10 font-medium text-brand hover:bg-brand/15",
          )}
        >
          {area.label}
        </button>
      ))}
    </div>
  );
}

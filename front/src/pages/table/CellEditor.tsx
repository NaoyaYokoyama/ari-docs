import { useEffect, useState } from "react";
import { twMerge } from "tailwind-merge";

import { optionColor } from "@/pages/table/sheetValues";
import type { SheetColumn } from "@/types/sheet";

type Value = string | number | boolean | undefined;

type Props = {
  column: SheetColumn;
  value: Value;
  // 変えた値（null は空にする）
  onChange: (value: string | number | boolean | null) => void;
  // 表のセル（枠なし）か、行の画面の欄（枠あり）か
  variant?: "cell" | "field";
};

const CELL = "h-9 w-full min-w-0 bg-transparent px-2 text-sm outline-none focus:bg-accent/60";
const FIELD =
  "h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/20";

// 表のページ（FN1101）の 1 つの値の入力。文字・数・人は離れたとき（Enter）に、日付・選択・チェックは選んだときに変える
export default function CellEditor({ column, value, onChange, variant = "cell" }: Props) {
  const base = variant === "cell" ? CELL : FIELD;
  const label = column.name;

  if (column.type === "check") {
    return (
      <span className={twMerge("flex h-9 items-center", variant === "cell" ? "justify-center" : "")}>
        <input
          type="checkbox"
          checked={value === true}
          onChange={(event) => onChange(event.target.checked)}
          aria-label={label}
          className="size-4 accent-brand"
        />
      </span>
    );
  }
  if (column.type === "select") {
    const text = typeof value === "string" ? value : "";
    return (
      <select
        value={text}
        onChange={(event) => onChange(event.target.value || null)}
        aria-label={label}
        className={twMerge(base, "cursor-pointer appearance-none", text && variant === "cell" && optionColor(column, text), text && variant === "cell" && "rounded-md")}
      >
        <option value="">（なし）</option>
        {column.options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  }
  if (column.type === "date") {
    return (
      <input
        type="date"
        value={typeof value === "string" ? value : ""}
        onChange={(event) => onChange(event.target.value || null)}
        aria-label={label}
        className={base}
      />
    );
  }
  return <TextEditor column={column} value={value} onChange={onChange} className={base} />;
}

// 文字・数・人。打っている間は手元だけで変え、離れたとき・Enter で変える
function TextEditor({
  column,
  value,
  onChange,
  className,
}: {
  column: SheetColumn;
  value: Value;
  onChange: Props["onChange"];
  className: string;
}) {
  const initial = value === undefined ? "" : String(value);
  const [text, setText] = useState(initial);
  useEffect(() => setText(initial), [initial]);

  const commit = () => {
    if (text === initial) {
      return;
    }
    if (column.type === "number") {
      const number = Number(text.replace(/[,，\s]/g, ""));
      if (text.trim() === "") {
        onChange(null);
      } else if (Number.isFinite(number)) {
        onChange(number);
      } else {
        setText(initial);
      }
      return;
    }
    onChange(text.trim() || null);
  };

  return (
    <input
      value={text}
      inputMode={column.type === "number" ? "decimal" : undefined}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          setText(initial);
        }
      }}
      aria-label={column.name}
      className={twMerge(className, column.type === "number" && "text-right tabular-nums")}
    />
  );
}

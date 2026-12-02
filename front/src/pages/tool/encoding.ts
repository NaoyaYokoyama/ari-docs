// 文字コードを調べる（FN1009）。ファイルのバイト列から文字コードと改行を判定する。
// 画面の中（TextDecoder）だけで行い、どこにも送らない。DOM に頼らないので Node でも試せる

export type EncodingId =
  | "utf-8-bom"
  | "utf-8"
  | "utf-16le"
  | "utf-16be"
  | "shift_jis"
  | "euc-jp"
  | "iso-2022-jp"
  | "ascii"
  | "empty"
  | "binary";

export const ENCODING_LABELS: Record<EncodingId, string> = {
  "utf-8-bom": "UTF-8（BOM あり）",
  "utf-8": "UTF-8（BOM なし）",
  "utf-16le": "UTF-16 LE（BOM あり）",
  "utf-16be": "UTF-16 BE（BOM あり）",
  shift_jis: "Shift_JIS",
  "euc-jp": "EUC-JP",
  "iso-2022-jp": "ISO-2022-JP（JIS）",
  ascii: "ASCII だけ（UTF-8 でも Shift_JIS でも同じ）",
  empty: "空のファイル",
  binary: "判定できない（文字のファイルではない）",
};

// 手で選び直せる読み方（TextDecoder の名前）
export const DECODERS: { id: string; label: string }[] = [
  { id: "utf-8", label: "UTF-8" },
  { id: "shift_jis", label: "Shift_JIS" },
  { id: "euc-jp", label: "EUC-JP" },
  { id: "iso-2022-jp", label: "ISO-2022-JP（JIS）" },
  { id: "utf-16le", label: "UTF-16 LE" },
  { id: "utf-16be", label: "UTF-16 BE" },
];

// 判定した文字コードで読むときの TextDecoder の名前（読めないものは null）
export function decoderOf(encoding: EncodingId): string | null {
  switch (encoding) {
    case "utf-8-bom":
    case "utf-8":
    case "ascii":
    case "empty":
      return "utf-8";
    case "binary":
      return null;
    default:
      return encoding;
  }
}

export type Newline = "CRLF" | "LF" | "CR" | "混在" | "なし";

// 判定に使う先頭の大きさ（大きいファイルも速く調べるため）
export const SAMPLE_BYTES = 1024 * 1024;

// 判定に使えるか（fatal で読み切れるか）。truncated なら終わりの欠けた文字は見ない
function decodes(bytes: Uint8Array, label: string, truncated: boolean) {
  try {
    return new TextDecoder(label, { fatal: true }).decode(bytes, { stream: truncated });
  } catch {
    return null;
  }
}

// 日本語の文としてありそうな文字の多さ（Shift_JIS と EUC-JP の両方で読めたときに比べる）。
// ひらがな・カタカナ・よく使う漢字・全角の記号は多いほど、半角カナ・まれな文字は少ないほどよい
function japaneseScore(text: string) {
  let score = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if ((code >= 0x3041 && code <= 0x3096) || (code >= 0x30a1 && code <= 0x30fa) || code === 0x30fc) {
      score += 2;
    } else if (code >= 0x4e00 && code <= 0x9fff) {
      score += 1;
    } else if (code >= 0x3000 && code <= 0x303f) {
      score += 1;
    } else if (code >= 0xff61 && code <= 0xff9f) {
      score -= 1;
    } else if (code >= 0x80 && code < 0x3000) {
      score -= 2;
    }
  }
  return score;
}

// 判定の順番（FN1009-BR02）: BOM → 空 → NUL があればバイナリ → 0x80 以上が無ければ ISO-2022-JP（ESC があれば）か ASCII
// → UTF-8 → Shift_JIS と EUC-JP（両方読めれば日本語らしいほう。同じなら Shift_JIS）→ バイナリ
export function detectEncoding(bytes: Uint8Array, truncated = false): EncodingId {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return "utf-8-bom";
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return "utf-16le";
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return "utf-16be";
  }
  if (bytes.length === 0) {
    return "empty";
  }
  if (bytes.includes(0)) {
    return "binary";
  }
  if (bytes.every((byte) => byte < 0x80)) {
    // ESC $ B・ESC $ @・ESC ( J（ISO-2022-JP の切り替え）
    for (let i = 0; i + 2 < bytes.length; i += 1) {
      if (bytes[i] === 0x1b && ((bytes[i + 1] === 0x24 && (bytes[i + 2] === 0x42 || bytes[i + 2] === 0x40)) || (bytes[i + 1] === 0x28 && bytes[i + 2] === 0x4a))) {
        return "iso-2022-jp";
      }
    }
    return "ascii";
  }
  if (decodes(bytes, "utf-8", truncated) !== null) {
    return "utf-8";
  }
  const sjis = decodes(bytes, "shift_jis", truncated);
  const euc = decodes(bytes, "euc-jp", truncated);
  if (sjis !== null && euc !== null) {
    return japaneseScore(euc) > japaneseScore(sjis) ? "euc-jp" : "shift_jis";
  }
  if (sjis !== null) {
    return "shift_jis";
  }
  if (euc !== null) {
    return "euc-jp";
  }
  return "binary";
}

// 改行の種類（読んだ文字で数える）
export function detectNewline(text: string): Newline {
  let crlf = 0;
  let lf = 0;
  let cr = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "\r") {
      if (text[i + 1] === "\n") {
        crlf += 1;
        i += 1;
      } else {
        cr += 1;
      }
    } else if (text[i] === "\n") {
      lf += 1;
    }
  }
  const kinds = [crlf > 0, lf > 0, cr > 0].filter(Boolean).length;
  if (kinds === 0) {
    return "なし";
  }
  if (kinds > 1) {
    return "混在";
  }
  return crlf > 0 ? "CRLF" : lf > 0 ? "LF" : "CR";
}

// 読む（読めない文字は �）。先頭の BOM は外す
export function decodeText(bytes: Uint8Array, decoder: string, truncated = false) {
  const text = new TextDecoder(decoder).decode(bytes, { stream: truncated });
  return text.startsWith("﻿") ? text.slice(1) : text;
}

// UTF-8（BOM 付き）のバイト列にする（Excel で開いても文字化けしない CSV にするため）
export function toUtf8WithBom(text: string) {
  const body = new TextEncoder().encode(text);
  const out = new Uint8Array(body.length + 3);
  out.set([0xef, 0xbb, 0xbf]);
  out.set(body, 3);
  return out;
}

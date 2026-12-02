import { postBinary } from "@/api/client";

// 文字を読み取る（FN1008）。画像か PDF のデータをそのまま送り、読み取った文字を受け取る
export function scanText(file: Blob, name: string) {
  return postBinary<{ text: string }>(`/api/tools/scan?name=${encodeURIComponent(name)}`, file);
}

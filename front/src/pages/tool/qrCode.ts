import qrcode from "qrcode-generator";

// QR コードの黒い点の並び（FN1007）。日本語も読めるように UTF-8 のバイト列にして入れる
// （qrcode-generator の既定は 1 文字 1 バイトのため）
export function qrModules(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  const qr = qrcode(0, "M");
  qr.addData(binary, "Byte");
  qr.make();
  const count = qr.getModuleCount();
  return Array.from({ length: count }, (_, row) => Array.from({ length: count }, (_, col) => qr.isDark(row, col)));
}

// 周りの白い余白（QR の決まりでは 4 マス）
export const QR_MARGIN = 4;

// PNG にする（保存用。1 マスを cell 画素で描く）
export function qrPng(modules: boolean[][], cell = 10): Promise<Blob> {
  const size = (modules.length + QR_MARGIN * 2) * cell;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) {
    return Promise.reject(new Error("画像を作れませんでした"));
  }
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, size, size);
  context.fillStyle = "#000000";
  modules.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) {
        context.fillRect((x + QR_MARGIN) * cell, (y + QR_MARGIN) * cell, cell, cell);
      }
    }),
  );
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("画像を作れませんでした"))), "image/png"),
  );
}

// スマホからは開けない場所（この PC の中だけの名前）
export function isLoopback(url: string) {
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
    return host === "localhost" || host === "::1" || host.startsWith("127.");
  } catch {
    return false;
  }
}

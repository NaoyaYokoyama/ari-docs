import { createContext, useContext } from "react";

// スマホ用の画面の知らせ（下に少しの間だけ出す）
export type ShowMessage = (type: "info" | "error", message: string) => void;

export const MobileToastContext = createContext<ShowMessage>(() => {});

export function useMobileToast() {
  return useContext(MobileToastContext);
}

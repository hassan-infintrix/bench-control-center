import * as React from "react";

export type DialogKey = "addBench" | "createBench" | "createSite" | "getApp" | "installApp" | "palette";
interface Ctx { open: DialogKey | null; params: Record<string, unknown>; show: (k: DialogKey, params?: Record<string, unknown>) => void; close: () => void }
const C = React.createContext<Ctx | null>(null);

export function DialogsProvider({ children }: { children: React.ReactNode }) {
  const [state, set] = React.useState<{ open: DialogKey | null; params: Record<string, unknown> }>({ open: null, params: {} });
  const value = React.useMemo<Ctx>(() => ({
    ...state, show: (k, params = {}) => set({ open: k, params }), close: () => set({ open: null, params: {} }),
  }), [state]);
  return <C.Provider value={value}>{children}</C.Provider>;
}
export function useDialogs() {
  const v = React.useContext(C);
  if (!v) throw new Error("DialogsProvider missing");
  return v;
}

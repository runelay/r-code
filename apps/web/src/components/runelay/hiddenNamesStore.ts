import { create } from "zustand";
import { persist } from "zustand/middleware";

interface HiddenNames {
  readonly hidden: boolean;
}

export const useHiddenNamesStore = create<HiddenNames>()(
  persist((): HiddenNames => ({ hidden: false }), {
    name: "rbots:runelay-hidden-names:v1",
    version: 1,
  }),
);

export function toggleHiddenNames() {
  useHiddenNamesStore.setState(({ hidden }) => ({ hidden: !hidden }));
}

export function maskName(name: string): string {
  return "•".repeat(Math.min(Math.max(name.length, 6), 16));
}

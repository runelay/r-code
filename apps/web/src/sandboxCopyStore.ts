import { scopedProjectKey } from "@t3tools/client-runtime/environment";
import type { ScopedProjectRef } from "@t3tools/contracts";
import { create } from "zustand";
import { persist } from "zustand/middleware";

interface SandboxCopyStoreState {
  /** The project each sandbox copy came from, by the copy's key. Git remotes cannot always tell. */
  readonly originals: Readonly<Record<string, string>>;
  readonly remember: (copy: ScopedProjectRef, original: ScopedProjectRef) => void;
}

export const useSandboxCopyStore = create<SandboxCopyStoreState>()(
  persist(
    (set) => ({
      originals: {},
      remember: (copy, original) =>
        set(({ originals }) => ({
          originals: { ...originals, [scopedProjectKey(copy)]: scopedProjectKey(original) },
        })),
    }),
    { name: "t3code:sandbox-copies:v1" },
  ),
);

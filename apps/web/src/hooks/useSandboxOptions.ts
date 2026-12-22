import { sandboxSizeOf } from "@t3tools/client-runtime/connection";
import {
  type EnvironmentId,
  resolveEnvironmentMachineKind,
  type SandboxSize,
} from "@t3tools/contracts";

import type { EnvironmentOption } from "../components/BranchToolbar.logic";
import { useEnvironments, usePrimaryEnvironmentId } from "../state/environments";
import type { AddProjectTarget } from "./useAddProjectTargets";

export interface SandboxOption {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly size: SandboxSize | null;
  /**
   * `needs-copy` and `needs-clone`: connected, but the project has to get there first, from this
   * computer or from its git remote.
   */
  readonly state: "ready" | "needs-copy" | "needs-clone" | "unavailable" | "offline";
}

export function useSandboxOptions(
  projectEnvironmentId: EnvironmentId,
  projectEnvironments: readonly EnvironmentOption[] | undefined,
  addTargets: readonly AddProjectTarget[],
): readonly SandboxOption[] {
  const { environments } = useEnvironments();
  const isLocalProject = usePrimaryEnvironmentId() === projectEnvironmentId;
  const withProject = new Set(projectEnvironments?.map((option) => option.environmentId));
  const canAdd = new Set(addTargets.map((target) => target.environmentId));
  return environments.flatMap((environment): SandboxOption[] => {
    const { environmentId, label } = environment;
    const size = sandboxSizeOf(environment.entry);
    if (size === null && resolveEnvironmentMachineKind(environment.serverConfig) !== "sandbox") {
      return [];
    }
    const connected =
      environment.connection.phase === "connected" && environment.serverConfig !== null;
    return [
      {
        environmentId,
        label,
        size,
        state: !connected
          ? "offline"
          : withProject.has(environmentId)
            ? "ready"
            : isLocalProject &&
                environment.serverConfig?.environment.capabilities.sandboxProjectCopies === true
              ? "needs-copy"
              : canAdd.has(environmentId)
                ? "needs-clone"
                : "unavailable",
      },
    ];
  });
}

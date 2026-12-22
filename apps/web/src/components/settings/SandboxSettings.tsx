import { resolveEnvironmentMachineKind } from "@t3tools/contracts";
import { BoxIcon, PlusIcon } from "lucide-react";
import { T, useGT, useMessages } from "gt-react";

import type { EnvironmentPresentation } from "~/state/environments";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { savedBackendStatus } from "./SavedEnvironmentRows";
import { SettingsRow, SettingsSection } from "./settingsLayout";

export function SandboxSettings({
  environments,
  onConnect,
}: {
  readonly environments: readonly EnvironmentPresentation[];
  readonly onConnect: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const sandboxes = environments.filter(
    (environment) => resolveEnvironmentMachineKind(environment.serverConfig) === "sandbox",
  );

  return (
    <SettingsSection
      id="sandbox"
      title={gt`Sandbox`}
      headerAction={
        <Button size="xs" variant="ghost-muted" onClick={onConnect}>
          <PlusIcon className="size-3" />
          <T>Connect a sandbox</T>
        </Button>
      }
    >
      {sandboxes.length === 0 ? (
        <SettingsRow
          title={
            <span className="flex items-center gap-2">
              <BoxIcon aria-hidden className="size-4 text-muted-foreground" />
              <T>No sandbox connected</T>
            </span>
          }
          description={gt`Keep using r/code on this computer and run the agents isolated, on a Mac, PC or server of yours.`}
        />
      ) : (
        sandboxes.map((environment) => {
          const status = savedBackendStatus(environment, m);
          return (
            <SettingsRow
              key={environment.environmentId}
              title={
                <span className="flex items-center gap-2">
                  <BoxIcon aria-hidden className="size-4 text-muted-foreground" />
                  {environment.label}
                </span>
              }
              description={environment.displayUrl}
              control={
                <span
                  className={cn(
                    "text-xs",
                    status.tone === "error" ? "text-destructive" : "text-muted-foreground",
                  )}
                >
                  {status.text}
                </span>
              }
            />
          );
        })
      )}
    </SettingsSection>
  );
}

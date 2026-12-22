import { sandboxSizeOf } from "@t3tools/client-runtime/connection";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import { resolveEnvironmentMachineKind, type SandboxLoanStatus } from "@t3tools/contracts";
import { BoxIcon, PlusIcon } from "lucide-react";
import { T, useGT, useMessages } from "gt-react";

import type { EnvironmentPresentation } from "~/state/environments";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { savedBackendStatus } from "./SavedEnvironmentRows";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSandboxLending } from "./useSandboxLending";

export function SandboxSettings({
  environments,
  onConnect,
}: {
  readonly environments: readonly EnvironmentPresentation[];
  readonly onConnect: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const lending = useSandboxLending();
  const sandboxes = environments.filter(
    (environment) =>
      sandboxSizeOf(environment.entry) !== null ||
      resolveEnvironmentMachineKind(environment.serverConfig) === "sandbox",
  );

  const loanText = (status: SandboxLoanStatus) => {
    switch (status) {
      case "sending":
        return gt`Sending access…`;
      case "active":
        return gt`Your logins stay on this computer. The sandbox gets temporary access, renewed while r/code is open.`;
      case "signed-out":
        return gt`An account on this computer needs you to sign in again.`;
      case "unreachable":
        return gt`The sandbox is not answering. r/code keeps trying.`;
      case "refused":
        return gt`The sandbox refused the access. Turn this off and on again.`;
    }
  };

  return (
    <SettingsSection
      id="sandbox"
      title={gt`Sandbox`}
      headerAction={
        <Button size="xs" variant="ghost-muted" onClick={onConnect}>
          <PlusIcon className="size-3" />
          <T>Create a sandbox</T>
        </Button>
      }
    >
      {sandboxes.length === 0 ? (
        <SettingsRow
          title={
            <span className="flex items-center gap-2">
              <BoxIcon aria-hidden className="size-4 text-muted-foreground" />
              <T>No sandbox yet</T>
            </span>
          }
          description={gt`Keep using r/code on this computer and run the agents isolated, on a server of yours with Docker.`}
        />
      ) : (
        sandboxes.flatMap((environment) => {
          const { environmentId, displayUrl } = environment;
          const size = sandboxSizeOf(environment.entry);
          const status = savedBackendStatus(environment, m);
          const loan = lending.loanOf(environmentId);
          const busy = lending.busy === environmentId;
          const rows = [
            <SettingsRow
              key={environmentId}
              title={
                <span className="flex items-center gap-2">
                  <BoxIcon aria-hidden className="size-4 text-muted-foreground" />
                  {environment.label}
                </span>
              }
              description={
                size === null
                  ? displayUrl
                  : [
                      gt`${{ cpus: size.cpus }} vCPU · ${{ memory: size.memoryMb / 1024 }} GB`,
                      displayUrl,
                    ]
                      .filter(Boolean)
                      .join(" · ")
              }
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
            />,
          ];
          if (loan === undefined && !lending.available) return rows;
          rows.push(
            <SettingsRow
              key={`${environmentId}:accounts`}
              title={gt`Use this computer's accounts`}
              description={
                busy
                  ? loanText("sending")
                  : loan
                    ? loanText(loan.status)
                    : gt`The sandbox's agents use the Claude, Codex and runelay accounts connected here.`
              }
              control={
                <div className="flex items-center gap-2">
                  {loan?.claudeInstanceId && lending.claudeAccounts.length > 1 ? (
                    <Select
                      value={loan.claudeInstanceId}
                      disabled={busy}
                      onValueChange={(instanceId) => {
                        if (instanceId && instanceId !== loan.claudeInstanceId) {
                          void lending.start(environmentId, { claudeInstanceId: instanceId });
                        }
                      }}
                    >
                      <SelectTrigger size="compact" aria-label={gt`Claude account`}>
                        <SelectValue>
                          {(instanceId: string) => {
                            const account = lending.claudeAccounts.find(
                              (entry) => entry.instanceId === instanceId,
                            );
                            return account ? resolveProviderInstanceDisplayName(account) : "Claude";
                          }}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent alignItemWithTrigger={false} matchTriggerWidth={false}>
                        {lending.claudeAccounts.map((account) => (
                          <SelectItem key={account.instanceId} value={account.instanceId}>
                            {resolveProviderInstanceDisplayName(account)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : null}
                  <Switch
                    checked={busy ? loan === undefined : loan !== undefined}
                    disabled={busy}
                    onCheckedChange={(checked) =>
                      void (checked ? lending.start(environmentId) : lending.stop(environmentId))
                    }
                    aria-label={gt`Use this computer's accounts`}
                  />
                </div>
              }
            />,
          );
          if (loan) {
            rows.push(
              <SettingsRow
                key={`${environmentId}:github`}
                title={gt`Use this computer's GitHub`}
                description={gt`The sandbox's agents can read your private repositories and push code. This access does not expire by itself: turning it off removes it from the sandbox.`}
                control={
                  <Switch
                    checked={loan.github}
                    disabled={busy}
                    onCheckedChange={(github) => void lending.start(environmentId, { github })}
                    aria-label={gt`Use this computer's GitHub`}
                  />
                }
              />,
            );
          }
          return rows;
        })
      )}
    </SettingsSection>
  );
}

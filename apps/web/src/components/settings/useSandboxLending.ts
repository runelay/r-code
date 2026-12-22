import {
  type EnvironmentId,
  type ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useState } from "react";

import {
  useEnvironmentProvidersIgnoringCheckedAt,
  usePrimaryEnvironmentId,
} from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { readPreparedConnection } from "~/state/session";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { toastManager } from "../ui/toast";

const GRANT_ATTEMPTS = 20;
const GRANT_RETRY_MS = 1_000;
const NO_PROVIDERS: ReadonlyArray<ServerProvider> = [];

const accountsOf = (providers: ReadonlyArray<ServerProvider>, driver: string) =>
  providers
    .filter(
      (provider) =>
        provider.driver === driver &&
        provider.enabled &&
        provider.auth.status !== "unauthenticated",
    )
    .toSorted(
      (left, right) =>
        Number(right.auth.status === "authenticated") -
        Number(left.auth.status === "authenticated"),
    );

export function useSandboxLending() {
  const gt = useGT();
  const primaryId = usePrimaryEnvironmentId();
  const providersByEnvironment = useEnvironmentProvidersIgnoringCheckedAt();
  const providers =
    (primaryId === null ? undefined : providersByEnvironment.get(primaryId)) ?? NO_PROVIDERS;
  const loans = useEnvironmentQuery(
    primaryId === null
      ? null
      : serverEnvironment.sandboxLendingList({ environmentId: primaryId, input: {} }),
  );
  const grant = useAtomCommand(serverEnvironment.sandboxLendingGrant, { reportFailure: false });
  const save = useAtomCommand(serverEnvironment.sandboxLendingSet, { reportFailure: false });
  const remove = useAtomCommand(serverEnvironment.sandboxLendingRemove, { reportFailure: false });
  const [busy, setBusy] = useState<EnvironmentId | null>(null);
  const claudeAccounts = accountsOf(providers, "claudeAgent");
  const codexAccounts = accountsOf(providers, "codex");

  const requestGrant = async (environmentId: EnvironmentId) => {
    for (let attempt = 1; ; attempt += 1) {
      const result = await grant({ environmentId, input: {} });
      if (result._tag === "Success") return result.value.token;
      if (attempt === GRANT_ATTEMPTS) return null;
      await new Promise((resolve) => setTimeout(resolve, GRANT_RETRY_MS));
    }
  };

  const start = async (
    environmentId: EnvironmentId,
    change: {
      readonly claudeInstanceId?: ProviderInstanceId;
      readonly github?: boolean;
    } = {},
  ) => {
    if (primaryId === null) return;
    const current = loans.data?.loans.find((loan) => loan.environmentId === environmentId);
    setBusy(environmentId);
    const token = await requestGrant(environmentId);
    const url = readPreparedConnection(environmentId)?.httpBaseUrl;
    const result =
      token === null || url === undefined
        ? null
        : await save({
            environmentId: primaryId,
            input: {
              environmentId,
              url,
              token,
              claudeInstanceId:
                change.claudeInstanceId ??
                current?.claudeInstanceId ??
                claudeAccounts[0]?.instanceId ??
                null,
              codexInstanceId: codexAccounts[0]?.instanceId ?? null,
              github: change.github ?? current?.github ?? false,
            },
          });
    setBusy(null);
    loans.refresh();
    if (result?._tag === "Success" && result.value.outcome === "saved") return;
    toastManager.add({
      type: "error",
      title: gt`Could not share this computer's accounts`,
      description:
        result?._tag === "Success" && result.value.outcome === "insecure"
          ? gt`The sandbox needs an HTTPS address to receive them.`
          : gt`Check that the sandbox is connected and up to date.`,
    });
  };

  const stop = async (environmentId: EnvironmentId) => {
    if (primaryId === null) return;
    setBusy(environmentId);
    const result = await remove({ environmentId: primaryId, input: { environmentId } });
    setBusy(null);
    loans.refresh();
    if (result._tag === "Success" && result.value.revoked) return;
    toastManager.add({
      type: result._tag === "Success" ? "warning" : "error",
      title:
        result._tag === "Success"
          ? gt`The sandbox did not answer`
          : gt`Could not stop sharing the accounts`,
      ...(result._tag === "Success"
        ? {
            description: gt`Nothing new is sent. The access it has is removed when it comes back.`,
          }
        : {}),
    });
  };

  return {
    available: primaryId !== null && claudeAccounts.length + codexAccounts.length > 0,
    busy,
    claudeAccounts,
    loanOf: (environmentId: EnvironmentId) =>
      loans.data?.loans.find((loan) => loan.environmentId === environmentId),
    start,
    stop,
  };
}

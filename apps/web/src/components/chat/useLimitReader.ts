import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { UsageLimitSourceSnapshots } from "@t3tools/contracts/providerUsageLimits";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import { useServerConfigs } from "../../state/entities";
import { useEnvironmentProviders } from "../../state/environments";
import { tightestLimit } from "./ThreadDetailsUsage.logic";

const EMPTY_PROVIDERS: readonly ServerProvider[] = [];
const EMPTY_SOURCES: UsageLimitSourceSnapshots = [];

/**
 * Reads a model's tightest limit from the snapshots the server already pushed, the same way the
 * thread details panel does. It advances with the minute clock and sends no requests.
 */
export function useLimitReader(environmentId: EnvironmentId | null) {
  const providersByEnvironment = useEnvironmentProviders();
  const configs = useServerConfigs();
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const providers =
    (environmentId === null ? undefined : providersByEnvironment.get(environmentId)) ??
    EMPTY_PROVIDERS;
  const sources =
    (environmentId === null ? undefined : configs.get(environmentId)?.usageLimitSources) ??
    EMPTY_SOURCES;
  return {
    now,
    showUsed,
    read: (instanceId: ProviderInstanceId, model: string | null) =>
      tightestLimit(instanceId, model, providers, sources, now, showUsed),
  };
}

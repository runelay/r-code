import { useAtomValue } from "@effect/atom-react";
import type { ConnectionCatalogEntry } from "@t3tools/client-runtime/connection";
import { atomCommandFailureMessage, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ENVIRONMENT_NAME_MAX_LENGTH } from "@t3tools/contracts/environment";
import type { DesktopSshEnvironmentTarget } from "@t3tools/contracts/ipc";
import type {
  ProviderInstanceConfig,
  ProviderInstanceId,
} from "@t3tools/contracts/providerInstance";
import type { ProviderInstallState } from "@t3tools/contracts/providerSetup";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";

import { environmentCatalog } from "../connection/catalog";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { primaryServerSettingsAtom, serverEnvironment } from "./server";
import { environmentPresentations } from "./presentation";
import { environmentShell } from "./shell";

const GUARA_SSH_HOST = "ssh.guara.run";
const NO_CATALOG_ATOM = Atom.make<null>(null);

function guaraTargetOf(
  entry: ConnectionCatalogEntry | undefined,
): DesktopSshEnvironmentTarget | null {
  if (entry === undefined || entry.target._tag !== "SshConnectionTarget") return null;
  const profile = entry.profile;
  if (Option.isNone(profile) || profile.value._tag !== "SshConnectionProfile") return null;
  const target = profile.value.target;
  return target.hostname === GUARA_SSH_HOST ? target : null;
}

export function guaraVmPortOf(entry: ConnectionCatalogEntry | undefined): number | null {
  return guaraTargetOf(entry)?.port ?? null;
}

export function useIsGuaraVmEnvironment(environmentId: EnvironmentId | null | undefined): boolean {
  return useAtomValue(
    environmentId == null ? NO_CATALOG_ATOM : environmentCatalog.catalogValueAtom,
    (catalog) =>
      environmentId != null &&
      catalog !== null &&
      guaraVmPortOf(catalog.entries.get(environmentId)) !== null,
  );
}

export function guaraErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^Error invoking remote method '[^']+':\s*(?:[A-Za-z]+:\s*)?/u, "");
}

const guaraBridge = () => (typeof window === "undefined" ? undefined : window.desktopBridge);

class GuaraBridgeError extends Schema.TaggedError<GuaraBridgeError>()("GuaraBridgeError", {
  message: Schema.String,
  cause: Schema.Defect(),
}) {}

const fromBridge = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (cause) => new GuaraBridgeError({ message: guaraErrorMessage(cause), cause }),
  });

export const guaraApiKeySavedAtom = Atom.make(
  fromBridge(() => guaraBridge()?.hasGuaraApiKey() ?? Promise.resolve(false)),
).pipe(Atom.withLabel("desktop:guara-api-key"));

export const guaraVmAtom = Atom.family((port: number) =>
  Atom.make(fromBridge(() => guaraBridge()?.getGuaraVm(port) ?? Promise.resolve(null))).pipe(
    Atom.withLabel(`desktop:guara-vm:${port}`),
  ),
);

const ACCOUNT_DRIVERS = new Set(["claudeAgent", "codex"]);

export function providerAccountsToCopy(): ReadonlyArray<
  readonly [ProviderInstanceId, ProviderInstanceConfig]
> {
  const instances = appAtomRegistry.get(primaryServerSettingsAtom).providerInstances;
  const accounts = Object.entries(instances).filter(
    ([, instance]) => ACCOUNT_DRIVERS.has(instance.driver) && instance.enabled !== false,
  ) as Array<[ProviderInstanceId, ProviderInstanceConfig]>;
  for (const driver of ACCOUNT_DRIVERS) {
    if (!(driver in instances)) {
      accounts.push([driver as ProviderInstanceId, { driver } as ProviderInstanceConfig]);
    }
  }
  return accounts;
}

const readConfig = (instance: ProviderInstanceConfig) =>
  typeof instance.config === "object" && instance.config !== null
    ? (instance.config as Record<string, unknown>)
    : {};

const readPath = (config: Record<string, unknown>, key: string) =>
  typeof config[key] === "string" ? config[key].trim() : "";

export async function nameGuaraEnvironment(environmentId: EnvironmentId, name: string) {
  const result = await runAtomCommand(
    appAtomRegistry,
    serverEnvironment.updateSettings,
    {
      environmentId,
      input: { patch: { environmentName: name.slice(0, ENVIRONMENT_NAME_MAX_LENGTH) } },
    },
    { reportFailure: false },
  );
  if (result._tag === "Failure") throw new Error(atomCommandFailureMessage(result));
}

const ACCOUNT_SETUP_TIMEOUT_MS = 10 * 60_000;
const CONNECT_TIMEOUT_MS = 2 * 60_000;
const TIMEOUT_MESSAGE = "Timed out waiting for the VM.";

export async function waitForGuaraEnvironmentConnected(environmentId: EnvironmentId) {
  await waitForAtom(
    environmentPresentations.connectionAtom(environmentId),
    (connection) => (connection?.phase === "connected" ? true : undefined),
    CONNECT_TIMEOUT_MS,
    "The VM did not finish connecting within 2 minutes. Check Settings → Connections and retry.",
  );
}

function waitForAtom<A, B>(
  atom: Atom.Atom<A>,
  read: (value: A) => B | undefined,
  timeoutMs = ACCOUNT_SETUP_TIMEOUT_MS,
  timeoutMessage = TIMEOUT_MESSAGE,
): Promise<B> {
  return new Promise((resolve, reject) => {
    let unsubscribe = () => {};
    const timeout = setTimeout(() => {
      unsubscribe();
      reject(new Error(timeoutMessage));
    }, timeoutMs);
    const check = (value: A) => {
      const result = read(value);
      if (result === undefined) return;
      clearTimeout(timeout);
      queueMicrotask(() => unsubscribe());
      resolve(result);
    };
    unsubscribe = appAtomRegistry.subscribe(atom, check, { immediate: true });
  });
}

async function ensureProviderInstalled(
  environmentId: EnvironmentId,
  instanceId: ProviderInstanceId,
) {
  const provider = await waitForAtom(
    serverEnvironment.providersValueAtom(environmentId),
    (providers) =>
      providers === null
        ? undefined
        : (providers.find((candidate) => candidate.instanceId === instanceId) ?? null),
  );
  if (provider === null || provider.installed || provider.setup?.canInstall !== true) return;
  const target = { environmentId, input: { instanceId } };
  const started = await runAtomCommand(
    appAtomRegistry,
    serverEnvironment.startProviderInstall,
    target,
    { reportFailure: false },
  );
  if (started._tag === "Failure") throw new Error(atomCommandFailureMessage(started));
  const isDone = (state: ProviderInstallState) =>
    state.operationId === started.value.operationId &&
    (state.phase === "succeeded" || state.phase === "failed" || state.phase === "cancelled");
  const finished = isDone(started.value)
    ? started.value
    : await waitForAtom(serverEnvironment.providerInstallState(target), (result) =>
        result._tag === "Success" && isDone(result.value) ? result.value : undefined,
      );
  if (finished.phase !== "succeeded") {
    throw new Error(finished.message ?? `Installing ${provider.displayName ?? instanceId} failed.`);
  }
}

export type GuaraAccountProgress = "installClaude" | "installCodex" | "copy";

export async function copyProviderAccountsToGuaraVm(
  environmentId: EnvironmentId,
  onProgress: (progress: GuaraAccountProgress) => void = () => {},
) {
  const bridge = guaraBridge();
  const target = guaraTargetOf(
    appAtomRegistry.get(environmentCatalog.catalogValueAtom)?.entries.get(environmentId),
  );
  if (!bridge || target === null) throw new Error("This environment is not a guara.run VM.");
  const accounts = providerAccountsToCopy();
  for (const driver of ACCOUNT_DRIVERS) {
    if (!accounts.some(([, instance]) => instance.driver === driver)) continue;
    onProgress(driver === "codex" ? "installCodex" : "installClaude");
    await ensureProviderInstalled(environmentId, driver as ProviderInstanceId);
  }
  onProgress("copy");
  const remoteHomes = await bridge.copyProviderLoginsToSshEnvironment({
    target,
    accounts: accounts.map(([, instance]) => {
      const config = readConfig(instance);
      return instance.driver === "codex"
        ? {
            driver: "codex",
            homePath: readPath(config, "shadowHomePath") || readPath(config, "homePath"),
          }
        : { driver: "claudeAgent", homePath: readPath(config, "homePath") };
    }),
  });
  const missing: Array<string> = [];
  for (const [index, [instanceId, instance]] of accounts.entries()) {
    const remoteHome = remoteHomes[index];
    if (remoteHome == null) {
      missing.push(instance.displayName ?? instanceId);
      continue;
    }
    const config = readConfig(instance);
    const usesShadowHome = instance.driver === "codex" && readPath(config, "shadowHomePath") !== "";
    const result = await runAtomCommand(
      appAtomRegistry,
      serverEnvironment.mutateProviderInstance,
      {
        environmentId,
        input: {
          patch: {},
          providerInstanceMutation: {
            operation: "upsert",
            instanceId,
            instance: {
              driver: instance.driver,
              ...(instance.displayName ? { displayName: instance.displayName } : {}),
              ...(instance.accentColor ? { accentColor: instance.accentColor } : {}),
              ...(instance.usageAccess ? { usageAccess: instance.usageAccess } : {}),
              enabled: true,
              config: {
                ...(config.setupMode ? { setupMode: config.setupMode } : {}),
                ...(usesShadowHome
                  ? { homePath: "", shadowHomePath: remoteHome }
                  : { homePath: remoteHome }),
              },
            },
          },
        },
      },
      { reportFailure: false },
    );
    if (result._tag === "Failure") throw new Error(atomCommandFailureMessage(result));
  }
  await runAtomCommand(
    appAtomRegistry,
    serverEnvironment.refreshProviders,
    { environmentId, input: { fresh: true } },
    { reportFailure: false },
  );
  if (missing.length > 0) {
    throw new Error(`No login found on this Mac for ${missing.join(", ")}.`);
  }
  return accounts.length;
}

const AUTO_STOP_SWEEP_MS = 60_000;
const AUTO_STOP_RENEW_MS = 5 * 60_000;
const ACTIVE_THREAD_STATUSES = new Set(["preparing", "queued", "starting", "running", "waiting"]);

export function startGuaraAutoStopRenewal(registry: AtomRegistry.AtomRegistry) {
  const bridge = guaraBridge();
  if (!bridge) return;
  const renewedAt = new Map<number, number>();
  setInterval(() => {
    const catalog = registry.get(environmentCatalog.catalogValueAtom);
    if (catalog === null) return;
    const now = Date.now();
    for (const [environmentId, entry] of catalog.entries) {
      const port = guaraVmPortOf(entry);
      if (port === null || now - (renewedAt.get(port) ?? 0) < AUTO_STOP_RENEW_MS) continue;
      const shell = registry.get(environmentShell.stateValueAtom(environmentId));
      const active =
        shell.status === "live" &&
        Option.isSome(shell.snapshot) &&
        shell.snapshot.value.threads.some((thread) => ACTIVE_THREAD_STATUSES.has(thread.status));
      if (!active) continue;
      renewedAt.set(port, now);
      bridge.renewGuaraVmAutoStop(port).catch((cause: unknown) => {
        console.warn("Could not renew the guara.run VM auto-stop", guaraErrorMessage(cause));
      });
    }
  }, AUTO_STOP_SWEEP_MS);
}

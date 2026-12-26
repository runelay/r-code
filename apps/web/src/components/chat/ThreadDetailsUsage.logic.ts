import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  ORCHESTRATION_V2_HANDOFF_BLOCKING_RUN_STATUSES,
  type OrchestrationV2Run,
  type OrchestrationV2Subagent,
} from "@t3tools/contracts/orchestrationV2";
import { type ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { type ServerProvider } from "@t3tools/contracts/server";
import {
  type ServerProviderUsageLimits,
  type ServerProviderUsageWindow,
  type UsageLimitSourceSnapshots,
} from "@t3tools/contracts/providerUsageLimits";
import {
  collectLimitAccounts,
  collectLimitPools,
  collectProviderUsageLimits,
  displayLimitWindows,
  hubRoutes,
  instanceHubs,
  paceOf,
  paceRemainingPercent,
  remainingPercent,
  sortUsageWindows,
  usageLimitDisplayPercent,
  type LimitPoolWindow,
} from "@t3tools/shared/usageLimits";
import { limitsNotice } from "@t3tools/shared/usageLimitsCopy";

export type ThreadDetailsLimits =
  | { readonly kind: "instance"; readonly limits: ServerProviderUsageLimits }
  | { readonly kind: "pool"; readonly windows: readonly LimitPoolWindow[] };

// collectLimitAccounts keys its input by environment; the card reads one, so any id serves.
const CARD_ENVIRONMENT = EnvironmentId.make("thread-details");

export function resolveThreadDetailsLimits(
  providerInstanceId: ProviderInstanceId | null,
  model: string | null,
  providers: readonly ServerProvider[],
  sources: UsageLimitSourceSnapshots,
  now: number,
): ThreadDetailsLimits | null {
  const provider = providers.find((entry) => entry.instanceId === providerInstanceId);
  if (!provider) return null;
  const report = collectProviderUsageLimits(provider.instanceId, providers, sources, now, model);
  // Only this instance's data: the report keeps one instance per login, and any other entry may be
  // a different login or workspace, so fall back to the instance's own snapshot.
  const fallbackOwn = provider.usageLimits;
  const fallbackWindows = fallbackOwn
    ? sortUsageWindows(provider.driver, fallbackOwn.windows)
    : undefined;
  const own =
    report?.accounts.find((entry) => entry.instanceId === provider.instanceId)?.limits ??
    (fallbackOwn && fallbackWindows !== fallbackOwn.windows
      ? { ...fallbackOwn, windows: fallbackWindows! }
      : fallbackOwn);
  if (!own) return null;
  const hubs = instanceHubs(provider, sources);
  if (limitsNotice(own) === null || hubs.length === 0) return { kind: "instance", limits: own };
  // An instance sent to a hub reads no limits of its own; its hub pools the accounts it spends.
  return hubPool(provider.driver, model, providers, hubs, now) ?? { kind: "instance", limits: own };
}

export function resolveThreadHttpQuotas(
  providerInstanceId: ProviderInstanceId | null,
  sources: UsageLimitSourceSnapshots,
) {
  if (providerInstanceId === null) return [];
  return sources.flatMap((source) =>
    source.kind === "http"
      ? (source.quotaAccounts ?? []).flatMap((account) =>
          account.providerInstanceId === providerInstanceId
            ? account.windows.map((window) => ({
                key: JSON.stringify([source.id, account.id, window.id]),
                accountLabel: account.label,
                window,
              }))
            : [],
        )
      : [],
  );
}

export function nextPoolReset(window: LimitPoolWindow, now: number) {
  const pooled = window.members.length > 1;
  return (
    window.resets.find((reset) => reset.at > now && (!pooled || reset.restoresPercent > 0)) ?? null
  );
}

function hubPool(
  driver: ServerProvider["driver"],
  model: string | null,
  providers: readonly ServerProvider[],
  sources: UsageLimitSourceSnapshots,
  now: number,
): ThreadDetailsLimits | null {
  const routes = hubRoutes(sources, driver, model);
  const routed = sources.map((source) => ({
    ...source,
    accounts: source.accounts.filter(routes),
  }));
  const readable = routed
    .flatMap((source) => source.accounts)
    .filter((account) => limitsNotice(account.usageLimits) === null);
  if (readable.length === 0) return null;
  // A signed-in login joins the pool only as a fresher reading of an account the hub routes to.
  const signedIn = providers.filter((provider) =>
    readable.some(
      (account) =>
        account.driver === provider.driver &&
        account.workspaceId === provider.auth.workspaceId &&
        account.email !== undefined &&
        account.email.toLowerCase() === provider.auth.email?.toLowerCase(),
    ),
  );
  const presentations = new Map([
    [
      CARD_ENVIRONMENT,
      {
        entry: { target: { label: "" } },
        serverConfig: { providers: signedIn, usageLimitSources: routed },
      },
    ],
  ]);
  const pools = collectLimitPools(collectLimitAccounts(presentations), now);
  return pools.length > 0 ? { kind: "pool", windows: pools.flatMap(displayLimitWindows) } : null;
}

export function poolSources(window: Pick<LimitPoolWindow, "members">) {
  const hubs = window.members.flatMap(({ account }) =>
    account.environments.length === 0 && account.sourceLabel ? [account.sourceLabel] : [],
  );
  const signedIn = window.members.some(({ account }) => account.environments.length > 0);
  return { hubs: [...new Set(hubs)], signedIn };
}

export type UsageTone = "error" | "warning" | null;

export function limitTone(left: number, ahead: boolean): UsageTone {
  if (left <= 10) return "error";
  if (left <= 20 || ahead) return "warning";
  return null;
}

export function limitReading(
  window: ServerProviderUsageWindow | LimitPoolWindow,
  now: number,
  showUsed: boolean,
) {
  const pool = "members" in window ? window : null;
  const weeklyMembers =
    pool?.kind === "weekly" && pool.columns.length > 1
      ? pool.columns.filter((column) => column.window !== null)
      : null;
  let left = pool ? pool.remainingPercent : remainingPercent(window);
  if (weeklyMembers) {
    // The Usage page weights some plans by capacity. Here each reporting account counts once.
    const used = weeklyMembers.reduce((sum, member) => sum + member.window.usedPercent, 0);
    left = Math.round(100 - used / weeklyMembers.length);
  }
  const displayed = usageLimitDisplayPercent(left, showUsed);
  const pace = pool ? pool.pace : paceOf(window, now);
  const timeLeft = pool ? pool.paceRemainingPercent : paceRemainingPercent(window, now);
  const next = pool && nextPoolReset(pool, now);
  // A pooled limit can be ahead on average but refill before it runs out.
  const untilReset = pool ? next && paceRemainingPercent(next.member.window, now) : timeLeft;
  const ahead =
    pace === "ahead" && left > 0 && untilReset !== null && left < untilReset && untilReset < 100;
  const tone = limitTone(left, ahead);
  return { window, pool, weeklyMembers, left, displayed, pace, timeLeft, next, ahead, tone };
}

export type LimitReading = ReturnType<typeof limitReading>;

/** When the reading next gives usage back: a pool's next refill, else the window's own reset. */
export function limitResetsAt(reading: LimitReading): string | undefined {
  const { window } = reading;
  return "members" in window ? reading.next?.member.window.resetsAt : window.resetsAt;
}

/** A window scoped to some models, such as Claude's Fable allowance, binds only those models. */
function limitAppliesTo(window: ServerProviderUsageWindow | LimitPoolWindow, model: string) {
  const own = "members" in window ? window.members[0]?.window : window;
  return (
    (own?.modelIds === undefined || own.modelIds.includes(model)) &&
    (own?.providerIds === undefined || own.providerIds.includes(model.split("/")[0] ?? ""))
  );
}

export interface ThreadUsageSelection {
  readonly instanceId: ProviderInstanceId;
  readonly model: string | null;
  readonly active: boolean;
}

export function threadUsageSelections(
  current: { readonly instanceId: ProviderInstanceId | null; readonly model: string | null },
  runs: readonly Pick<OrchestrationV2Run, "modelSelection" | "status">[],
  subagents: readonly Pick<
    OrchestrationV2Subagent,
    "providerInstanceId" | "modelSelection" | "model" | "status"
  >[],
): ThreadUsageSelection[] {
  const working = new Set<string>(ORCHESTRATION_V2_HANDOFF_BLOCKING_RUN_STATUSES);
  const selections = new Map<string, ThreadUsageSelection>();
  const add = (instanceId: ProviderInstanceId, model: string | null, active: boolean) => {
    const key = JSON.stringify([instanceId, model]);
    if (active || !selections.has(key)) selections.set(key, { instanceId, model, active });
  };
  if (current.instanceId !== null) add(current.instanceId, current.model, true);
  for (const { modelSelection, status } of runs) {
    add(modelSelection.instanceId, modelSelection.model, working.has(status));
  }
  for (const { providerInstanceId, modelSelection, model, status } of subagents) {
    add(
      modelSelection?.instanceId ?? providerInstanceId,
      modelSelection?.model ?? model,
      working.has(status),
    );
  }
  return [...selections.values()];
}

function readableWindows(
  instanceId: ProviderInstanceId,
  model: string | null,
  providers: readonly ServerProvider[],
  sources: UsageLimitSourceSnapshots,
  now: number,
) {
  const resolved = resolveThreadDetailsLimits(instanceId, model, providers, sources, now);
  const windows =
    resolved?.kind === "pool"
      ? resolved.windows
      : resolved && limitsNotice(resolved.limits) === null
        ? resolved.limits.windows
        : [];
  return [
    ...windows.map((window) => ({
      key: `${window.kind}:${window.id}`,
      accountLabel: undefined,
      window,
    })),
    ...resolveThreadHttpQuotas(instanceId, sources),
  ];
}

export function readThreadUsage(
  selections: readonly ThreadUsageSelection[],
  providers: readonly ServerProvider[],
  sources: UsageLimitSourceSnapshots,
  now: number,
  showUsed: boolean,
) {
  const rows = new Map<
    string,
    {
      key: string;
      instanceId: ProviderInstanceId;
      accountLabel: string | undefined;
      reading: LimitReading;
    }
  >();
  let tightest: { instanceId: ProviderInstanceId; reading: LimitReading } | null = null;
  for (const { instanceId, model, active } of selections) {
    for (const row of readableWindows(instanceId, model, providers, sources, now)) {
      const key = JSON.stringify([instanceId, row.key]);
      const reading = limitReading(row.window, now, showUsed);
      if (!rows.has(key)) {
        rows.set(key, { key, instanceId, accountLabel: row.accountLabel, reading });
      }
      if (!active || (model !== null && !limitAppliesTo(row.window, model))) continue;
      if (tightest === null || reading.left < tightest.reading.left) {
        tightest = { instanceId, reading };
      }
    }
  }
  return { rows: [...rows.values()], tightest };
}

export function sessionSummary(
  { rows, tightest }: ReturnType<typeof readThreadUsage>,
  showUsed: boolean,
) {
  const sessions = rows.filter(({ reading }) => reading.window.kind === "session");
  const fallback = tightest ?? rows[0];
  const shown = sessions.length > 0 ? sessions : fallback ? [fallback] : [];
  const [first] = shown;
  if (!first) return null;
  const left = Math.round(shown.reduce((sum, { reading }) => sum + reading.left, 0) / shown.length);
  const tones = shown.map(({ reading }) => reading.tone);
  const tone: UsageTone = tones.includes("error")
    ? "error"
    : tones.includes("warning")
      ? "warning"
      : null;
  return {
    label: first.reading.window.label,
    displayed: usageLimitDisplayPercent(left, showUsed),
    tone,
    instanceIds: [...new Set(shown.map(({ instanceId }) => instanceId))],
  };
}

/** The lowest reading among the limits the thread details panel shows for this instance. */
export function tightestLimit(
  providerInstanceId: ProviderInstanceId,
  model: string | null,
  providers: readonly ServerProvider[],
  sources: UsageLimitSourceSnapshots,
  now: number,
  showUsed: boolean,
): LimitReading | null {
  const selection = { instanceId: providerInstanceId, model, active: true };
  return readThreadUsage([selection], providers, sources, now, showUsed).tightest?.reading ?? null;
}

import { useAtomValue } from "@effect/atom-react";
import { AuthProvidersManageScope } from "@t3tools/contracts/auth";
import { type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  type OrchestrationV2Run,
  type OrchestrationV2Subagent,
} from "@t3tools/contracts/orchestrationV2";
import { type ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { type ServerProvider } from "@t3tools/contracts/server";
import { type UsageLimitSourceSnapshots } from "@t3tools/contracts/providerUsageLimits";
import { type LimitPace, type LimitPoolMember } from "@t3tools/shared/usageLimits";
import { formatDuration, limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import * as Arr from "effect/Array";
import * as Schema from "effect/Schema";
import { msg, useGT, useMessages } from "gt-react";
import {
  ChevronDownIcon,
  GaugeIcon,
  Minimize2Icon,
  RotateCcwIcon,
  TrendingUpIcon,
  type AppIcon,
} from "~/components/appIcons";
import { useRef, useState, type ReactNode, type RefObject } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useClientSettings, usePrimarySettings } from "../../hooks/useSettings";
import { useNowMinute } from "../../hooks/useNowMinute";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { resolveProvidersForCwd } from "@t3tools/client-runtime/providerSkills";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import {
  deriveProviderInstanceEntries,
  type ProviderInstanceEntry,
  resolveProviderInstanceInitials,
  shouldShowInstanceBadge,
} from "../../providerInstances";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { providerClients } from "../settings/providerDriverMeta";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { UsageAccessDialog } from "../usage/UsageAccessDialog";
import { AccountChip, accountInitials } from "../usage/UsageLimitsPooled";
import { readUsagePagePreferences, saveUsagePagePreferences } from "../usage/usagePagePreferences";
import { contextWindowSegments, formatContextWindowCompactionMessage } from "./compaction.logic";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import {
  THREAD_DETAILS_PANEL_CHEVRON_CLASS,
  THREAD_DETAILS_PANEL_LOCKED_ROW_CLASS,
  THREAD_DETAILS_PANEL_ROW_CLASS,
} from "./threadDetailsPanelStyles";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import {
  limitReading,
  limitTone,
  poolSources,
  readThreadUsage,
  resolveThreadDetailsLimits,
  sessionSummary,
  threadUsageSelections,
  type UsageTone,
} from "./ThreadDetailsUsage.logic";

const PACE_LABEL: Record<LimitPace, string> = {
  ahead: msg("Ahead of pace"),
  on: msg("On pace"),
  under: msg("Under pace"),
};

export interface ThreadDetailsUsageInput {
  readonly providerInstanceId: ProviderInstanceId | null;
  readonly model: string | null;
  readonly sources: UsageLimitSourceSnapshots;
  readonly contextWindow: ContextWindowSnapshot | null;
  readonly runs?: readonly OrchestrationV2Run[] | undefined;
  readonly subagents?: readonly OrchestrationV2Subagent[] | undefined;
}

export type { UsageTone };

function openUsageLimits() {
  saveUsagePagePreferences({ ...readUsagePagePreferences(), metric: "limits" });
}

export function ThreadDetailsUsage({
  environmentId,
  providerInstanceId,
  model,
  sources,
  runs = [],
  subagents = [],
  cwd,
}: Omit<ThreadDetailsUsageInput, "contextWindow"> & {
  readonly environmentId: EnvironmentId;
  readonly cwd: string | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const providers = resolveProvidersForCwd(
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS,
    cwd,
  );
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const limitsRef = useRef<HTMLDivElement>(null);
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const [collapsed, setCollapsed] = useLocalStorage(
    "thread-details:collapsed:Usage limits",
    true,
    Schema.Boolean,
  );
  const selections = threadUsageSelections(
    { instanceId: providerInstanceId, model },
    runs,
    subagents,
  );
  const usage = readThreadUsage(selections, providers, sources, now, showUsed);
  const { rows } = usage;
  const entries = deriveProviderInstanceEntries(providers);
  const current = resolveThreadDetailsLimits(providerInstanceId, model, providers, sources, now);
  const limits = current?.kind === "instance" ? current.limits : undefined;
  const notice = limits && limitsNotice(limits, m);
  const groups = Object.entries(Arr.groupBy(rows, (row) => row.instanceId)).map(([key, group]) => {
    const provider = providers.find((entry) => entry.instanceId === group[0].instanceId);
    const label =
      provider?.displayName?.trim() ||
      (provider ? (providerClients.get(provider.driver)?.label ?? provider.driver) : key);
    return { key, group, label, provider };
  });
  const summary = sessionSummary(usage, showUsed);
  if (!current && !summary) return null;

  const summaryGroups = groups.filter(({ group }) =>
    summary?.instanceIds.includes(group[0].instanceId),
  );
  const direction = showUsed
    ? gt({ context: "consumed usage" })`Used`
    : gt({ context: "remaining usage" })`Left`;

  return (
    <ThreadDetailsSection
      headingId="thread-details-usage-heading"
      title={gt`Usage limits`}
      showHeading={false}
      data-thread-details-compact-rows
    >
      <div ref={limitsRef} className="flex min-w-0 flex-col gap-y-1 text-xs">
        {limits?.needsUsageAccess && providerInstanceId !== null ? (
          <UsageAccessRow
            environmentId={environmentId}
            instanceId={providerInstanceId}
            providers={providers}
          />
        ) : notice && !rows.some((row) => row.instanceId === providerInstanceId) ? (
          <UsageRow
            logo={
              <LimitLogo
                provider={providers.find((entry) => entry.instanceId === providerInstanceId)}
                entries={entries}
              />
            }
            label={gt({ context: "usage limits row label" })`Limits`}
            fill={null}
            tone={null}
            value={gt`Unavailable`}
            description={[notice]}
            tooltip={<span className="text-foreground">{notice}</span>}
            opensUsage
          />
        ) : null}
        {summary ? (
          <Collapsible
            open={!collapsed}
            onOpenChange={(open) => setCollapsed(!open)}
            className="min-w-0"
          >
            <CollapsibleTrigger
              render={<ThreadDetailsControl data-meter-row="" />}
              className="group/limits"
            >
              <span className="flex shrink-0 items-center gap-1.5">
                {summaryGroups.slice(0, 2).map(({ key, provider }) => (
                  <LimitLogo key={key} provider={provider} entries={entries} />
                ))}
                {summaryGroups.length > 2 ? (
                  <span aria-hidden className="text-muted-foreground tabular-nums">
                    +{summaryGroups.length - 2}
                  </span>
                ) : null}
              </span>
              <span className="min-w-0 truncate">
                <span className="sr-only">
                  {summaryGroups.map(({ label }) => label).join(", ")}{" "}
                </span>
                {summary.label}
              </span>
              <span
                aria-hidden
                className="h-1 min-w-6 flex-1 overflow-hidden rounded-full bg-black/10 dark:bg-white/[0.063] forced-colors:outline"
              >
                <span
                  className={cn(
                    "block h-full rounded-full forced-colors:bg-[Highlight]",
                    limitFillColor(summary.tone),
                  )}
                  style={{ width: `${summary.displayed}%` }}
                />
              </span>
              <span className="flex shrink-0 items-baseline gap-1 tabular-nums">
                <span className={limitValueColor(summary.tone)}>{summary.displayed}%</span>
                <span className="sr-only">{direction}</span>
              </span>
              <ChevronDownIcon
                aria-hidden
                className={cn(
                  THREAD_DETAILS_PANEL_CHEVRON_CLASS,
                  "-rotate-90 transition-transform group-aria-expanded/limits:rotate-0 motion-reduce:transition-none rtl:group-aria-[expanded=false]/limits:rotate-90",
                )}
              />
            </CollapsibleTrigger>
            <CollapsiblePanel>
              {groups.map(({ key, group, label, provider }) => (
                <div key={key} className="flex min-w-0 flex-col">
                  {groups.length > 1 ? (
                    <span className="truncate px-2 pt-2 pb-1 text-muted-foreground">{label}</span>
                  ) : null}
                  {group.flatMap(({ key, accountLabel, reading }) => {
                    const props = {
                      anchor: limitsRef,
                      now,
                      showUsed,
                      accountLabel,
                      provider,
                      entries,
                    };
                    if (!reading.weeklyMembers) {
                      return <LimitRow key={key} {...props} reading={reading} />;
                    }
                    return reading.weeklyMembers.map((member) => (
                      <LimitRow
                        key={JSON.stringify([key, member.account.key])}
                        {...props}
                        member={member}
                        reading={limitReading(member.window, now, showUsed)}
                      />
                    ));
                  })}
                </div>
              ))}
            </CollapsiblePanel>
          </Collapsible>
        ) : null}
      </div>
    </ThreadDetailsSection>
  );
}

/** Limits that need T3 to read the agent's sign-in, which the user has not allowed yet. */
function UsageAccessRow({
  environmentId,
  instanceId,
  providers,
}: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly providers: readonly ServerProvider[];
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const canAnswer = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const provider = providers.find((entry) => entry.instanceId === instanceId);
  if (provider === undefined) return null;
  return (
    <>
      <div
        data-meter-row=""
        className={cn(THREAD_DETAILS_PANEL_LOCKED_ROW_CLASS, "flex items-center")}
      >
        <LimitLogo provider={provider} entries={deriveProviderInstanceEntries(providers)} />
        <span className="min-w-0 truncate">
          {gt({ context: "usage limits row label" })`Limits`}
        </span>
        <span className="ms-auto shrink-0">
          {canAnswer ? (
            <Button size="micro" variant="outline" onClick={() => setOpen(true)}>
              {gt({ context: "allow reading an agent's usage limits" })`Set up`}
            </Button>
          ) : (
            <span className="text-muted-foreground">{gt`Unavailable`}</span>
          )}
        </span>
      </div>
      {open ? (
        <UsageAccessDialog
          prompts={[
            {
              environmentId,
              environmentLabel: "",
              instanceId,
              driver: provider.driver,
            },
          ]}
          onOpenChange={setOpen}
        />
      ) : null}
    </>
  );
}

/** Context fills as tokens are used. Compact follows the composer's real provider command. */
export function ThreadDetailsContext({
  usage,
  onCompact,
  compactUnavailableReason,
}: {
  readonly usage: ContextWindowSnapshot;
  readonly onCompact?: (() => void) | undefined;
  /** Why compacting cannot start now; the button stays hoverable to say so. */
  readonly compactUnavailableReason?: string | null | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const [collapsed, setCollapsed] = useLocalStorage(
    "thread-details:collapsed:Context breakdown",
    true,
    Schema.Boolean,
  );
  const locale = useFormattingLocale();
  const { inputTokens = null, cachedInputTokens = null, outputTokens = null } = usage;
  const maxTokens = usage.maxTokens != null && usage.maxTokens > 0 ? usage.maxTokens : null;
  const used =
    maxTokens !== null && usage.usedPercentage !== null
      ? Math.max(0, Math.min(100, usage.usedPercentage))
      : null;
  const threshold = usage.autoCompactThreshold ?? null;
  const tick =
    maxTokens !== null && threshold !== null && threshold > 0 && threshold < maxTokens
      ? (threshold / maxTokens) * 100
      : null;
  const segments = contextWindowSegments(usage, m);
  const usedTokens = formatContextWindowTokens(usage.usedTokens, locale);
  const maxTokensFormatted =
    maxTokens !== null ? formatContextWindowTokens(maxTokens, locale) : null;
  const contextLabel =
    maxTokensFormatted !== null
      ? used !== null
        ? gt`Context: ${{ used: usedTokens }} / ${{ max: maxTokensFormatted }} tokens, ${{ percent: Math.round(used) }}% used`
        : gt`Context: ${{ used: usedTokens }} / ${{ max: maxTokensFormatted }} tokens used`
      : gt`Context: ${{ usedTokens }} tokens used`;
  // NVDA splits browse mode lines at 100 characters, so the spoken details stay shorter than the tooltip.
  const description = [
    inputTokens !== null
      ? gt`Input: ${{ tokens: formatContextWindowTokens(inputTokens, locale) }}`
      : null,
    inputTokens !== null && cachedInputTokens !== null && cachedInputTokens > 0
      ? gt({
          context: "input tokens read from the cache",
        })`Cached: ${{ tokens: formatContextWindowTokens(cachedInputTokens, locale) }}`
      : null,
    outputTokens !== null
      ? gt`Output: ${{ tokens: formatContextWindowTokens(outputTokens, locale) }}`
      : null,
    threshold !== null && threshold > 0
      ? gt({
          context: "token count at which the context is compacted automatically",
        })`Compacts at ${{ tokens: formatContextWindowTokens(threshold, locale) }}`
      : null,
  ].filter((detail) => detail !== null);
  return (
    <ThreadDetailsSection
      headingId="thread-details-context-heading"
      title={gt`Context window`}
      showHeading={false}
      data-thread-details-compact-rows
    >
      <Collapsible
        className="flex min-w-0 flex-col"
        open={!collapsed}
        onOpenChange={(open) => setCollapsed(!open)}
      >
        <div className="flex min-w-0 items-center gap-1">
          <Tooltip>
            <CollapsibleTrigger
              aria-label={[contextLabel, ...description].join(", ")}
              render={
                <TooltipTrigger
                  render={
                    <ThreadDetailsControl part="row" data-meter-row="" className="min-w-0 flex-1" />
                  }
                />
              }
            >
              <GaugeIcon className="size-4 shrink-0" aria-hidden />
              <span className="min-w-0 truncate">
                {gt({ context: "context window row label" })`Context`}
              </span>
              <span className="flex min-w-0 flex-1 items-center gap-1.5">
                {used !== null ? (
                  <span className="relative min-w-6 flex-1">
                    <ContextWindowSegments
                      used={used}
                      usedTokens={usage.usedTokens}
                      segments={segments}
                    />
                    {tick !== null ? (
                      <span
                        aria-hidden
                        className="absolute top-1/2 h-[9px] w-px -translate-x-1/2 -translate-y-1/2 bg-foreground/75"
                        style={{ left: `clamp(0.5px, ${tick}%, calc(100% - 0.5px))` }}
                      />
                    ) : null}
                  </span>
                ) : null}
                <span
                  className={cn(
                    "shrink-0 text-end tabular-nums text-muted-foreground",
                    used !== null &&
                      used >= 80 &&
                      (used >= 90 ? "text-error-foreground" : "text-warning-foreground"),
                    used === null && "ms-auto",
                  )}
                >
                  {used !== null ? `${Math.round(used)}%` : usedTokens}
                </span>
              </span>
            </CollapsibleTrigger>
            <TooltipPopup side="left" sideOffset={12} describesTrigger={false}>
              <div className="flex flex-col gap-0.5 text-muted-foreground">
                <span className="text-foreground">{contextLabel}</span>
                {maxTokens !== null ? (
                  <span>{gt`${{ used: usage.usedTokens.toLocaleString(locale) }} of ${{ max: maxTokens.toLocaleString(locale) }} tokens`}</span>
                ) : null}
                {threshold !== null && threshold > 0 ? (
                  <span>{formatContextWindowCompactionMessage(threshold, m, locale)}</span>
                ) : null}
                {inputTokens !== null ? (
                  <span>
                    {cachedInputTokens !== null && cachedInputTokens > 0
                      ? gt`Input: ${{ tokens: inputTokens.toLocaleString(locale) }}, ${{ cached: cachedInputTokens.toLocaleString(locale) }} cached`
                      : gt`Input: ${{ tokens: inputTokens.toLocaleString(locale) }}`}
                  </span>
                ) : null}
                {outputTokens !== null ? (
                  <span>{gt`Output: ${{ tokens: outputTokens.toLocaleString(locale) }}`}</span>
                ) : null}
              </div>
            </TooltipPopup>
          </Tooltip>
          {onCompact ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-xs"
                    variant="secondary"
                    aria-label={gt`Compact context`}
                    aria-disabled={compactUnavailableReason ? true : undefined}
                    onClick={compactUnavailableReason ? undefined : onCompact}
                  />
                }
              >
                <Minimize2Icon className="size-[13px]" />
              </TooltipTrigger>
              <TooltipPopup side="top">
                {compactUnavailableReason ?? gt`Compact context`}
              </TooltipPopup>
            </Tooltip>
          ) : null}
        </div>
        <CollapsiblePanel>
          <div className="ps-2.5 pe-1">
            <dl className="text-xs">
              {(inputTokens !== null ||
                outputTokens !== null ||
                cachedInputTokens !== null ||
                usage.reasoningOutputTokens != null) &&
                segments.map((segment) => (
                  <div key={segment.label} className="flex h-8 items-center justify-between gap-2">
                    <dt className="flex min-w-0 items-center gap-2.5">
                      <span className="flex size-4 shrink-0 items-center justify-center">
                        <span aria-hidden className={cn("size-2 rounded-xs", segment.color)} />
                      </span>
                      <span className="truncate">{segment.label}</span>
                    </dt>
                    <dd className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {segment.tokens.toLocaleString(locale)}
                    </dd>
                  </div>
                ))}
              <div className="flex min-h-8 items-center justify-between gap-2">
                <dt className="flex min-w-0 items-center gap-2.5">
                  <span aria-hidden className="size-4 shrink-0" />
                  <span className="truncate">
                    {maxTokens !== null
                      ? gt({ context: "context window tokens" })`Used / max`
                      : gt({ context: "context window tokens" })`Used`}
                  </span>
                </dt>
                <dd className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {maxTokens !== null
                    ? gt`${{ used: usage.usedTokens.toLocaleString(locale) }} / ${{ max: maxTokens.toLocaleString(locale) }}`
                    : usage.usedTokens.toLocaleString(locale)}
                </dd>
              </div>
            </dl>
          </div>
        </CollapsiblePanel>
      </Collapsible>
    </ThreadDetailsSection>
  );
}

function ContextWindowSegments({
  used,
  usedTokens,
  segments,
}: {
  readonly used: number;
  readonly usedTokens: number;
  readonly segments: ReturnType<typeof contextWindowSegments>;
}) {
  const gt = useGT();
  const largest = segments.reduce((max, segment) => Math.max(max, segment.tokens), 0);
  const largestIndex = segments.findIndex((segment) => segment.tokens === largest);
  const minSegmentWidth = 2;
  // When the entire used fill is tiny, scale gaps and minimums down together.
  const gap = `min(1px, calc(100% / ${segments.length * 2 - 1}))`;
  const available = `(100% - ${segments.length - 1} * ${gap})`;
  const minimum = `min(${minSegmentWidth}px, calc(${available} / ${segments.length}))`;
  return (
    <span
      className="block h-1 min-w-0 overflow-hidden rounded-full bg-black/10 dark:bg-white/[0.063] forced-colors:outline"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(used)}
      aria-label={gt`Context window usage`}
    >
      <span className="flex h-full overflow-hidden" style={{ width: `${used}%`, gap }}>
        {segments.map((segment, index) => (
          <span
            key={segment.label}
            className={cn("h-full min-w-0 basis-0 forced-colors:bg-[Highlight]", segment.color)}
            style={{
              minWidth: minimum,
              flexGrow: index === largestIndex ? 1 : 0,
              flexBasis:
                index === largestIndex
                  ? 0
                  : `max(${minimum}, calc(${available} * ${segment.tokens / Math.max(1, usedTokens)}))`,
            }}
          />
        ))}
      </span>
    </span>
  );
}

function LimitLogo({
  provider,
  entries,
}: {
  readonly provider: ServerProvider | undefined;
  readonly entries: readonly ProviderInstanceEntry[];
}) {
  const entry = entries.find(({ instanceId }) => instanceId === provider?.instanceId);
  if (!entry) return null;
  return (
    <span aria-hidden className="flex h-4 min-w-4 shrink-0 items-center">
      <ProviderInstanceIcon
        driverKind={entry.driverKind}
        displayName={entry.displayName}
        accentColor={entry.accentColor}
        acpRegistryAgentId={entry.acpRegistryAgentId}
        acpRegistryIconUrl={entry.acpRegistryIconUrl}
        showBadge={shouldShowInstanceBadge(entry, entries)}
        badgeText={resolveProviderInstanceInitials(entry, entries)}
        size="compact"
        iconClassName="size-4"
      />
    </span>
  );
}

function limitFillColor(tone: UsageTone) {
  return tone === "error" ? "bg-error" : tone === "warning" ? "bg-warning" : "bg-foreground/80";
}

function limitValueColor(tone: UsageTone) {
  return tone === "error"
    ? "text-error-foreground"
    : tone === "warning"
      ? "text-warning-foreground"
      : "text-foreground";
}

function LimitRow({
  anchor,
  reading,
  member,
  now,
  accountLabel,
  showUsed,
  provider,
  entries,
}: {
  readonly entries: readonly ProviderInstanceEntry[];
  readonly provider: ServerProvider | undefined;
  readonly anchor: RefObject<HTMLDivElement | null>;
  readonly reading: ReturnType<typeof limitReading>;
  readonly member?: LimitPoolMember;
  readonly now: number;
  readonly accountLabel: string | undefined;
  readonly showUsed: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const { window, pool, left, displayed, pace, timeLeft, next, ahead } = reading;
  const accounts = pool?.members.length ?? 1;
  const from = member ? poolSources({ members: [member] }) : pool && poolSources(pool);
  const name = member?.account.displayName ?? member?.account.email;
  const chip = name?.includes("@") ? name : null;
  const identity = chip ? gt`Account ${{ initials: accountInitials(chip) }}` : name;
  const sourceLabels = from
    ? [...from.hubs, ...(from.signedIn ? [gt`Signed-in accounts`] : [])]
    : [];
  const resetsAt = "members" in window ? next?.member.window.resetsAt : window.resetsAt;
  const resetAt = resetsAt ? Date.parse(resetsAt) : Number.NaN;
  const reset =
    resetsAt && resetAt > now
      ? {
          duration: formatDuration(resetAt - now, m),
          time: formatUpcomingTimestamp(resetsAt, timestampFormat, now, undefined, m),
        }
      : null;
  const timing = [
    pace && timeLeft !== null
      ? `${m(PACE_LABEL[pace])} · ${gt`${{ timeLeft }}% of the window left`}`
      : null,
    reset
      ? accounts > 1 && next
        ? gt`+${{ percent: next.restoresPercent }}% in ${{ duration: reset.duration }} · ${{ time: reset.time }}`
        : gt`Resets in ${{ duration: reset.duration }} · ${{ time: reset.time }}`
      : null,
    sourceLabels.length > 0 ? gt`From ${{ sources: sourceLabels.join(", ") }}` : null,
  ].filter((detail) => detail !== null);
  const account = identity || accountLabel;
  const details = account ? [account, ...timing] : timing;
  const title = showUsed
    ? accounts > 1
      ? gt`${{ label: window.label }}: ${{ used: displayed }}% used across ${{ accounts }} accounts`
      : gt`${{ label: window.label }}: ${{ used: displayed }}% used`
    : accounts > 1
      ? gt`${{ label: window.label }}: ${{ left }}% left across ${{ accounts }} accounts`
      : gt`${{ label: window.label }}: ${{ left }}% left`;
  const ariaValue = showUsed ? gt`${{ used: displayed }}% used` : gt`${{ left }}% left`;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Link
            to="/usage"
            data-meter-row=""
            onClick={openUsageLimits}
            // A description is only read on focus, so NVDA browse mode would skip these details.
            aria-label={[
              accounts > 1 ? title : gt`${{ label: window.label }}: ${{ value: ariaValue }}`,
              ...timing,
              ...(account ? [account] : []),
            ].join(". ")}
            className={cn(
              THREAD_DETAILS_PANEL_ROW_CLASS,
              "@container/limit group/limit flex items-center border outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:bg-black/[0.06] data-popup-open:bg-black/[0.035] dark:active:bg-white/[0.12] dark:data-popup-open:bg-white/[0.08]",
            )}
          />
        }
      >
        <LimitLogo provider={provider} entries={entries} />
        <span className="-me-1 flex min-w-0 items-center gap-1.5 text-foreground/80 group-hover/limit:text-foreground">
          <span className="truncate font-medium">{window.label}</span>
          {chip ? (
            <AccountChip email={chip} />
          ) : name ? (
            <span className="truncate">{name}</span>
          ) : null}
        </span>
        {reset && !member && accounts === 1 && window.label.length <= 9 ? (
          <span
            aria-hidden
            className="hidden shrink-0 items-center gap-1 text-2xs whitespace-nowrap text-muted-foreground/80 tabular-nums @min-[16rem]/limit:inline-flex"
          >
            <RotateCcwIcon className="size-2.5" />
            {reset.duration}
          </span>
        ) : null}
        <span className="ms-auto inline-flex shrink-0 items-baseline gap-1 whitespace-nowrap tabular-nums">
          {ahead ? (
            <TrendingUpIcon className="size-3 self-center text-warning-foreground" aria-hidden />
          ) : null}
          <span className={cn("font-medium", limitValueColor(limitTone(left, false)))}>
            {displayed}%
          </span>
          <span className="text-muted-foreground lowercase">
            {showUsed
              ? gt({ context: "consumed usage" })`Used`
              : gt({ context: "remaining usage" })`Left`}
          </span>
        </span>
      </TooltipTrigger>
      <TooltipPopup anchor={anchor} side="left" sideOffset={16} describesTrigger={false}>
        <div className="flex flex-col gap-0.5 text-muted-foreground">
          <span className="text-foreground">{title}</span>
          {details.map((detail) => (
            <span key={detail}>{detail}</span>
          ))}
          <span>{gt`Open usage`}</span>
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}

/** One icon, label, optional hairline, and right-aligned value row, styled like the limit rows; the whole row opens the details tooltip. With `opensUsage` it links to the usage page. */
export function UsageRow({
  icon: Icon,
  logo,
  label,
  fill,
  tone,
  tick = null,
  value,
  ariaValue = value,
  description = [],
  tooltip,
  muted = false,
  opensUsage = false,
}: {
  readonly icon?: AppIcon;
  readonly logo?: ReactNode;
  readonly label: string;
  /** Bar fill from 0 to 100. Null hides the bar and mutes the value. */
  readonly fill: number | null;
  readonly tone: UsageTone;
  /** A marker on the bar, from 0 to 100. */
  readonly tick?: number | null;
  readonly value: string;
  readonly ariaValue?: string;
  /** Tooltip details a screen reader reads after the value, as part of the row's name. */
  readonly description?: readonly string[];
  readonly tooltip: ReactNode;
  readonly muted?: boolean;
  readonly opensUsage?: boolean;
}) {
  const gt = useGT();
  // A description is only read on focus, so NVDA browse mode would skip these details.
  const rowProps = {
    "data-meter-row": "",
    "aria-label": [gt`${{ label }}: ${{ value: ariaValue }}`, ...description].join(". "),
    className: cn(
      THREAD_DETAILS_PANEL_ROW_CLASS,
      "@container/usage group/usage flex items-center border outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-popup-open:bg-black/[0.035] dark:data-popup-open:bg-white/[0.08]",
      opensUsage
        ? "cursor-pointer active:bg-black/[0.06] dark:active:bg-white/[0.12]"
        : "cursor-default",
    ),
  };
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          opensUsage ? (
            <Link to="/usage" onClick={openUsageLimits} {...rowProps} />
          ) : (
            // Without a role, NVDA browse mode ignores the label and reads the visible text.
            <div role="img" tabIndex={0} {...rowProps} />
          )
        }
      >
        {logo}
        {Icon ? <Icon aria-hidden className="size-4 shrink-0 text-foreground/80" /> : null}
        <span className="min-w-0 truncate font-medium text-foreground/80 group-hover/usage:text-foreground">
          {label}
        </span>
        {fill !== null ? (
          // A thin capacity hint next to the value; it drops out before it would squeeze the label.
          <span
            aria-hidden
            className="relative ms-auto hidden h-[3px] w-full max-w-16 min-w-6 rounded-full bg-muted-foreground/25 @min-[15rem]/usage:block dark:bg-muted-foreground/20 forced-colors:outline"
          >
            {fill > 0 ? (
              <span
                className={cn(
                  "absolute inset-y-0 left-0 rounded-full",
                  "forced-colors:bg-[Highlight]",
                  tone === "error"
                    ? "bg-error"
                    : tone === "warning"
                      ? "bg-warning"
                      : muted
                        ? "bg-muted-foreground/70"
                        : "bg-foreground/80",
                )}
                style={{ width: `max(${fill}%, 3px)` }}
              />
            ) : null}
            {tick !== null ? (
              <span
                aria-hidden
                className="absolute -top-[3px] h-[9px] w-px -translate-x-1/2 bg-foreground/75"
                style={{ left: `clamp(0.5px, ${tick}%, calc(100% - 0.5px))` }}
              />
            ) : null}
          </span>
        ) : null}
        <span
          className={cn(
            "ms-auto shrink-0 text-end font-medium whitespace-nowrap tabular-nums",
            fill !== null && "@min-[15rem]/usage:ms-0",
            tone === "error"
              ? "text-error-foreground"
              : tone === "warning"
                ? "text-warning-foreground"
                : fill === null
                  ? "text-muted-foreground"
                  : "text-foreground/80",
          )}
        >
          {value}
        </span>
      </TooltipTrigger>
      {/* Rows sit 8px inside the card; clear its edge instead of overlapping it. */}
      <TooltipPopup side="left" sideOffset={16} describesTrigger={description.length === 0}>
        <div className="flex flex-col gap-0.5">
          {tooltip}
          {opensUsage ? <span className="text-muted-foreground">{gt`Open usage`}</span> : null}
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}

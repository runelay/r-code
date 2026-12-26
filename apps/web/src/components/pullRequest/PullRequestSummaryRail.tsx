import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  PullRequestCheck,
  PullRequestChecksState,
  PullRequestDetailView,
  PullRequestRef,
  PullRequestUpdateMethod,
} from "@t3tools/contracts/pullRequest";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { formatDiffCount } from "@t3tools/client-runtime/diff-count";
import { T, useGT, useMessages } from "gt-react";
import { CircleCheckIcon, CircleDotIcon, HammerIcon } from "~/components/appIcons";
import type { ReactNode } from "react";

import { useFormattingLocale } from "~/i18n/I18nProvider";
import { cn } from "~/lib/utils";
import { pullRequestEnvironment } from "~/state/pullRequests";
import { useEnvironmentQuery } from "~/state/query";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ChangeBreakdownGrid } from "./ChangeBreakdownGrid";
import { PullRequestBaseFreshnessWarning } from "./PullRequestBaseBranch";
import { PullRequestChecksPopover } from "./PullRequestChecksPopover";
import { PullRequestMetaRow } from "./PullRequestDetailLayout";
import {
  isPullRequestConflicting,
  resolveBaseFreshness,
  type PullRequestFinding,
  type PullRequestReviewOutcome,
} from "./pullRequestDetail.logic";
import { PullRequestGlyph } from "./pullRequestIcons";
import { isReadyToMerge } from "./pullRequestList.logic";
import {
  PullRequestActorLabel,
  PullRequestDiffStat,
  PullRequestReviewOutcomeIcon,
  pullRequestReviewOutcomeLabel,
  pullRequestReviewOutcomeStaleLabel,
  resolvePullRequestState,
} from "./pullRequestPresentation";

const FAILING_CHECKS_SHOWN = 5;

function RailRow({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-7 min-w-0 items-center gap-2">
      <span className="flex size-4 shrink-0 items-center justify-center">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {children}
    </div>
  );
}

export function PullRequestStatusSection({
  detail,
  checksState,
}: {
  detail: Pick<PullRequestDetailView, "state" | "isDraft" | "mergeability" | "reviewDecision">;
  checksState: PullRequestChecksState | null;
}) {
  const gt = useGT();
  const state = resolvePullRequestState(detail, useMessages());
  const ready =
    detail.state === "open" &&
    isReadyToMerge({
      isDraft: detail.isDraft,
      mergeability: detail.mergeability,
      reviewDecision: detail.reviewDecision ?? undefined,
      checksState: checksState ?? undefined,
    });
  return (
    <PullRequestMetaRow label={gt({ context: "pull request side panel" })`Status`} railOnly>
      <RailRow
        icon={<state.Icon aria-hidden className={cn("size-4", state.toneClassName)} />}
        label={
          <span className="flex min-w-0 items-center gap-2.5">
            {state.label}
            {ready ? (
              <Badge variant="secondary">
                <T>Ready to merge</T>
              </Badge>
            ) : null}
          </span>
        }
      />
    </PullRequestMetaRow>
  );
}

export function PullRequestReviewerRow({
  actor,
  outcome,
  stale,
}: {
  actor: PullRequestDetailView["author"];
  outcome: PullRequestReviewOutcome | null;
  stale: boolean;
}) {
  const resolve = useMessages();
  const label =
    outcome === null
      ? null
      : stale
        ? pullRequestReviewOutcomeStaleLabel(outcome, resolve)
        : pullRequestReviewOutcomeLabel(outcome, resolve);
  return (
    <span className="flex min-h-7 min-w-0 items-center gap-2">
      <PullRequestActorLabel actor={actor} className="flex-1" />
      {outcome === null ? null : (
        <SharedTooltipTrigger render={<span className="flex shrink-0" />} label={label}>
          <PullRequestReviewOutcomeIcon
            outcome={outcome}
            {...(stale ? { className: "opacity-50" } : {})}
          />
          <span className="sr-only">{label}</span>
        </SharedTooltipTrigger>
      )}
    </span>
  );
}

function ChecksBar({ checks }: { checks: ReadonlyArray<PullRequestCheck> }) {
  const count = (...statuses: ReadonlyArray<PullRequestCheck["status"]>) =>
    checks.filter((check) => statuses.includes(check.status)).length;
  const segments = [
    [count("failure", "cancelled"), "bg-destructive"],
    [count("pending", "action-required"), "bg-warning"],
    [count("skipped", "neutral"), "bg-muted-foreground/40"],
    [count("success"), "bg-success"],
  ] as const;
  return (
    <span aria-hidden className="flex h-1 w-20 shrink-0 gap-0.5">
      {segments.map(([size, className]) =>
        size === 0 ? null : (
          <span
            key={className}
            className={cn("min-w-1 rounded-full", className)}
            style={{ flexGrow: size, flexBasis: 0 }}
          />
        ),
      )}
    </span>
  );
}

export function PullRequestChangesSection({
  detail,
  checksState,
  checksStale,
  threadRef,
  updatePending,
  onUpdateBranch,
  onOpenCheck,
  onFixFinding,
  pendingFinding,
  fixCheckLabel,
}: {
  detail: PullRequestDetailView;
  checksState: PullRequestChecksState | null;
  checksStale: boolean;
  threadRef: ScopedThreadRef | null;
  updatePending: boolean;
  onUpdateBranch: ((method: PullRequestUpdateMethod) => void) | undefined;
  onOpenCheck: (url: string) => void;
  onFixFinding: ((finding: PullRequestFinding) => void) | undefined;
  pendingFinding: string | null;
  fixCheckLabel: string;
}) {
  const gt = useGT();
  const freshness = resolveBaseFreshness(detail);
  const conflicting = isPullRequestConflicting(detail);
  const upToDate = detail.baseComparison !== undefined && detail.baseComparison !== "behind";
  const showsBranch = detail.state === "open" && (conflicting || freshness !== null || upToDate);
  const failing = checksStale
    ? []
    : detail.checks.filter((check) => check.status === "failure" || check.status === "cancelled");
  const checksLabel = (
    <span className="flex min-w-0 flex-1 items-center gap-2 text-left">
      <span className="min-w-0 flex-1 truncate">
        {gt({ context: "CI checks section" })`Checks`}
      </span>
      {checksStale ? null : <ChecksBar checks={detail.checks} />}
    </span>
  );
  if (checksState === null && !showsBranch) return null;
  return (
    <PullRequestMetaRow label={gt({ context: "pull request side panel" })`Changes`} railOnly>
      {checksState !== null ? (
        <PullRequestChecksPopover
          checks={detail.checks}
          stale={checksStale}
          checksState={checksState}
          threadRef={threadRef}
          align="end"
          label={checksLabel}
          fill
        />
      ) : null}
      {failing.slice(0, FAILING_CHECKS_SHOWN).map((check, index) => {
        const finding = { kind: "check", check } as const;
        const { url } = check;
        return (
          <div
            // oxlint-disable-next-line react/no-array-index-key -- check names and URLs can repeat; these rows have no local state
            key={`${index}:${check.name}`}
            className="group/check flex min-h-7 min-w-0 items-center gap-2 pl-6"
          >
            <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-destructive" />
            <SharedTooltipTrigger
              render={
                <button
                  type="button"
                  disabled={url === null}
                  onClick={() => url !== null && onOpenCheck(url)}
                  className="min-w-0 flex-1 cursor-pointer truncate text-left hover:underline disabled:cursor-default disabled:no-underline"
                />
              }
              label={check.description ?? check.name}
            >
              {check.name}
            </SharedTooltipTrigger>
            {onFixFinding ? (
              <SharedTooltipTrigger
                render={
                  <Button
                    size="icon-xs"
                    variant="ghost-muted"
                    className="-me-1.25"
                    aria-label={`${fixCheckLabel}: ${check.name}`}
                    disabled={pendingFinding !== null}
                    onClick={() => onFixFinding(finding)}
                  />
                }
                label={fixCheckLabel}
              >
                <HammerIcon aria-hidden className="size-3.5" />
              </SharedTooltipTrigger>
            ) : null}
          </div>
        );
      })}
      {showsBranch ? (
        <RailRow
          icon={
            conflicting ? (
              <PullRequestGlyph.conflicting aria-hidden className="size-3.5 text-destructive" />
            ) : freshness ? (
              <CircleDotIcon aria-hidden className="size-3.5 text-muted-foreground" />
            ) : (
              <CircleCheckIcon aria-hidden className="size-3.5 text-success-foreground" />
            )
          }
          label={gt({ context: "pull request side panel, git branch" })`Branch`}
        >
          {conflicting ? (
            <span className="shrink-0 text-muted-foreground">{gt`Has conflicts`}</span>
          ) : freshness ? (
            <PullRequestBaseFreshnessWarning
              baseBranch={detail.baseBranch}
              freshness={onUpdateBranch ? freshness : { ...freshness, methods: [] }}
              pending={updatePending}
              onUpdate={(method) => onUpdateBranch?.(method)}
              hidden={false}
              className="text-muted-foreground hover:text-foreground"
              iconClassName="hidden"
            >
              {gt({ context: "branch is missing commits of its base branch" })`Behind`}
            </PullRequestBaseFreshnessWarning>
          ) : (
            <span className="shrink-0 text-muted-foreground">
              {gt({ context: "branch has every commit of its base branch" })`Up to date`}
            </span>
          )}
        </RailRow>
      ) : null}
    </PullRequestMetaRow>
  );
}

export function PullRequestFilesSection({
  environmentId,
  reference,
  detail,
}: {
  environmentId: EnvironmentId;
  reference: PullRequestRef;
  detail: Pick<PullRequestDetailView, "additions" | "deletions" | "changedFiles">;
}) {
  const gt = useGT();
  const countFormat = new Intl.NumberFormat(useFormattingLocale());
  const breakdown = useEnvironmentQuery(
    pullRequestEnvironment.changeBreakdown({ environmentId, input: reference }),
  ).data;
  if (detail.changedFiles === 0) return null;
  return (
    <PullRequestMetaRow
      label={gt`Files changed`}
      action={
        <span className="text-muted-foreground tabular-nums">
          {countFormat.format(detail.changedFiles)}
        </span>
      }
      railOnly
    >
      {breakdown ? (
        <ChangeBreakdownGrid breakdown={breakdown} layout="fill" />
      ) : (
        <PullRequestDiffStat
          additions={detail.additions}
          deletions={detail.deletions}
          formatCount={formatDiffCount}
        />
      )}
    </PullRequestMetaRow>
  );
}

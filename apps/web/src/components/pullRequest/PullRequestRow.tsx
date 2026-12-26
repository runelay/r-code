import type { PullRequestAction } from "@t3tools/contracts/pullRequest";
import { type EnvironmentPullRequestEntry } from "@t3tools/client-runtime/pull-request-list-merge";
import { contextMenuSourceOf } from "../../contextMenuSource";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { msg, T, useMessages } from "gt-react";
import { EyeIcon, SearchIcon, type AppIcon } from "~/components/appIcons";
import { PullRequestChangeBreakdownStat } from "./PullRequestChangeBreakdownStat";
import { PullRequestStackPopover } from "./PullRequestStackPopover";
import {
  PullRequestSpeedActions,
  type PullRequestSpeedActionResult,
} from "./PullRequestSpeedActions";
import { memo, type ReactNode, type RefCallback } from "react";

import type { MessageResolver } from "~/i18n/messages";
import { cn } from "~/lib/utils";
import { getSourceControlPresentationForKind } from "~/sourceControlPresentation";

import { PullRequestChecksPopover } from "./PullRequestChecksPopover";
import { pullRequestPanelReference } from "./usePullRequestDetail";
import { openOnHostLabel, showPullRequestLinkContextMenu } from "./pullRequestLinkContextMenu";
import {
  PULL_REQUEST_PAGE_ROW_CLASS,
  PULL_REQUEST_ROW_CLASS,
  PULL_REQUEST_PAGE_ROW_NUMBER_CLASS,
  PullRequestPageRowLine,
  PullRequestRowGlyph,
} from "./PullRequestListRow";
import { PullRequestPrivateMark } from "./PullRequestDetailLayout";
import {
  PullRequestActorLabel,
  resolvePullRequestConflict,
  reviewDecisionPresentation,
} from "./pullRequestPresentation";
import type { PullRequestGlyphIcon } from "./pullRequestIcons";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

/** An icon alone; its words are in the tooltip and for screen readers. */
function PullRequestRowStatusIcon({
  Icon,
  toneClassName,
  label,
}: {
  Icon: AppIcon | PullRequestGlyphIcon;
  toneClassName?: string;
  label: string;
}) {
  return (
    <SharedTooltipTrigger render={<span className="flex" />} label={label}>
      <Icon aria-hidden className={cn("size-3.5 shrink-0", toneClassName)} />
      <span className="sr-only">{label}</span>
    </SharedTooltipTrigger>
  );
}

/**
 * What an open pull request waits on: failing checks first, then requested changes, your review,
 * running checks, a missing review. The row's own glyph already says when it is a draft or has
 * conflicts, except for both at once. Null when nothing is wrong, except that your own pull requests also say they are ready.
 */
function pullRequestRowStatus(
  entry: EnvironmentPullRequestEntry,
  authored: boolean,
  underReviewHeading: boolean,
  resolve: MessageResolver,
) {
  if (entry.state !== "open") return null;
  const checks = (label: ReactNode) =>
    entry.checksState === undefined ? null : (
      <PullRequestChecksPopover
        checksState={entry.checksState}
        environmentId={entry.environmentId}
        reference={{
          ...pullRequestPanelReference({ ...entry, host: entry.host.toLowerCase() }),
          allowStale: false,
        }}
        label={<span className="sr-only">{label}</span>}
      />
    );
  if (entry.checksState === "failing") return checks(<T>Checks failing</T>);
  const conflict = entry.isDraft
    ? resolvePullRequestConflict({ ...entry, isDraft: false }, resolve)
    : null;
  if (conflict) {
    return (
      <PullRequestRowStatusIcon
        Icon={conflict.Icon}
        toneClassName={conflict.toneClassName}
        label={conflict.label}
      />
    );
  }
  const review =
    entry.reviewDecision === undefined ? null : reviewDecisionPresentation(entry.reviewDecision);
  if (review && entry.reviewDecision === "changes-requested") {
    return (
      <PullRequestRowStatusIcon
        Icon={review.Icon}
        toneClassName={review.toneClassName}
        label={resolve(review.label)}
      />
    );
  }
  if (entry.viewerReviewRequested && !entry.isDraft && !underReviewHeading) {
    return <PullRequestRowStatusIcon Icon={EyeIcon} label={resolve(msg("Your review"))} />;
  }
  if (entry.checksState === "pending") return checks(<T>Checks running</T>);
  if (
    review &&
    entry.reviewDecision === "review-required" &&
    !entry.isDraft &&
    !underReviewHeading
  ) {
    return (
      <PullRequestRowStatusIcon
        Icon={review.Icon}
        toneClassName={review.toneClassName}
        label={resolve(msg("Review required"))}
      />
    );
  }
  if (authored && !entry.isDraft && review && entry.reviewDecision === "approved") {
    return (
      checks(<T>Ready to merge</T>) ?? (
        <PullRequestRowStatusIcon
          Icon={review.Icon}
          toneClassName={review.toneClassName}
          label={resolve(review.label)}
        />
      )
    );
  }
  return null;
}

export type PullRequestRowTarget = Pick<
  EnvironmentPullRequestEntry,
  "environmentId" | "projectId" | "host" | "repository" | "number"
>;

function PullRequestRowImpl({
  entry,
  selected,
  repositoryLabel,
  showProvider,
  authored,
  underReviewHeading,
  environmentLabel,
  matchedElsewhere,
  statsKey,
  statsRef,
  onSelect,
  onIntent,
  hostActions,
  onActed,
  closing = false,
  sweeping = false,
  onCloseSweepStart,
}: {
  entry: EnvironmentPullRequestEntry;
  selected: boolean;
  /** Only where the list spans several repositories. */
  repositoryLabel: string | null;
  showProvider: boolean;
  /** The viewer opened it. */
  authored: boolean;
  /** The row's section already says it waits for the viewer's review. */
  underReviewHeading: boolean;
  /** Names the server, in the repository's tooltip, where rows come from more than one. */
  environmentLabel?: string;
  matchedElsewhere?: boolean;
  /** Visibility key for deferred line-count reads. */
  statsKey?: string;
  statsRef?: RefCallback<HTMLDivElement>;
  onSelect: (entry: PullRequestRowTarget) => void;
  /** The row the pointer or focus rests on, or null when it leaves. */
  onIntent?: (entry: PullRequestRowTarget | null) => void;
  hostActions: ReadonlySet<PullRequestAction>;
  onActed: (result: PullRequestSpeedActionResult) => void;
  closing?: boolean;
  sweeping?: boolean;
  onCloseSweepStart?: (entry: EnvironmentPullRequestEntry, event: PointerEvent) => void;
}) {
  const m = useMessages();
  const { Icon, providerName, terminology } = getSourceControlPresentationForKind(entry.provider);
  const resolve = useMessages();
  return (
    <div
      ref={statsRef}
      data-pull-request-stats-key={statsKey}
      data-pull-request-key={statsKey}
      className={cn(
        "flex items-center rounded-md [content-visibility:auto] [contain-intrinsic-block-size:36px]",
        selected
          ? "bg-accent forced-colors:outline-2 forced-colors:outline-solid forced-colors:-outline-offset-2"
          : "hover:bg-accent/60",
      )}
    >
      <button
        type="button"
        aria-current={selected ? "true" : undefined}
        onClick={() => onSelect(entry)}
        onPointerEnter={() => onIntent?.(entry)}
        onPointerLeave={(event) => {
          if (event.currentTarget !== document.activeElement) onIntent?.(null);
        }}
        onFocus={() => onIntent?.(entry)}
        onBlur={(event) => {
          if (!event.currentTarget.matches(":hover")) onIntent?.(null);
        }}
        className={cn(PULL_REQUEST_ROW_CLASS, PULL_REQUEST_PAGE_ROW_CLASS)}
      >
        <PullRequestRowGlyph
          state={entry.state}
          isDraft={entry.isDraft}
          mergeability={entry.mergeability}
          baseBranch={entry.baseBranch}
        />
        <PullRequestPageRowLine
          number={
            <span
              className={PULL_REQUEST_PAGE_ROW_NUMBER_CLASS}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                void showPullRequestLinkContextMenu({
                  url: entry.url,
                  openLabel: openOnHostLabel(sourceControlClients.get(entry.provider), m),
                  position: { x: event.clientX, y: event.clientY },
                  source: contextMenuSourceOf(event),
                });
              }}
            >
              #{entry.number}
            </span>
          }
          title={entry.title}
          signals={
            entry.visibility === "private" ? (
              <PullRequestPrivateMark className="size-3 text-muted-foreground" />
            ) : null
          }
          details={
            <>
              {matchedElsewhere ? (
                <SharedTooltipTrigger
                  render={<span className="inline-flex shrink-0" />}
                  label={<T>Matched in the description</T>}
                >
                  <SearchIcon aria-hidden className="size-3.5" />
                  <span className="sr-only">
                    <T>matched in the description</T>
                  </span>
                </SharedTooltipTrigger>
              ) : null}
              {showProvider ? (
                <SharedTooltipTrigger
                  render={<span className="inline-flex shrink-0" />}
                  label={providerName}
                >
                  <Icon aria-label={providerName} className="size-3.5" />
                </SharedTooltipTrigger>
              ) : null}
              {entry.stack ? (
                <PullRequestStackPopover
                  environmentId={entry.environmentId}
                  reference={{
                    projectId: entry.projectId,
                    host: entry.host,
                    repository: entry.repository,
                    number: entry.number,
                  }}
                  membership={entry.stack}
                  onSelect={(target) =>
                    onSelect({ ...target, host: entry.host, environmentId: entry.environmentId })
                  }
                />
              ) : null}
              {repositoryLabel ? (
                <SharedTooltipTrigger
                  render={<span className="hidden max-w-48 truncate @xl/page-row:inline" />}
                  label={
                    environmentLabel ? (
                      <>
                        {entry.repository} · <bdi>{environmentLabel}</bdi>
                      </>
                    ) : (
                      entry.repository
                    )
                  }
                >
                  {repositoryLabel}
                </SharedTooltipTrigger>
              ) : null}
              {/* The same width with or without an icon, so the names beside it line up. */}
              <span className="flex shrink-0 justify-end empty:hidden @xl/page-row:w-3.5 @xl/page-row:empty:flex">
                {pullRequestRowStatus(entry, authored, underReviewHeading, resolve)}
              </span>
              <span className="hidden min-w-24 justify-end @2xl/page-row:flex">
                <PullRequestChangeBreakdownStat
                  environmentId={entry.environmentId}
                  reference={{
                    projectId: entry.projectId,
                    host: entry.host,
                    repository: entry.repository,
                    number: entry.number,
                  }}
                  additions={entry.additions}
                  deletions={entry.deletions}
                  className="shrink-0"
                />
              </span>
              {authored ? null : (
                <span className="hidden @md/page-row:flex">
                  <PullRequestActorLabel actor={entry.author} variant="avatar" />
                </span>
              )}
            </>
          }
          updatedAt={entry.updatedAt}
        />
      </button>
      {hostActions.size > 0 ? (
        <PullRequestSpeedActions
          entry={entry}
          hostActions={hostActions}
          terminology={terminology}
          onActed={onActed}
          closing={closing}
          sweeping={sweeping}
          {...(onCloseSweepStart ? { onCloseSweepStart } : {})}
        />
      ) : null}
    </div>
  );
}

export const PullRequestRow = memo(PullRequestRowImpl);

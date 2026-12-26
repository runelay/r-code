import type { PullRequestActor } from "@t3tools/contracts/pullRequest";
import { GitCommitHorizontalIcon } from "~/components/appIcons";
import { part, plural, useGT, useMessages } from "gt-react";
import type { ReactNode } from "react";

import { RelativeTime } from "~/components/RelativeTime";
import { textDirection } from "~/textDirection";

import type { PullRequestReviewOutcome, PullRequestTimelineEvent } from "./pullRequestDetail.logic";
import { PullRequestGlyph } from "./pullRequestIcons";
import {
  PullRequestReviewOutcomeIcon,
  pullRequestReviewOutcomeLabel,
} from "./pullRequestPresentation";

function ActivityLine({
  icon,
  actor,
  at,
  children,
}: {
  icon: ReactNode;
  actor: PullRequestActor | null;
  at: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2 px-3 text-xs text-muted-foreground [&>svg]:size-3.5 [&>svg]:shrink-0">
      {icon}
      <span className="min-w-0 truncate">
        {actor ? <span className="font-medium text-foreground">{actor.login} </span> : null}
        {children}
      </span>
      <span className="shrink-0">
        <RelativeTime timestamp={at} />
      </span>
    </div>
  );
}

/** One line for something that happened to the pull request, between its comments. */
export function PullRequestActivityEvent({
  event,
  count,
}: {
  event: PullRequestTimelineEvent;
  /** Commits in a row by one author share a line. */
  count: number;
}) {
  const gt = useGT();
  if (event.kind === "commit") {
    return (
      <ActivityLine
        icon={<GitCommitHorizontalIcon aria-hidden />}
        actor={event.actor}
        at={event.at}
      >
        {count === 1 && event.body !== null ? (
          <span dir={textDirection(event.body)}>{event.body}</span>
        ) : (
          gt`${plural(
            { count },
            {
              one: part`added ${{ count }} commit`,
              other: part`added ${{ count }} commits`,
            },
          )}`
        )}
      </ActivityLine>
    );
  }
  const Icon =
    event.kind === "merged"
      ? PullRequestGlyph.merged
      : event.kind === "closed"
        ? PullRequestGlyph.closed
        : PullRequestGlyph.pullRequest;
  return (
    <ActivityLine icon={<Icon aria-hidden />} actor={event.actor} at={event.at}>
      {event.title}
    </ActivityLine>
  );
}

/** A verdict given without a word, which needs no card. */
export function PullRequestVerdictLine({
  actor,
  outcome,
  at,
}: {
  actor: PullRequestActor | null;
  outcome: PullRequestReviewOutcome;
  at: string;
}) {
  const resolve = useMessages();
  return (
    <ActivityLine icon={<PullRequestReviewOutcomeIcon outcome={outcome} />} actor={actor} at={at}>
      <span className="lowercase">{pullRequestReviewOutcomeLabel(outcome, resolve)}</span>
    </ActivityLine>
  );
}

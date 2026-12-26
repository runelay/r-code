import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PullRequestAction } from "@t3tools/contracts/pullRequest";
import { type EnvironmentPullRequestEntry } from "@t3tools/client-runtime/pull-request-list-merge";
import { T, useMessages } from "gt-react";
import * as Schema from "effect/Schema";
import { TriangleIcon } from "~/components/appIcons";
import { useDeferredValue, type RefCallback } from "react";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import {
  FINISHED_PULL_REQUEST_GROUPS,
  pullRequestEntryKey,
  pullRequestRepositoryKey,
  pullRequestRepositoryLabels,
  scorePullRequestMatch,
  type PullRequestGroup,
  type PullRequestGroupKey,
} from "./pullRequestList.logic";
import { PullRequestRow, type PullRequestRowTarget } from "./PullRequestRow";
import {
  PullRequestSpeedModeProvider,
  type PullRequestSpeedActionResult,
} from "./PullRequestSpeedActions";

const MATCHED_ELSEWHERE_SCORE = 10;
const FIRST_PAINT_ROWS = 24;

function firstPaintGroups<Group extends { entries: ReadonlyArray<unknown> }>(
  groups: ReadonlyArray<Group>,
): ReadonlyArray<Group> {
  let left = FIRST_PAINT_ROWS;
  return groups.flatMap((group) => {
    const entries = group.entries.slice(0, left);
    left -= entries.length;
    return entries.length === 0 ? [] : [{ ...group, entries }];
  });
}

const EXPANDED_GROUPS_KEY = "t3code:pull-request-groups-expanded";
const ExpandedGroups = Schema.Record(Schema.String, Schema.Boolean);
const NO_CHOICES: typeof ExpandedGroups.Type = {};

/** Long or finished sections start closed; the reader's own choice is kept. */
const startsClosed = (key: PullRequestGroupKey) =>
  key === "teamReviewRequested" || FINISHED_PULL_REQUEST_GROUPS.has(key);

function PullRequestGroupHeader({
  group,
  count,
  expanded,
  onToggle,
}: {
  group: PullRequestGroup;
  count: number;
  expanded: boolean;
  onToggle: () => void;
}) {
  const resolve = useMessages();
  return (
    <h2>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggle}
        className="group/heading flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-3 text-left text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {resolve(group.label)}
        <span className="font-normal tabular-nums opacity-60">
          {group.truncated ? `${count}+` : count}
        </span>
        <TriangleIcon
          aria-hidden
          className={cn(
            "size-1.5 fill-current opacity-60 transition-transform",
            expanded ? "rotate-180" : "rotate-90",
          )}
        />
      </button>
    </h2>
  );
}

export function PullRequestListGroups({
  groups,
  environmentLabels,
  query,
  selected,
  showProvider,
  authored,
  statsRef,
  onSelect,
  onIntent,
  hostActionsOf,
  onActed,
  closingKeys,
  sweepingKeys,
  onCloseSweepStart,
  onShowState,
}: {
  groups: ReadonlyArray<PullRequestGroup<EnvironmentPullRequestEntry>>;
  /** Only when rows come from more than one server, so each says which. */
  environmentLabels: ReadonlyMap<EnvironmentId, string> | null;
  query: string;
  selected: {
    readonly environmentId: string | undefined;
    readonly repository: string;
    readonly host: string | undefined;
    readonly number: number;
  } | null;
  showProvider: boolean;
  /** The list holds only the viewer's own pull requests. */
  authored: boolean;
  statsRef: RefCallback<HTMLDivElement>;
  onSelect: (entry: PullRequestRowTarget) => void;
  onIntent: (entry: PullRequestRowTarget | null) => void;
  hostActionsOf: (entry: EnvironmentPullRequestEntry) => ReadonlySet<PullRequestAction>;
  onActed: (result: PullRequestSpeedActionResult) => void;
  closingKeys: ReadonlySet<string>;
  sweepingKeys: ReadonlySet<string>;
  onCloseSweepStart: (entry: EnvironmentPullRequestEntry, event: PointerEvent) => void;
  /** Lists everything in one state, for a section that shows only its newest rows. */
  onShowState: (state: "merged" | "closed") => void;
}) {
  const [expandedGroups, setExpandedGroups] = useLocalStorage(
    EXPANDED_GROUPS_KEY,
    NO_CHOICES,
    ExpandedGroups,
  );
  // A lone section has nothing to make room for.
  const isExpanded = (key: PullRequestGroupKey) =>
    groups.length === 1 || (expandedGroups[key] ?? !startsClosed(key));
  // Every row mounts tooltips and actions; painting a first screenful before the rest keeps
  // opening the page from blocking on the whole list.
  const shownGroups = useDeferredValue(
    groups,
    firstPaintGroups(groups.filter((group) => isExpanded(group.key))),
  );
  const shownEntries = new Map(shownGroups.map((group) => [group.key, group.entries]));
  // Alone, "Others" names nothing the page title doesn't.
  const onlyOthers = groups.length === 1 && groups[0]?.key === "others";
  const repositoryLabels = pullRequestRepositoryLabels(groups.flatMap((group) => group.entries));
  return (
    <PullRequestSpeedModeProvider>
      <div className={cn("space-y-2", sweepingKeys.size > 0 && "**:pointer-events-none")}>
        {groups.map((group) => (
          <div key={group.key}>
            {onlyOthers ? null : (
              <PullRequestGroupHeader
                group={group}
                count={group.entries.length}
                expanded={isExpanded(group.key)}
                onToggle={() => {
                  const expanded = isExpanded(group.key);
                  setExpandedGroups((current) => ({ ...current, [group.key]: !expanded }));
                }}
              />
            )}
            {(isExpanded(group.key) ? (shownEntries.get(group.key) ?? []) : []).map((entry) => {
              const entryKey = pullRequestEntryKey(entry);
              const environmentLabel = environmentLabels?.get(entry.environmentId);
              return (
                <PullRequestRow
                  key={entryKey}
                  statsKey={entryKey}
                  statsRef={statsRef}
                  entry={entry}
                  repositoryLabel={repositoryLabels.get(pullRequestRepositoryKey(entry)) ?? null}
                  showProvider={showProvider}
                  authored={authored || group.key === "authored"}
                  underReviewHeading={
                    group.key === "reviewRequested" || group.key === "teamReviewRequested"
                  }
                  {...(environmentLabel !== undefined ? { environmentLabel } : {})}
                  matchedElsewhere={
                    query.length > 0 &&
                    scorePullRequestMatch(entry, query) <= MATCHED_ELSEWHERE_SCORE
                  }
                  selected={
                    selected?.environmentId === entry.environmentId &&
                    selected.repository === entry.repository &&
                    selected.host?.toLowerCase() === entry.host.toLowerCase() &&
                    selected.number === entry.number
                  }
                  onSelect={onSelect}
                  onIntent={onIntent}
                  hostActions={hostActionsOf(entry)}
                  onActed={onActed}
                  closing={closingKeys.has(entryKey)}
                  sweeping={sweepingKeys.has(entryKey)}
                  onCloseSweepStart={onCloseSweepStart}
                />
              );
            })}
            {group.truncated &&
            isExpanded(group.key) &&
            (group.key === "merged" || group.key === "closed") ? (
              <Button
                size="xs"
                variant="ghost-muted"
                onClick={() => {
                  if (group.key === "merged" || group.key === "closed") onShowState(group.key);
                }}
              >
                <T>Show all</T>
              </Button>
            ) : null}
          </div>
        ))}
      </div>
    </PullRequestSpeedModeProvider>
  );
}

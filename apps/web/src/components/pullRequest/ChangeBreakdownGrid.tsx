import { formatDiffCount } from "@t3tools/client-runtime/diff-count";
import type { PullRequestChangeBreakdown } from "@t3tools/contracts/pullRequest";
import { msg, useGT, useMessages, type Msg } from "gt-react";

import { cn } from "~/lib/utils";

const KIND_LABELS = {
  code: msg({ context: "kind of changed file" })`Code`,
  tests: msg({ context: "kind of changed file" })`Tests`,
  mocks: msg({ context: "kind of changed file" })`Mocks`,
  generated: msg({ context: "kind of changed file" })`Generated`,
  docs: msg({ context: "kind of changed file" })`Docs`,
} satisfies Record<keyof NonNullable<PullRequestChangeBreakdown>, string | Msg>;

type DiffTotals = { additions: number; deletions: number };

export function ChangeBreakdownGrid({
  formatCount = formatDiffCount,
  breakdown,
  total,
  layout = "compact",
}: {
  formatCount?: typeof formatDiffCount;
  breakdown: NonNullable<PullRequestChangeBreakdown>;
  total?: DiffTotals;
  /** "fill" spreads over the width it is given, with the counts at the end. */
  layout?: "compact" | "fill";
}) {
  const gt = useGT();
  const m = useMessages();
  return (
    <div
      className={cn(
        "grid tabular-nums",
        layout === "fill"
          ? "auto-rows-[1.75rem] grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-1.5"
          : "grid-cols-[auto_auto_auto] justify-start gap-x-4 gap-y-1 py-0.5 font-mono",
      )}
    >
      {(Object.keys(KIND_LABELS) as Array<keyof typeof KIND_LABELS>).map((kind) => {
        const { additions, deletions } = breakdown[kind];
        return additions === 0 && deletions === 0 ? null : (
          <BreakdownRow
            formatCount={formatCount}
            key={kind}
            label={m(KIND_LABELS[kind])}
            additions={additions}
            deletions={deletions}
          />
        );
      })}
      {total ? (
        <>
          <div className="col-span-3 border-t border-border" />
          <BreakdownRow
            formatCount={formatCount}
            label={gt({ context: "sum of changed lines" })`Total`}
            additions={total.additions}
            deletions={total.deletions}
          />
        </>
      ) : null}
    </div>
  );
}

function BreakdownRow({
  label,
  additions,
  deletions,
  formatCount,
}: DiffTotals & { label: string; formatCount: typeof formatDiffCount }) {
  const gt = useGT();
  return (
    <>
      <span className="font-sans">
        {label}{" "}
        <span className="sr-only">{gt`${{ additions }} additions, ${{ deletions }} deletions`}</span>
      </span>
      <span aria-hidden="true" className="text-right text-diff-addition-foreground">
        +{formatCount(additions)}
      </span>
      <span aria-hidden="true" className="text-right text-diff-deletion">
        -{formatCount(deletions)}
      </span>
    </>
  );
}

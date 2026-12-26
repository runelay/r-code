import type { ProviderInstanceConfig } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { useMessages } from "gt-react";
import { ArrowUpCircleIcon, ChevronRightIcon } from "~/components/appIcons";

import { cn } from "../../lib/utils";
import {
  type ProjectOverrideControl,
  providerInstanceView,
  ProviderTitleIcon,
} from "./ProviderInstanceParts";

const DOT_CLASS_NAMES = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
  muted: "bg-muted-foreground/50",
} as const;

export function ProviderInstanceRow({
  instance,
  provider,
  projectOverride,
  isUpdateDispatching,
  onSelect,
}: {
  readonly instance: ProviderInstanceConfig;
  readonly provider: ServerProvider | undefined;
  readonly projectOverride: Pick<ProjectOverrideControl, "effectiveEnabled" | "mixed"> | undefined;
  readonly isUpdateDispatching: boolean;
  readonly onSelect: () => void;
}) {
  const m = useMessages();
  const { name, enabled, tone, summary, version, versionLabel, hasCompatibilityWarning } =
    providerInstanceView({ instance, provider, projectOverride, isUpdateDispatching }, m);
  // Next to a green dot, the plan alone says it is signed in.
  const plan = version.progress === null ? summary.account : undefined;
  const versionWarning = version.problem !== null || hasCompatibilityWarning;
  const versionNotice = version.problem ?? version.advisory?.title;

  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex w-full shrink-0 cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-4"
    >
      {/* As wide as an icon with its initials badge, so every name starts at the same place. */}
      <span className={cn("flex w-8 shrink-0 justify-center", !enabled && "opacity-50")}>
        <ProviderTitleIcon instance={instance} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span
            dir="auto"
            className={cn(
              "min-w-0 truncate text-sm font-medium",
              enabled ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {name}
          </span>
          {versionLabel ? (
            <span className="max-w-24 shrink-0 truncate text-xs text-muted-foreground tabular-nums">
              {versionLabel}
            </span>
          ) : null}
          {versionNotice ? (
            <>
              <ArrowUpCircleIcon
                aria-hidden
                className={cn(
                  "size-3.5 shrink-0 self-center",
                  versionWarning ? "text-warning" : "text-muted-foreground",
                )}
              />
              <span className="sr-only">{versionNotice}</span>
            </>
          ) : null}
        </span>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span
            aria-hidden
            className={cn("size-1.5 shrink-0 rounded-full", DOT_CLASS_NAMES[tone])}
          />
          {plan ? (
            <>
              <span aria-hidden className="min-w-0 truncate">
                {plan}
              </span>
              <span className="sr-only">{summary.headline}</span>
            </>
          ) : (
            <span className="min-w-0 truncate">{version.progress ?? summary.headline}</span>
          )}
        </span>
      </span>
      <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

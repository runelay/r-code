import { useGT } from "gt-react";
import { ArrowLeftIcon, LockIcon } from "~/components/appIcons";
import { useEffect, useRef, type ComponentProps, type ReactNode } from "react";

import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";

import { Badge } from "../ui/badge";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ConventionalTitle } from "./ConventionalTitle";
import { PullRequestMetaLine } from "./pullRequestPresentation";

export function PullRequestPrivateMark({ className }: { className?: string }) {
  const gt = useGT();
  const label = gt`Private`;
  return (
    <SharedTooltipTrigger
      render={<LockIcon role="img" aria-label={label} className={cn("shrink-0", className)} />}
      label={label}
    />
  );
}

export function PullRequestPrivateBadge() {
  const gt = useGT();
  return (
    <Badge size="control" variant="outline">
      <span className="flex items-center gap-1 text-muted-foreground">
        <LockIcon className="size-3.5" />
        {gt`Private`}
      </span>
    </Badge>
  );
}

export function PullRequestDetailHeaderBody({
  title,
  author,
  updated,
  base,
  head,
  diffStat,
}: {
  title: ReactNode;
  author: ReactNode;
  updated: ReactNode;
  base: ReactNode;
  head: ReactNode;
  diffStat: ReactNode;
}) {
  const gt = useGT();
  return (
    <div className="col-span-2 mt-2 min-w-0 px-4 pb-3">
      {title}
      <div className="mt-2.5 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        <PullRequestMetaLine className="min-w-0 whitespace-nowrap">
          {author}
          {updated}
        </PullRequestMetaLine>
        <span className="flex min-w-0 items-center gap-1 font-mono">
          {base}
          <ArrowLeftIcon
            aria-label={gt({
              context:
                "screen reader label for an arrow between the base branch, read before it, and the head branch, read after it",
            })`receives changes from`}
            className="size-3.5 shrink-0 opacity-60"
          />
          {head}
        </span>
        {diffStat}
      </div>
    </div>
  );
}

export function PullRequestDetailTitle({
  as: Heading = "h1",
  title,
  className,
  ...props
}: Omit<ComponentProps<"h1">, "children"> & { as?: "h1" | "h2"; title: string }) {
  return (
    <Heading
      className={cn("min-w-0 flex-1 text-xl leading-snug font-semibold wrap-anywhere", className)}
      dir={textDirection(title)}
      {...props}
    >
      <ConventionalTitle title={title} />
    </Heading>
  );
}

export function PullRequestDetailTitleRow({ className, ...props }: ComponentProps<"div">) {
  return (
    <div className={cn("flex min-h-7 min-w-0 items-center sm:min-h-6", className)} {...props} />
  );
}

export function PullRequestDetailTabBar<Tab extends string>({
  tabs,
  value,
  onValueChange,
  onTabIntent,
  inert,
  children,
}: {
  tabs: ReadonlyArray<{ readonly value: Tab; readonly label: string }>;
  value: Tab;
  onValueChange?: (tab: Tab) => void;
  onTabIntent?: (tab: Tab) => void;
  inert?: boolean;
  children?: ReactNode;
}) {
  const gt = useGT();
  // A pointer passing over a tab is not intent; it must rest like a list row does.
  const pointerIntent = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A rest timer still pending when the bar unmounts must not read for a closed panel.
  useEffect(() => () => clearTimeout(pointerIntent.current), []);
  return (
    <nav
      className="col-span-2 flex min-w-0 flex-wrap items-center gap-2 px-4 pt-1 pb-3"
      aria-label={gt`Pull request tabs`}
      inert={inert}
    >
      <ToggleGroup
        className="max-w-full shrink-0 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        size="segmented-compact"
        value={[value]}
        onValueChange={(next) => {
          const nextTab = tabs.find((item) => item.value === next[0])?.value;
          if (nextTab) onValueChange?.(nextTab);
        }}
      >
        {tabs.map((tab) => (
          <Toggle
            key={tab.value}
            value={tab.value}
            className="shrink-0 whitespace-nowrap"
            onPointerEnter={
              onTabIntent
                ? () => {
                    clearTimeout(pointerIntent.current);
                    pointerIntent.current = setTimeout(() => onTabIntent(tab.value), 150);
                  }
                : undefined
            }
            onPointerLeave={onTabIntent ? () => clearTimeout(pointerIntent.current) : undefined}
            onFocus={onTabIntent ? () => onTabIntent(tab.value) : undefined}
          >
            {tab.label}
          </Toggle>
        ))}
      </ToggleGroup>
      {children}
    </nav>
  );
}

export function PullRequestChecksStatusLine({
  icon,
  label,
  className,
  ...props
}: Omit<ComponentProps<"span">, "children"> & { icon: ReactNode; label: ReactNode }) {
  return (
    <span
      className={cn(
        "ml-auto flex h-4 min-w-4 flex-1 flex-wrap content-start items-center justify-end gap-x-1.5 overflow-hidden text-xs",
        className,
      )}
      {...props}
    >
      {icon}
      <span className="whitespace-nowrap">{label}</span>
    </span>
  );
}

export function PullRequestMetaRow({
  label,
  action,
  railOnly = false,
  children,
}: {
  label: string;
  /** Follows the value, or sits across from the label in the rail. */
  action?: ReactNode;
  /** What a panel without room for the rail already says in its header. */
  railOnly?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "min-h-7 min-w-0 grid-cols-[6rem_minmax(0,max-content)_auto] items-center justify-start gap-x-2 text-xs sm:min-h-6 @2xl/pr-summary:grid @2xl/pr-summary:grid-cols-[minmax(0,1fr)_auto] @2xl/pr-summary:justify-stretch @2xl/pr-summary:gap-y-1",
        railOnly ? "hidden" : "grid",
      )}
    >
      <span className="text-muted-foreground">{label}</span>
      <div className="min-w-0 text-foreground @2xl/pr-summary:col-span-2 @2xl/pr-summary:row-start-2">
        {children}
      </div>
      {action ? (
        <div className="flex shrink-0 items-center @2xl/pr-summary:col-start-2 @2xl/pr-summary:row-start-1 @2xl/pr-summary:[&>button]:-me-1.25">
          {action}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Properties above the conversation, or in a rail beside it once the panel has the room. The rail
 * stays put while the conversation scrolls, so its height follows the size container around the scroller.
 */
export function PullRequestSummaryLayout({
  properties,
  footer,
  children,
}: {
  properties: ReactNode;
  /** Stays at the bottom of the conversation's column while it scrolls. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="@container/pr-summary">
      <div className="flex min-h-[100cqh] flex-col @2xl/pr-summary:grid @2xl/pr-summary:grid-cols-[minmax(0,1fr)_16rem] @4xl/pr-summary:grid-cols-[minmax(0,1fr)_19rem]">
        <section className="space-y-2 px-4 pt-1 pb-1 @2xl/pr-summary:sticky @2xl/pr-summary:top-0 @2xl/pr-summary:order-last @2xl/pr-summary:max-h-[100cqh] @2xl/pr-summary:space-y-6 @2xl/pr-summary:self-start @2xl/pr-summary:overflow-y-auto @2xl/pr-summary:pt-3 @2xl/pr-summary:pb-16">
          {properties}
        </section>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex-1">{children}</div>
          {footer ? <div className="sticky bottom-0 z-10 bg-background">{footer}</div> : null}
        </div>
      </div>
    </div>
  );
}

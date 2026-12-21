import { attachTabStripWheel } from "./tabStripWheel";
import { ThreadChipHoverCard } from "./ThreadChipHoverCard";
import { type AnyRouter, useLocation, useRouter } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { MessageSquareIcon, PlusIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useComposerDraftStore } from "../composerDraftStore";
import { isElectron } from "../env";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { resolveThreadActionProjectRef } from "../lib/chatThreadActions";
import { cn } from "../lib/utils";
import { useProject, useQuietThreadShell } from "../state/entities";
import {
  closeWorkspaceTab,
  isWorkspaceTabPage,
  openWorkspaceTab,
  useWorkspaceTabsStore,
  type WorkspacePageTab,
  type WorkspaceTab,
} from "../workspaceTabsStore";
import { COLLAPSED_SIDEBAR_TAB_STRIP_INSET_CLASS } from "../workspaceTitlebar";
import { ProjectFavicon } from "./ProjectFavicon";
import { PullRequestGlyph } from "./pullRequest/pullRequestIcons";
import { RunelayLogo } from "./RunelayMark";
import { SidebarEnvironmentPill } from "./sidebar/SidebarEnvironmentPill";
import { ThreadHoverCardTrigger } from "./ThreadHoverCard";
import { ThreadQuestionCard, ThreadQuestionDot, threadAsksQuestion } from "./ThreadQuestionCard";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

export function WorkspaceTabStrip({
  panelHostRef,
}: {
  panelHostRef: (node: HTMLDivElement | null) => void;
}) {
  const router = useRouter();
  const tabs = useWorkspaceTabsStore((state) => state.tabs);
  const activeKey = useWorkspaceTabsStore((state) => state.activeKey);
  const onTabPage = useLocation({ select: (location) => isWorkspaceTabPage(location.pathname) });
  const settingUp = useLocation({
    select: (location) => /^\/welcome\/?$/.test(location.pathname),
  });

  return (
    <div
      data-slot="workspace-tab-strip"
      className={cn(
        "hidden h-(--workspace-topbar-height) min-w-0 shrink-0 items-center gap-1 pe-(--workspace-controls-right,0px) has-[[data-right-panel-tabbar]]:pe-0 md:flex",
        COLLAPSED_SIDEBAR_TAB_STRIP_INSET_CLASS,
        isElectron && "drag-region",
      )}
    >
      <div className="me-2 hidden min-w-0 max-w-56 shrink-0 items-center [[data-sidebar-state=collapsed]_&]:flex">
        <SidebarEnvironmentPill />
      </div>
      <div
        ref={(node) => (node ? attachTabStripWheel(node) : undefined)}
        className="scrollbar-none flex min-w-0 items-center gap-1 overflow-x-auto overscroll-x-contain"
      >
        {(settingUp ? [] : tabs).map((tab) => {
          const props = { router, tab, active: onTabPage && tab.key === activeKey };
          return tab.kind === "page" ? (
            <PageTab key={tab.key} {...props} path={tab.path} />
          ) : (
            <ThreadTab key={tab.key} {...props} tab={tab} />
          );
        })}
      </div>
      {settingUp ? null : <NewTabButton />}
      <div
        ref={panelHostRef}
        className="ms-auto flex max-w-[55%] shrink-0 items-center empty:w-24"
      />
    </div>
  );
}

function NewTabButton() {
  const gt = useGT();
  const router = useRouter();
  const { activeThread, activeDraftThread, defaultProjectRef, handleNewThread } =
    useHandleNewThread();
  const openNewTab = () => {
    const projectRef = resolveThreadActionProjectRef({
      activeThread: activeThread ?? undefined,
      activeDraftThread,
      defaultProjectRef,
      handleNewThread,
    });
    void (projectRef
      ? handleNewThread(projectRef, { newTab: true })
      : router.navigate({ to: "/" }));
  };
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          aria-label={gt`New tab`}
          onClick={openNewTab}
          className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground outline-hidden [-webkit-app-region:no-drag] hover:bg-background hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-foreground/25"
        />
      }
      label={gt`New tab`}
      side="bottom"
    >
      <PlusIcon className="size-4" />
    </SharedTooltipTrigger>
  );
}

function ThreadTab({
  router,
  tab,
  active,
}: {
  readonly router: AnyRouter;
  readonly tab: Exclude<WorkspaceTab, { kind: "page" }>;
  readonly active: boolean;
}) {
  const gt = useGT();
  const thread = useQuietThreadShell(tab.threadRef);
  const draft = useComposerDraftStore((state) =>
    tab.kind === "draft" ? state.getDraftSession(tab.draftId) : null,
  );
  const source = thread ?? draft;
  const project = useProject(
    source ? { environmentId: source.environmentId, projectId: source.projectId } : null,
  );
  if (tab.kind === "draft" && source === null && !active) return null;
  return (
    <TabFrame
      preview={
        thread && tab.threadRef ? (
          <ThreadChipHoverCard
            threadRef={tab.threadRef}
            title={thread.title}
            project={project}
            iconFallbacks={[]}
            unreadable={false}
          />
        ) : null
      }
      question={
        thread !== null && tab.threadRef !== null && threadAsksQuestion(thread) ? (
          <ThreadQuestionCard
            key={tab.key}
            threadRef={tab.threadRef}
            title={thread.title}
            asksItself={thread.hasPendingUserInput}
          />
        ) : null
      }
      router={router}
      tab={tab}
      active={active}
      title={thread?.title ?? (tab.kind === "draft" ? gt`New thread` : gt`Thread`)}
      icon={
        project ? (
          <ProjectFavicon project={project} className="size-4" />
        ) : (
          <MessageSquareIcon className="size-3.5 shrink-0 text-muted-foreground" />
        )
      }
    />
  );
}

function PageTab({
  router,
  tab,
  active,
  path,
}: {
  readonly router: AnyRouter;
  readonly tab: WorkspaceTab;
  readonly active: boolean;
  readonly path: WorkspacePageTab;
}) {
  const gt = useGT();
  const pages: Record<WorkspacePageTab, { readonly title: string; readonly icon: ReactNode }> = {
    "/runelay": { title: "runelay", icon: <RunelayLogo className="size-4" /> },
    "/pull-requests": {
      title: gt`Pull requests`,
      icon: <PullRequestGlyph.pullRequest className="size-3.5 shrink-0" />,
    },
  };
  return <TabFrame router={router} tab={tab} active={active} {...pages[path]} />;
}

function revealTab(tab: HTMLDivElement | null) {
  tab?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function TabFrame({
  router,
  tab,
  active,
  title,
  icon,
  preview = null,
  question = null,
}: {
  readonly router: AnyRouter;
  readonly tab: WorkspaceTab;
  readonly active: boolean;
  readonly title: string;
  readonly icon: ReactNode;
  readonly preview?: ReactNode;
  readonly question?: ReactNode;
}) {
  const gt = useGT();
  const frame = (
    <div
      ref={active ? revealTab : undefined}
      data-active={active || undefined}
      className="group/tab relative flex h-8 min-w-24 max-w-64 shrink items-center rounded-lg text-sm font-medium text-muted-foreground transition-colors [-webkit-app-region:no-drag] hover:bg-background hover:text-foreground data-active:bg-background data-active:text-foreground"
      onAuxClick={(event) => {
        if (event.button === 1) void closeWorkspaceTab(router, tab.key);
      }}
    >
      <button
        type="button"
        aria-current={active ? "page" : undefined}
        onClick={() => void openWorkspaceTab(router, tab)}
        className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg px-2.5 text-start outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-foreground/25 group-data-active/tab:pe-7"
      >
        <span className="relative flex shrink-0 items-center">
          {icon}
          {question ? <ThreadQuestionDot className="absolute -end-0.5 -top-0.5" /> : null}
        </span>
        <span className="truncate">{title}</span>
      </button>
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 end-0 w-12 rounded-e-lg bg-linear-to-l from-background from-60% to-transparent opacity-0 group-focus-within/tab:opacity-100 group-hover/tab:opacity-100 group-data-active/tab:hidden"
      />
      <button
        type="button"
        aria-label={gt`Close ${{ title }}`}
        onClick={() => void closeWorkspaceTab(router, tab.key)}
        className="absolute end-1.5 flex size-5 cursor-pointer items-center justify-center rounded-md text-muted-foreground opacity-0 outline-hidden hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-foreground/25 group-hover/tab:opacity-100 group-data-active/tab:opacity-100"
      >
        <XIcon className="size-3.5" />
      </button>
    </div>
  );
  return question || preview ? (
    <ThreadHoverCardTrigger
      asking={Boolean(question)}
      card={question ?? preview}
      side="bottom"
      sideOffset={6}
      render={frame}
    />
  ) : (
    <SharedTooltipTrigger label={title} side="bottom" render={frame} />
  );
}

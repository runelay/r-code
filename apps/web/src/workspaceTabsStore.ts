import { EnvironmentId, type ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import type { AnyRouter } from "@tanstack/react-router";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { hasPendingKeys } from "./components/chat/pendingKeys";
import {
  composerDraftHasUserContent,
  type DraftId,
  useComposerDraftStore,
} from "./composerDraftStore";
import { readPullRequestListPreferences } from "./components/pullRequest/pullRequestListPreferences";
import { readThreadShell } from "./state/entities";
import { resolveThreadRouteTarget } from "./threadRoutes";

const MAX_TABS = 12;
const PAGE_TABS = ["/runelay", "/pull-requests"] as const;

export type WorkspacePageTab = (typeof PAGE_TABS)[number];

export type WorkspaceTab =
  | { readonly key: string; readonly kind: "thread"; readonly threadRef: ScopedThreadRef }
  | {
      readonly key: string;
      readonly kind: "draft";
      readonly draftId: DraftId;
      readonly threadRef: ScopedThreadRef | null;
    }
  | { readonly key: string; readonly kind: "page"; readonly path: WorkspacePageTab };

interface WorkspaceTabsState {
  readonly tabs: ReadonlyArray<WorkspaceTab>;
  readonly activeKey: string | null;
}

export const useWorkspaceTabsStore = create<WorkspaceTabsState>()(
  persist((): WorkspaceTabsState => ({ tabs: [], activeKey: null }), {
    name: "rbots:workspace-tabs:v1",
    version: 2,
    migrate: (persisted) => {
      const state = persisted as WorkspaceTabsState | null;
      const tabs = (state?.tabs ?? []).filter(
        (tab) => tab.kind !== "page" || PAGE_TABS.includes(tab.path),
      );
      return {
        tabs,
        activeKey: tabs.some((tab) => tab.key === state?.activeKey)
          ? (state?.activeKey ?? null)
          : null,
      };
    },
  }),
);

let openNextTabSeparately = false;

export function openNextInNewTab() {
  openNextTabSeparately = true;
}

function readDraftSession(draftId: DraftId) {
  return useComposerDraftStore.getState().getDraftSession(draftId);
}

function isOpenable(tab: WorkspaceTab): boolean {
  return (
    tab.kind !== "draft" ||
    readDraftSession(tab.draftId) !== null ||
    (tab.threadRef !== null && readThreadShell(tab.threadRef) !== null)
  );
}

function isEmptyDraft(draftId: DraftId): boolean {
  return (
    !hasPendingKeys(draftId) &&
    !composerDraftHasUserContent(useComposerDraftStore.getState().getComposerDraft(draftId))
  );
}

function tabForLocation(
  pathname: string,
  params: Record<string, string | undefined>,
): WorkspaceTab | null {
  const page = PAGE_TABS.find((path) => pathname === path || pathname === `${path}/`);
  if (page) return { key: `page:${page}`, kind: "page", path: page };
  const target = resolveThreadRouteTarget(params);
  if (target?.kind === "server") {
    const { environmentId, threadId } = target.threadRef;
    return {
      key: `thread:${environmentId}:${threadId}`,
      kind: "thread",
      threadRef: {
        environmentId: EnvironmentId.make(environmentId),
        threadId: ThreadId.make(threadId),
      },
    };
  }
  if (target?.kind === "draft") {
    const session = readDraftSession(target.draftId);
    return {
      key: `draft:${target.draftId}`,
      kind: "draft",
      draftId: target.draftId,
      threadRef: session
        ? { environmentId: session.environmentId, threadId: session.threadId }
        : null,
    };
  }
  return null;
}

function showTab(next: WorkspaceTab) {
  const separate = openNextTabSeparately;
  openNextTabSeparately = false;
  useWorkspaceTabsStore.setState((state) => {
    if (state.tabs.some((tab) => tab.key === next.key)) {
      return state.activeKey === next.key ? state : { ...state, activeKey: next.key };
    }
    const sentDraftIndex =
      next.kind === "thread"
        ? state.tabs.findIndex(
            (tab) => tab.kind === "draft" && tab.threadRef?.threadId === next.threadRef.threadId,
          )
        : -1;
    const activeIndex = state.tabs.findIndex((tab) => tab.key === state.activeKey);
    const active = state.tabs[activeIndex];
    const replaceIndex =
      sentDraftIndex !== -1
        ? sentDraftIndex
        : !separate && active?.kind === "draft" && isEmptyDraft(active.draftId)
          ? activeIndex
          : -1;
    if (replaceIndex !== -1) {
      return { tabs: state.tabs.with(replaceIndex, next), activeKey: next.key };
    }
    const tabs = state.tabs.toSpliced(
      activeIndex === -1 ? state.tabs.length : activeIndex + 1,
      0,
      next,
    );
    const overflow = tabs.length > MAX_TABS ? tabs.findIndex((tab) => tab.key !== next.key) : -1;
    return { tabs: overflow === -1 ? tabs : tabs.toSpliced(overflow, 1), activeKey: next.key };
  });
}

export function trackWorkspaceTabs(router: AnyRouter): () => void {
  const sync = () => {
    const tab = tabForLocation(
      router.state.location.pathname,
      router.state.matches.at(-1)?.params ?? {},
    );
    if (tab) showTab(tab);
  };
  sync();
  return router.subscribe("onResolved", sync);
}

export function openWorkspaceTab(router: AnyRouter, tab: WorkspaceTab): Promise<void> {
  if (tab.kind === "thread") {
    return router.navigate({ to: "/$environmentId/$threadId", params: tab.threadRef });
  }
  if (tab.kind === "draft") {
    if (tab.threadRef !== null && readDraftSession(tab.draftId) === null) {
      return router.navigate({ to: "/$environmentId/$threadId", params: tab.threadRef });
    }
    return router.navigate({ to: "/draft/$draftId", params: { draftId: tab.draftId } });
  }
  if (tab.path === "/pull-requests") {
    return router.navigate({ to: tab.path, search: readPullRequestListPreferences() });
  }
  return router.navigate({ to: tab.path });
}

export function isWorkspaceTabPage(pathname: string): boolean {
  return !/^\/(settings|usage)(\/|$)/.test(pathname);
}

export function removeSettledThreadTab(target: ScopedThreadRef) {
  useWorkspaceTabsStore.setState((state) => {
    const index = state.tabs.findIndex(
      (tab) =>
        tab.kind === "thread" &&
        tab.threadRef.environmentId === target.environmentId &&
        tab.threadRef.threadId === target.threadId,
    );
    if (index === -1) return state;
    return {
      tabs: state.tabs.toSpliced(index, 1),
      activeKey: state.tabs[index]?.key === state.activeKey ? null : state.activeKey,
    };
  });
}

export async function closeWorkspaceTab(router: AnyRouter, key: string): Promise<void> {
  const { tabs, activeKey } = useWorkspaceTabsStore.getState();
  const closing = tabs.find((tab) => tab.key === key);
  if (!closing) return;
  const openable = tabs.filter((tab) => tab.key === key || isOpenable(tab));
  const index = openable.indexOf(closing);
  const remaining = openable.toSpliced(index, 1);
  const neighbour = remaining[Math.min(index, remaining.length - 1)];
  const wasActive = activeKey === key;
  useWorkspaceTabsStore.setState({
    tabs: remaining,
    activeKey: wasActive ? (neighbour?.key ?? null) : activeKey,
  });
  if (wasActive && isWorkspaceTabPage(router.state.location.pathname)) {
    await (neighbour ? openWorkspaceTab(router, neighbour) : router.navigate({ to: "/" }));
  }
  if (neighbour && closing.kind === "draft" && isEmptyDraft(closing.draftId)) {
    const session = readDraftSession(closing.draftId);
    if (session && session.promotedTo == null) {
      useComposerDraftStore.getState().clearDraftThread(closing.draftId);
    }
  }
}

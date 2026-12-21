import { ChartNoAxesColumnIcon, MessagesSquareIcon, SettingsIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useGT } from "gt-react";
import { memo } from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";

import { useAtomValue } from "@effect/atom-react";
import { useHiddenNavigationEntries } from "../../hooks/useHiddenNavigationEntries";
import { RunelayGlyph } from "../RunelayMark";
import { hasMcpFailuresAtom } from "../../state/presentation";
import { cn } from "../../lib/utils";
import { usePullRequestsSupported } from "../../state/environments";
import {
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebarMobile,
  useSidebarVisibility,
} from "../ui/sidebar";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";
import { isSidebarUtilityPage, useNavigateToMainApp } from "./mainAppLocation";
import { SidebarThreadUndoNotice } from "./SidebarThreadUndoNotice";
import { SidebarHostPressureWarning } from "./SidebarHostPressureWarning";
import { SidebarProviderUpdatePill } from "./SidebarProviderUpdatePill";
import { SidebarUpdateArchitectureWarning, SidebarUpdatePill } from "./SidebarUpdatePill";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { SidebarEnvironmentPill } from "./SidebarEnvironmentPill";
import { observeResize } from "~/lib/observeResize";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export const SidebarChromeHeader = memo(function SidebarChromeHeader({
  isElectron,
}: {
  isElectron: boolean;
}) {
  const gt = useGT();

  return (
    <div
      className={cn(
        "relative flex h-[var(--workspace-topbar-height)] shrink-0 flex-row items-center gap-2 pr-2",
        isElectron && "drag-region",
      )}
    >
      <div className="relative top-[calc(var(--workspace-controls-top)-env(safe-area-inset-top))] z-10 ml-[calc(var(--workspace-controls-left)-env(safe-area-inset-left))] flex shrink-0 items-center md:hidden">
        <SidebarTrigger
          variant="ghost"
          className="relative top-auto translate-y-0"
          aria-label={gt`Toggle main sidebar`}
        />
      </div>
      <div className="relative z-10 flex h-8 min-w-0 flex-1 items-center justify-between gap-1">
        <div className="ml-[var(--workspace-titlebar-content-left)] hidden min-w-0 items-center md:flex">
          <SidebarEnvironmentPill />
        </div>
      </div>
    </div>
  );
});

export function SidebarBrandWidthProbe({
  onWidthChange,
}: {
  onWidthChange: (width: number) => void;
}) {
  const observeWidth = (probe: HTMLDivElement) => {
    return observeResize(probe, ([entry]) => {
      if (entry) onWidthChange(entry.borderBoxSize[0]?.inlineSize ?? probe.offsetWidth);
    });
  };

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none invisible fixed top-0 left-0 flex w-max border-r border-transparent pr-3"
      ref={observeWidth}
    >
      <div className="ml-[var(--workspace-titlebar-content-left)] flex gap-1">
        <div className="w-40" />
      </div>
    </div>
  );
}

function SidebarUtilityItem({
  icon,
  label,
  isActive = false,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  isActive?: boolean;
  onClick: () => void;
}) {
  return (
    <SidebarMenuItem className="shrink-0">
      <SharedTooltipTrigger
        render={
          <SidebarMenuButton aria-label={label} isActive={isActive} onClick={onClick} size="icon">
            {icon}
          </SidebarMenuButton>
        }
        label={label}
        side="right"
      />
    </SidebarMenuItem>
  );
}

export const SidebarRailNav = memo(function SidebarRailNav() {
  const navigate = useNavigate();
  const navigateToMainApp = useNavigateToMainApp();
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const isOnUtilityPage = useLocation({
    select: (location) => isSidebarUtilityPage(location.pathname),
  });
  const hasMcpFailures = useAtomValue(hasMcpFailuresAtom);
  const pullRequestsSupported = usePullRequestsSupported();
  const [hiddenEntries] = useHiddenNavigationEntries();
  const closeMobileSidebar = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
  };
  const handlePullRequestsClick = () => {
    closeMobileSidebar();
    void navigate({
      to: "/pull-requests",
      search: readPullRequestListPreferences(),
    });
  };
  const handleSettingsClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/settings" });
  };

  const isOnRunelayPage = useLocation({
    select: (location) => location.pathname === "/runelay",
  });
  const handleRunelayClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/runelay" });
  };

  const handleUsageClick = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
    void navigate({ to: "/usage" });
  };

  const handleBackClick = () => {
    closeMobileSidebar();
    void navigateToMainApp();
  };

  return (
    <nav className="hidden w-12 shrink-0 flex-col items-center pb-2 md:flex">
      <SidebarMenu className="w-auto items-center">
        <SidebarUtilityItem
          icon={<MessagesSquareIcon />}
          label={gt({ context: "sidebar section" })`Threads`}
          isActive={!isOnUtilityPage}
          onClick={handleBackClick}
        />
        {pullRequestsSupported && !hiddenEntries.includes("pullRequests") ? (
          <SidebarUtilityItem
            icon={<PullRequestGlyph.pullRequest />}
            label={gt`Pull requests`}
            onClick={handlePullRequestsClick}
          />
        ) : null}
        <SidebarUtilityItem
          icon={<RunelayGlyph />}
          label="runelay"
          isActive={isOnRunelayPage}
          onClick={handleRunelayClick}
        />
        {!hiddenEntries.includes("usage") ? (
          <SidebarUtilityItem
            icon={<ChartNoAxesColumnIcon />}
            label={gt`Usage`}
            onClick={handleUsageClick}
          />
        ) : null}
      </SidebarMenu>
      <SidebarMenu className="mt-auto w-auto items-center">
        <SidebarHostPressureWarning />
        <SidebarUpdatePill />
        <SidebarUtilityItem
          icon={
            <>
              <SettingsIcon />
              {hasMcpFailures ? (
                <span
                  aria-hidden
                  className="absolute right-1 top-1 size-2 rounded-full bg-warning ring-2 ring-sidebar"
                />
              ) : null}
            </>
          }
          label={gt`Settings`}
          onClick={handleSettingsClick}
        />
      </SidebarMenu>
    </nav>
  );
});

export function SidebarCollapsedRail() {
  const visible = useSidebarVisibility();
  return (
    <div
      inert={visible}
      className="fixed inset-y-0 start-0 z-0 hidden w-(--sidebar-width-icon) bg-(--app-shell) pt-(--workspace-topbar-height) text-sidebar-foreground md:flex"
    >
      <SidebarRailNav />
    </div>
  );
}

export const SidebarChromeFooter = memo(function SidebarChromeFooter() {
  return (
    <SidebarFooter className="@container empty:hidden">
      <SidebarProviderUpdatePill />
      <SidebarUpdateArchitectureWarning />
      <SidebarMenu className="flex-row items-center empty:hidden">
        <SidebarThreadUndoNotice />
      </SidebarMenu>
    </SidebarFooter>
  );
});

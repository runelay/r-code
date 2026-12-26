import { observeResize } from "~/lib/observeResize";
import { workspaceAreaProps, requestWorkspaceContentFocus } from "../lib/workspaceFocus";
import {
  Outlet,
  createFileRoute,
  useLocation,
  useMatches,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { T, useGT, useMessages, Var } from "gt-react";
import { resolveEventKeys } from "@t3tools/shared/keybindings";
import { ChevronLeftIcon, RotateCcwIcon, XIcon } from "~/components/appIcons";
import { Button } from "../components/ui/button";
import { closeOpenPopups } from "../components/ui/open-popups";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { useSidebarVisibility } from "../components/ui/sidebar";
import { GeneralSettingsPanel, useSettingsRestore } from "../components/settings/SettingsPanels";

import { getCommandPaletteOpener } from "../commandPaletteStore";
import { isElectron } from "../env";
import { registerCommands } from "../shortcuts/dispatcher";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { useCloseAppModal } from "../components/sidebar/mainAppLocation";
import { SettingsList, SettingsSlot } from "../components/settings/SettingsColumn";
import { SettingsStepFrame, prefersReducedMotion } from "../components/settings/SettingsSteps";
import { SETTINGS_LABEL, settingsPageLabel } from "../components/settings/settingsPageLabels";
import {
  SettingsScopeProvider,
  useSettingsScope,
} from "../components/settings/SettingsScopeContext";
import { useEnvironments } from "../state/environments";
import { SettingsScopeNotice } from "../components/settings/SettingsScopeNotice";
import { SETTINGS_DEVICE_ONLY_PATHS } from "../components/settings/SettingsScopeSentence";
import {
  SettingsLoadingNotice,
  SettingsPageContainer,
} from "../components/settings/settingsLayout";
import { useRenderedSettingsPathname } from "../components/settings/useRenderedSettingsPathname";
import {
  redirectSettingsEntry,
  retainSettingsScope,
  validateSettingsRouteSearch,
} from "../components/settings/settingsScopeNavigation";
import {
  getSettingsSearchTargetScope,
  getThreadAutoSettlementSearchAvailability,
  isSettingsSearchScopeAvailable,
  type SettingsPath,
} from "../components/settings/settingsSearch";

function RestoreDeviceDefaultsButton({ onRestored }: { onRestored: () => void }) {
  const { changedSettingLabels, restoreDefaults } = useSettingsRestore(onRestored);
  return (
    <Button
      size="xs"
      variant="ghost"
      disabled={changedSettingLabels.length === 0}
      onClick={() => void restoreDefaults()}
    >
      <RotateCcwIcon className="size-3.5" />
      <span className="max-sm:sr-only">
        <T>Restore device defaults</T>
      </span>
    </Button>
  );
}

function SettingsScopeBoundary({ pathname, children }: { pathname: string; children: ReactNode }) {
  const { scope, connectedEnvironments, configPending } = useSettingsScope();
  const { environments } = useEnvironments();
  const gt = useGT();
  const m = useMessages();
  // A pending navigation's hash targets the page still loading, not the one on screen.
  const hash = useLocation({
    select: (location) => (location.pathname === pathname ? location.hash : ""),
  });
  const searchTarget = getSettingsSearchTargetScope(hash);
  const targetAvailability = searchTarget?.requiresThreadAutoSettlement
    ? getThreadAutoSettlementSearchAvailability(environments, scope)
    : null;
  if (
    scope.kind !== "unavailable" &&
    !configPending &&
    searchTarget &&
    targetAvailability &&
    !targetAvailability.isTargetAvailable
  ) {
    return (
      <SettingsScopeNotice
        target="environment"
        targetId={hash}
        eligibleEnvironmentIds={targetAvailability.eligibleEnvironmentIds}
      >
        {targetAvailability.eligibleEnvironmentIds.length > 0
          ? gt`${{ title: m(searchTarget.title) }} requires a supporting environment. Choose one to continue.`
          : gt`${{ title: m(searchTarget.title) }} requires a supporting environment. Connect or update an environment to continue.`}
      </SettingsScopeNotice>
    );
  }
  if (
    scope.kind !== "unavailable" &&
    searchTarget &&
    !isSettingsSearchScopeAvailable(searchTarget.scope, scope.kind)
  ) {
    const target =
      searchTarget.scope === "environment" ||
      searchTarget.scope === "project" ||
      searchTarget.scope === "checkout"
        ? searchTarget.scope
        : "all";
    return (
      <SettingsScopeNotice target={target} targetId={hash}>
        {gt`${{ title: m(searchTarget.title) }} is not available for the selected target. Choose its owning scope to continue.`}
      </SettingsScopeNotice>
    );
  }
  if (SETTINGS_DEVICE_ONLY_PATHS.has(pathname) || pathname === "/settings/projects") {
    return children;
  }
  if (scope.kind === "unavailable")
    return (
      <SettingsPageContainer>
        <p className="text-sm text-muted-foreground">{scope.message}</p>
      </SettingsPageContainer>
    );
  if (scope.kind === "environment" && configPending) {
    return (
      <SettingsPageContainer>
        <SettingsLoadingNotice />
      </SettingsPageContainer>
    );
  }
  if (scope.kind === "environment" && connectedEnvironments.length === 0) {
    return (
      <SettingsPageContainer>
        <p className="text-sm text-muted-foreground">
          <T>
            Reconnect <Var>{scope.label}</Var> to change its settings.
          </T>
        </p>
      </SettingsPageContainer>
    );
  }
  return children;
}

// Detail pages linked from another page go back to it.
const SETTINGS_DETAIL_PAGE_PARENTS: Readonly<Record<string, "/settings" | SettingsPath>> = {
  "/settings/diagnostics": "/settings/maintenance",
  "/settings/open-source-licenses": "/settings/about",
};

/** Keep categories next to the current page when the pane has room for both. */
function SettingsContentLayout() {
  const gt = useGT();
  const m = useMessages();
  const router = useRouter();
  const navigate = useNavigate();
  const closeSettings = useCloseAppModal();
  const contentArea = workspaceAreaProps("settings", 1, gt`Settings content`);
  const pathname = useRenderedSettingsPathname();
  const normalizedPathname = pathname.replace(/\/+$/, "");
  const isList = normalizedPathname === "/settings";
  const { search, environment } = useSettingsScope();
  const contentScopeKey =
    pathname === "/settings/diagnostics" ||
    pathname === "/settings/providers" ||
    pathname === "/settings/tools"
      ? environment?.environmentId
      : JSON.stringify(search);
  const [restoreSignal, setRestoreSignal] = useState(0);
  // Kept here so a page opened from the results comes back to them.
  const [query, setQuery] = useState("");
  const paneRef = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  // With both navigation columns visible, leave room for the full settings page.
  const splitMinWidth = useSidebarVisibility() ? 1280 : 1024;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- size follows the available pane after resizing the app sidebar
  useLayoutEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    const measure = () => setWide(pane.clientWidth >= splitMinWidth);
    measure();
    return observeResize(pane, measure);
  }, [splitMinWidth]);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const focusSearchOnListRef = useRef(false);
  // History entries past this one were opened inside settings; Back and Esc step through them.
  const [openIndex] = useState(() => router.state.location.state.__TSR_index);
  const [opener] = useState(
    () =>
      getCommandPaletteOpener() ??
      (document.activeElement instanceof HTMLElement ? document.activeElement : null),
  );
  const pageLabel = settingsPageLabel(normalizedPathname);
  // A provider opened from the providers list: its own step, which goes back to that list.
  const providerInstanceId = useMatches({
    select: (matches) => {
      const match = matches.at(-1);
      return match?.routeId === "/_chat/settings/providers" ? match.search.instanceId : undefined;
    },
  });
  const parentPath = providerInstanceId
    ? "/settings/providers"
    : (SETTINGS_DETAIL_PAGE_PARENTS[normalizedPathname] ?? "/settings");
  const backLabel =
    parentPath === "/settings" ? m(SETTINGS_LABEL) : m(settingsPageLabel(parentPath) ?? "");

  const leaveSettings = () => {
    // Closing unmounts a focused field without a blur; blur first so commit-on-blur rows commit.
    blurFocusedWithin(paneRef.current);
    void closeSettings();
    requestAnimationFrame(() => {
      if (opener?.isConnected && opener !== document.body && !opener.closest("[inert]")) {
        opener.focus({ preventScroll: true });
      } else {
        requestWorkspaceContentFocus();
      }
    });
  };
  const goBack = () => {
    if (router.state.location.state.__TSR_index > openIndex) {
      router.history.back();
      return;
    }
    if (providerInstanceId) {
      void navigate({
        from: "/settings/providers",
        to: "/settings/providers",
        search: (previous) => ({ ...previous, instanceId: undefined }),
        hash: "",
        replace: true,
      });
      return;
    }
    void navigate({ to: parentPath, hash: "", replace: true });
  };
  const focusSearch = () => {
    if (isList || wide) {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
      return;
    }
    focusSearchOnListRef.current = true;
    void navigate({ to: "/settings", hash: "", state: { settingsFromList: true } });
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focuses the pane on open, as the modal it replaces did; popups opened before it would stay drawn over it
  useEffect(() => {
    closeOpenPopups();
    paneRef.current?.focus({ preventScroll: true });
  }, []);

  const stepKey = `${normalizedPathname}:${providerInstanceId ?? ""}`;
  const stepDepth = isList
    ? 0
    : providerInstanceId || normalizedPathname in SETTINGS_DETAIL_PAGE_PARENTS
      ? 2
      : 1;
  // A provider's own step keeps the providers title; its first section names the provider.
  const showBack = !isList && (!wide || stepDepth > 1);
  const paneTitle = isList || !pageLabel ? m(SETTINGS_LABEL) : m(pageLabel);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focuses the search field once the list renders after a search shortcut on a page
  useEffect(() => {
    if (!isList || !focusSearchOnListRef.current) return;
    focusSearchOnListRef.current = false;
    searchInputRef.current?.focus();
  }, [isList]);

  // Leaving a page unmounts a focused field during a commit, when React no longer delivers its
  // blur, so commit-on-blur rows would drop what was typed. Blur text fields before the
  // navigation renders; other controls keep their focus. Not onBeforeNavigate: the router skips
  // it while a past redirect is still recorded.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- router listener that blurs a field before navigation unmounts it
  useEffect(
    () =>
      router.subscribe("onBeforeLoad", ({ pathChanged }) => {
        const focused = document.activeElement;
        if (pathChanged && focused?.matches("input, textarea, [contenteditable]")) {
          blurFocusedWithin(paneRef.current);
        }
      }),
    [router],
  );

  // Esc goes back one step: out of a search, from a page to the step it came from, and from the
  // list out of settings. It observes after every other scope, so menus, dialogs and fields that
  // use Esc keep it.
  const onEscape = useEffectEvent(() => {
    if ((isList || wide) && query) {
      setQuery("");
      return;
    }
    if (showBack) {
      goBack();
      return;
    }
    leaveSettings();
  });
  const onSearchShortcut = useEffectEvent(focusSearch);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the pane's Esc and search shortcuts with the app's key dispatcher
  useEffect(() => {
    const ownsKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (target === document.body) return true;
      return (
        target instanceof Element &&
        paneRef.current?.contains(target) === true &&
        target.closest(PANE_KEY_OWNER_SELECTOR) === null
      );
    };
    return registerCommands(
      {},
      {
        observe: (event, consumed) => {
          if (consumed || event.repeat || event.isComposing || event.keyCode === 229) return;
          if (event.key === "Escape") {
            if (!ownsKey(event)) return;
            event.preventDefault();
            onEscape();
            return;
          }
          const eventKeys = resolveEventKeys(event);
          const isFindShortcut =
            eventKeys.has("f") &&
            (event.metaKey || event.ctrlKey) &&
            !event.altKey &&
            !event.shiftKey;
          // Shift is allowed only when the layout types "/" with it (German Shift+7); Shift on
          // the physical Slash key types "?" or "," instead.
          const isSlashShortcut =
            eventKeys.has("/") &&
            (event.key === "/" || !event.shiftKey) &&
            !event.metaKey &&
            !event.ctrlKey &&
            !event.altKey;
          if (!isFindShortcut && !isSlashShortcut) return;
          if (!ownsKey(event)) return;
          const target = event.target;
          if (
            isSlashShortcut &&
            target instanceof HTMLElement &&
            (target.tagName === "INPUT" ||
              target.tagName === "TEXTAREA" ||
              target.isContentEditable)
          ) {
            return;
          }
          event.preventDefault();
          onSearchShortcut();
        },
      },
    );
  }, []);

  return (
    <div
      ref={paneRef}
      {...contentArea}
      tabIndex={-1}
      role="region"
      aria-label={gt`Settings`}
      // Keyboard guards that skip dialogs exempt this, because settings owns its shortcuts.
      data-app-modal=""
      data-settings-pane=""
      className="absolute inset-0 z-40 flex min-h-0 flex-col bg-background text-foreground outline-none"
    >
      <FocusPaneOnStep key={stepKey} paneRef={paneRef} />
      <WorkspacePageHeader electron={isElectron}>
        <h1 data-settings-pane-title="" className="min-w-0 flex-1">
          {showBack ? (
            <button
              type="button"
              data-settings-page-back=""
              aria-label={gt`Back to ${{ page: backLabel }}`}
              onClick={goBack}
            >
              <ChevronLeftIcon aria-hidden />
              <SettingsPaneTitle text={wide ? backLabel : paneTitle} />
            </button>
          ) : (
            <SettingsPaneTitle text={m(SETTINGS_LABEL)} />
          )}
        </h1>
        <SharedTooltipTrigger
          render={
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={gt`Close settings`}
              data-settings-pane-close=""
              onClick={leaveSettings}
            />
          }
          label={gt`Close (Esc)`}
          side="bottom"
        >
          <XIcon />
        </SharedTooltipTrigger>
      </WorkspacePageHeader>
      <div className="flex min-h-0 flex-1" data-settings-split={wide || undefined}>
        {wide ? (
          <div
            data-settings-categories=""
            className="flex w-60 shrink-0 flex-col border-e border-border/60"
          >
            <SettingsList
              query={query}
              onQueryChange={setQuery}
              searchInputRef={searchInputRef}
              currentPage={
                isList ? "/settings/general" : stepDepth > 1 ? parentPath : normalizedPathname
              }
            />
          </div>
        ) : null}
        <SettingsStepFrame stepKey={stepKey} depth={stepDepth}>
          {isList && !wide ? (
            <SettingsList query={query} onQueryChange={setQuery} searchInputRef={searchInputRef} />
          ) : (
            <>
              {/* The search field's place on the list: the page's own actions, if it has any. */}
              <SettingsSlot>
                {wide ? (
                  <h2 className="me-auto min-w-0 truncate text-sm font-medium">
                    {isList ? m(settingsPageLabel("/settings/general") ?? "") : paneTitle}
                  </h2>
                ) : null}
                {isList || normalizedPathname === "/settings/general" ? (
                  <RestoreDeviceDefaultsButton
                    onRestored={() => setRestoreSignal((value) => value + 1)}
                  />
                ) : null}
              </SettingsSlot>
              <div
                key={`${contentScopeKey}:${restoreSignal}`}
                className="min-h-0 flex flex-1 flex-col"
              >
                <SettingsScopeBoundary pathname={isList ? "/settings/general" : pathname}>
                  {isList ? <GeneralSettingsPanel /> : <Outlet />}
                </SettingsScopeBoundary>
              </div>
            </>
          )}
        </SettingsStepFrame>
      </div>
    </div>
  );
}

/**
 * The pane's title. A new step's name fades in over the old one in the same place; under reduced
 * motion it is swapped at once.
 */
function SettingsPaneTitle({ text }: { text: string }) {
  const [shown, setShown] = useState<{ text: string; previous: string | null }>({
    text,
    previous: null,
  });
  if (shown.text !== text) {
    setShown({ text, previous: prefersReducedMotion() ? null : shown.text });
  }
  const entering = shown.previous !== null;
  return (
    <span data-settings-title-label="">
      <span key={shown.text} data-settings-title-text={entering ? "enter" : ""}>
        {shown.text}
      </span>
      {shown.previous !== null ? (
        <span
          key={`was:${shown.previous}`}
          aria-hidden
          data-settings-title-text="leave"
          onAnimationEnd={() => setShown((current) => ({ ...current, previous: null }))}
        >
          {shown.previous}
        </span>
      ) : null}
    </span>
  );
}

/**
 * A step replaces the one that held focus. Focus the pane, as on open, before focus recovery
 * picks a control on the new step: that control would show its tooltip, which takes the next Esc.
 */
function FocusPaneOnStep({ paneRef }: { paneRef: RefObject<HTMLDivElement | null> }) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves focus lost with the previous step to the pane in the commit that removed it
  useLayoutEffect(() => {
    const focused = document.activeElement;
    // The back step stays in the header on the list, inert: focus on it is lost focus too.
    if (focused === null || focused === document.body || focused.closest("[inert]") !== null) {
      paneRef.current?.focus({ preventScroll: true });
    }
  }, [paneRef]);
  return null;
}

// Layers inside the pane that own their keys. A trigger owns them while its menu, picker or
// popover is expanded; a focused control showing only its tooltip does not.
const PANE_KEY_OWNER_SELECTOR =
  '[role="dialog"]:not([data-app-modal]), [role="alertdialog"], [aria-modal="true"]:not([data-app-modal]), [data-slot$="popup"]:not([data-app-modal]), [role="menu"], [role="listbox"], [data-popup-open][aria-expanded="true"], [data-context-menu="true"], [data-keybinding-capture]';

function blurFocusedWithin(container: HTMLElement | null) {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && container?.contains(focused)) focused.blur();
}

function SettingsRouteLayout() {
  const rawSearch = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();
  const pathname = useRenderedSettingsPathname();
  return (
    <SettingsScopeProvider
      search={rawSearch}
      singleEnvironment={
        pathname === "/settings/providers" ||
        pathname === "/settings/secrets" ||
        pathname === "/settings/tools"
      }
      deviceOnly={SETTINGS_DEVICE_ONLY_PATHS.has(pathname)}
      onChange={(next) => {
        // Send every axis so retain middleware recognizes "all" as an explicit target.
        void navigate({
          // Read at call time: subscribing would hand every scope consumer a new context value on
          // each click. A pending navigation's target wins over the page still on screen.
          to: router.state.location.pathname,
          search: () => ({
            project: next.project,
            machine: next.machine,
            checkout: next.checkout,
          }),
          hash: "",
          resetScroll: false,
        });
      }}
    >
      <SettingsContentLayout />
    </SettingsScopeProvider>
  );
}

export const Route = createFileRoute("/_chat/settings")({
  validateSearch: validateSettingsRouteSearch,
  search: { middlewares: [retainSettingsScope] },
  beforeLoad: redirectSettingsEntry,
  component: SettingsRouteLayout,
});

import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages, part, plural } from "gt-react";
import {
  lazy,
  Suspense,
  useDeferredValue,
  useLayoutEffect,
  useRef,
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import {
  ArchiveIcon,
  BotIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  FileDiffIcon,
  FolderTreeIcon,
  GitBranchIcon,
  GlobeIcon,
  InfoIcon,
  KeyboardIcon,
  KeyRoundIcon,
  MessageSquareTextIcon,
  MessagesSquareIcon,
  MicIcon,
  PaletteIcon,
  PanelsTopLeftIcon,
  PlugIcon,
  SearchIcon,
  ServerIcon,
  Settings2Icon,
  ShieldCheckIcon,
  SmartphoneIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";

import { cn } from "../../lib/utils";
import { mcpFailuresByEnvironmentAtom } from "../../state/presentation";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsScopeSentence } from "./SettingsScopeSentence";
import {
  searchSettings,
  revealSettingsSearchTarget,
  settingsNavGroups,
  SETTINGS_NAV_LABELS,
  SETTINGS_SECTION_LABELS,
  type SettingsPath,
  type SettingsSearchItem,
} from "./settingsSearch";
import { SETTINGS_PAGE_SUMMARIES } from "./settingsPageSummaries";
import {
  useAvailableSettingsSearchItems,
  useHasMcpGatewayEnvironment,
  useHasSecretProvidersEnvironment,
} from "./useAvailableSettingsSearchItems";
import { useSettingsSectionPrefetch } from "./useSettingsSectionPrefetch";
import "./SettingsColumn.css";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** Set on a page opened from the settings list, so Esc and Back return to the list. */
    settingsFromList?: boolean;
  }
}

const T3ConnectSidebarSignIn = lazy(() =>
  import("../clerk/T3ConnectSidebarSignIn").then((module) => ({
    default: module.T3ConnectSidebarSignIn,
  })),
);
const T3ConnectSidebarAvatar = lazy(() =>
  import("../clerk/T3ConnectSidebarSignIn").then((module) => ({
    default: module.T3ConnectSidebarAvatar,
  })),
);

/**
 * Pages made of plain rows. A search mounts the page itself and shows only the matching rows, so
 * every result is changed with the page's own control. Other pages (providers, environments,
 * keybindings and the like) hold content that is not a row; their results open the page.
 */
// One muted glyph per page, so the list can be scanned by shape as well as by name.
const SETTINGS_PAGE_ICONS: Readonly<
  Record<SettingsPath, ComponentType<{ "aria-hidden"?: boolean }>>
> = {
  "/settings/general": Settings2Icon,
  "/settings/diagnostics": WrenchIcon,
  "/settings/voice": MicIcon,
  "/settings/appearance": PaletteIcon,
  "/settings/chat": MessageSquareTextIcon,
  "/settings/diffs": FileDiffIcon,
  "/settings/projects": PanelsTopLeftIcon,
  "/settings/keybindings": KeyboardIcon,
  "/settings/providers": BotIcon,
  "/settings/tools": PlugIcon,
  "/settings/threads": MessagesSquareIcon,
  "/settings/browser": GlobeIcon,
  "/settings/devices": SmartphoneIcon,
  "/settings/source-control": GitBranchIcon,
  "/settings/worktrees": FolderTreeIcon,
  "/settings/connections": ServerIcon,
  "/settings/access": ShieldCheckIcon,
  "/settings/secrets": KeyRoundIcon,
  "/settings/maintenance": WrenchIcon,
  "/settings/about": InfoIcon,
  "/settings/archived": ArchiveIcon,
};

function SettingsPageIcon({ path }: { path: SettingsPath }) {
  const Icon = SETTINGS_PAGE_ICONS[path];
  return <Icon aria-hidden />;
}

const ROW_PAGES: Partial<Record<SettingsPath, ComponentType>> = {
  "/settings/general": lazy(() =>
    import("./SettingsPanels").then((module) => ({ default: module.GeneralSettingsPanel })),
  ),
  "/settings/appearance": lazy(() =>
    import("./AppearanceSettingsPanel").then((module) => ({
      default: module.AppearanceSettingsPanel,
    })),
  ),
  "/settings/chat": lazy(() =>
    import("./SettingsPanels").then((module) => ({ default: module.ChatSettingsPanel })),
  ),
  "/settings/diffs": lazy(() =>
    import("./SettingsPanels").then((module) => ({ default: module.DiffsSettingsPanel })),
  ),
  "/settings/threads": lazy(() =>
    import("./SettingsPanels").then((module) => ({ default: module.ThreadsSettingsPanel })),
  ),
  "/settings/maintenance": lazy(() =>
    import("./SettingsPanels").then((module) => ({ default: module.MaintenanceSettingsPanel })),
  ),
  "/settings/voice": lazy(() =>
    import("./VoiceSettingsPanel").then((module) => ({ default: module.VoiceSettingsPanel })),
  ),
  "/settings/browser": lazy(() =>
    import("./IntegrationsSettings").then((module) => ({
      default: module.BrowserSettingsPanel,
    })),
  ),
  "/settings/worktrees": lazy(() =>
    import("./WorktreesSettings").then((module) => ({ default: module.WorktreesSettingsPanel })),
  ),
  "/settings/source-control": lazy(() =>
    import("./SourceControlSettings").then((module) => ({
      default: module.SourceControlSettingsPanel,
    })),
  ),
};

function useOpenSettingsPage() {
  const navigate = useNavigate();
  return ({ to, hash }: { readonly to: SettingsPath; readonly hash?: string }) => {
    if (hash) revealSettingsSearchTarget(hash);
    void navigate({
      to,
      hash: hash ?? "",
      hashScrollIntoView: false,
      state: { settingsTargetHighlight: true, settingsFromList: true },
    });
  };
}

/** The settings list: a search field over the settings pages, or over what it finds. */
export function SettingsList({
  query,
  onQueryChange,
  searchInputRef,
  currentPage,
}: {
  currentPage?: string | undefined;
  query: string;
  onQueryChange: (query: string) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
}) {
  const gt = useGT();
  const resultsRef = useRef<HTMLDivElement>(null);
  const searching = query.trim().length > 0;

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape" && query) {
      event.preventDefault();
      event.stopPropagation();
      onQueryChange("");
      return;
    }
    // The results are controls, not options: move into them.
    if (event.key === "ArrowDown" || (event.key === "Enter" && searching)) {
      const first = resultsRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      if (!first) return;
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <>
      <SettingsSlot>
        <div data-settings-list-search="">
          <SearchIcon aria-hidden />
          {/* Native search inputs clear on Escape even during IME composition. */}
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onChange={(event) => onQueryChange(event.currentTarget.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder={gt`Search`}
            aria-label={gt`Search settings`}
            aria-controls={searching ? "settings-search-results" : undefined}
            autoComplete="off"
            spellCheck={false}
          />
          {searching ? (
            <Button
              type="button"
              size="icon-micro"
              variant="ghost-muted"
              aria-label={gt`Clear settings search`}
              onClick={() => {
                onQueryChange("");
                searchInputRef.current?.focus();
              }}
            >
              <XIcon />
            </Button>
          ) : (
            <Kbd>/</Kbd>
          )}
        </div>
      </SettingsSlot>
      <div
        className="topbar-scroll-fade scrollbar-gutter-both flex min-h-0 flex-1 flex-col overflow-y-auto"
        data-settings-list-scroll=""
      >
        <div className="mx-auto flex w-full max-w-2xl flex-col px-4 pt-2 pb-12">
          {searching ? (
            <SettingsSearchResults query={query} resultsRef={resultsRef} />
          ) : (
            <SettingsHome currentPage={currentPage} />
          )}
        </div>
      </div>
    </>
  );
}

/**
 * The row under the header that every step shares: the search field on the list, a page's own
 * actions on a page. Same place and height on each, so a step's first row starts where the
 * list's did. It keeps the scroll areas' gutters, so it lines up with their column.
 */
export function SettingsSlot({ children }: { children?: ReactNode }) {
  return (
    <div data-settings-slot="" className="scrollbar-gutter-both shrink-0 overflow-hidden">
      <div className="mx-auto flex w-full max-w-2xl flex-col px-4 pt-2">
        <div data-settings-slot-row="">{children}</div>
      </div>
    </div>
  );
}

const FOLDED_SELECTOR = '[hidden], [data-slot="collapsible-panel"]:not([data-open])';

const FOCUSABLE_SELECTOR =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])';

/** Before typing: one row per page, in the order the old navigation had, each with its state. */
function SettingsHome({ currentPage }: { currentPage: string | undefined }) {
  const gt = useGT();
  const m = useMessages();
  const { scope } = useSettingsScope();
  const openPage = useOpenSettingsPage();
  const navigate = useNavigate();
  const mcpIssues = useAtomValue(mcpFailuresByEnvironmentAtom);
  const groups = settingsNavGroups(
    useHasSecretProvidersEnvironment(),
    useHasMcpGatewayEnvironment(),
  );

  return (
    <div data-settings-list="home" className="flex flex-col">
      {scope.kind !== "all" ? (
        <div data-settings-list-scope="">
          <SettingsScopeSentence />
        </div>
      ) : null}
      {mcpIssues.map(({ environmentId, label, failures }) => {
        const count = new Set(
          failures.map(({ definedBy, projectId, name }) =>
            JSON.stringify([definedBy, projectId, name]),
          ),
        ).size;
        const message = gt`${plural(
          { count },
          {
            one: part`${{ count }} MCP server needs attention`,
            other: part`${{ count }} MCP servers need attention`,
          },
        )}`;
        return (
          <SettingsLinkRow
            key={environmentId}
            returnKey={`mcp:${environmentId}`}
            icon={<CircleAlertIcon data-settings-list-warning="" />}
            title={message}
            detail={mcpIssues.length > 1 ? label : undefined}
            onOpen={() =>
              void navigate({
                to: "/settings/tools",
                search: { machine: environmentId },
                state: { settingsFromList: true },
              })
            }
          />
        );
      })}
      <nav aria-label={gt`Settings pages`} className="flex flex-col">
        {groups.map((group) =>
          group.paths.length > 0 ? (
            <div key={group.heading} data-settings-list-group="">
              {group.paths.map((path) => (
                <SettingsLinkRow
                  key={path}
                  returnKey={path}
                  icon={<SettingsPageIcon path={path} />}
                  title={m(SETTINGS_NAV_LABELS[path])}
                  current={currentPage === path}
                  value={currentPage ? null : <SettingsPageSummary path={path} />}
                  onOpen={() => openPage({ to: path })}
                  prefetch={path}
                />
              ))}
            </div>
          ) : null,
        )}
      </nav>
      <div data-settings-list-account="">
        <Suspense fallback={null}>
          <T3ConnectSidebarSignIn />
        </Suspense>
        <Suspense fallback={null}>
          <T3ConnectSidebarAvatar />
        </Suspense>
      </div>
    </div>
  );
}

function SettingsPageSummary({ path }: { path: SettingsPath }) {
  const m = useMessages();
  const Summary = SETTINGS_PAGE_SUMMARIES[path];
  return typeof Summary === "string" ? <>{m(Summary)}</> : <Summary />;
}

/** A row that opens a page. */
function SettingsLinkRow({
  current,
  returnKey,
  icon,
  title,
  detail,
  value,
  onOpen,
  prefetch,
}: {
  /** Names the row, so focus comes back to it when its page goes back to the list. */
  current?: boolean;
  returnKey?: string;
  icon?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  value?: ReactNode;
  onOpen: () => void;
  prefetch?: SettingsPath;
}) {
  const preloadSection = useSettingsSectionPrefetch();
  return (
    <button
      type="button"
      data-settings-list-link=""
      aria-current={current ? "page" : undefined}
      data-settings-return-key={returnKey}
      onClick={onOpen}
      onPointerEnter={prefetch ? () => preloadSection(prefetch) : undefined}
      onFocus={prefetch ? () => preloadSection(prefetch) : undefined}
    >
      {icon}
      <span data-settings-list-link-title="">
        <span>{title}</span>
        {detail ? <small>{detail}</small> : null}
      </span>
      {value ? <span data-settings-list-link-value="">{value}</span> : null}
      <ChevronRightIcon aria-hidden data-settings-list-link-chevron="" />
    </button>
  );
}

function SettingsSearchResults({
  query,
  resultsRef,
}: {
  query: string;
  resultsRef: RefObject<HTMLDivElement | null>;
}) {
  const gt = useGT();
  const m = useMessages();
  // Typing stays responsive while the pages behind the results mount.
  const deferredQuery = useDeferredValue(query);
  const results = searchSettings(deferredQuery, useAvailableSettingsSearchItems(), m);
  const openPage = useOpenSettingsPage();
  const groups: { path: SettingsPath; items: SettingsSearchItem[] }[] = [];
  for (const item of results) {
    const group = groups.find((candidate) => candidate.path === item.to);
    if (group) group.items.push(item);
    else groups.push({ path: item.to, items: [item] });
  }

  return (
    <div
      ref={resultsRef}
      id="settings-search-results"
      data-settings-list="results"
      role="region"
      aria-label={gt`Settings search results`}
      className="flex flex-col"
    >
      <p role="status" className={cn(results.length > 0 && "sr-only")} data-settings-list-more="">
        {results.length === 0
          ? gt`No settings found`
          : gt`${plural(
              { count: results.length },
              {
                one: part`${{ count: results.length }} setting`,
                other: part`${{ count: results.length }} settings`,
              },
            )}`}
      </p>
      {groups.map(({ path, items }) => {
        const label = m(SETTINGS_SECTION_LABELS[path]);
        return (
          <section key={path} aria-label={label}>
            <h2 data-settings-list-label="">
              <button
                type="button"
                aria-label={gt`Open ${{ label }}`}
                data-settings-return-key={`group:${path}`}
                onClick={() => openPage({ to: path })}
              >
                {label}
                <span data-settings-list-count="">{items.length}</span>
                <ChevronRightIcon aria-hidden />
              </button>
            </h2>
            <PageRows path={path} items={items} />
          </section>
        );
      })}
    </div>
  );
}

/**
 * The given settings of one page, each with the page's own control: the page mounts here and a
 * generated stylesheet hides everything but their rows. A setting whose row is not on the page
 * right now (another scope, a folded section, a page made of more than rows) opens its page.
 */
function PageRows({
  path,
  items,
}: {
  path: SettingsPath;
  items: ReadonlyArray<Pick<SettingsSearchItem, "id" | "targetId" | "title" | "to">>;
}) {
  const m = useMessages();
  const Page = ROW_PAGES[path];
  const rootRef = useRef<HTMLDivElement>(null);
  const styleRef = useRef<HTMLStyleElement>(null);
  const openPage = useOpenSettingsPage();
  const hasPage = Page !== undefined;
  const itemsKey = items.map((item) => `${item.id}:${item.targetId ?? ""}`).join(",");

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- writes the row filter into a style element as the page's rows mount and unmount
  useLayoutEffect(() => {
    const root = rootRef.current;
    const style = styleRef.current;
    if (!root || !style) return;
    const candidates = itemsKey.split(",").map((entry) => {
      const [id = "", targetId = ""] = entry.split(":");
      return { id, anchors: [id, targetId].filter(Boolean) };
    });
    const write = () => {
      const mount = root.querySelector("[data-settings-list-page]");
      // Until the page renders, its rows are not missing, only loading.
      const loaded = !hasPage || mount?.querySelector("[data-settings-page-scroll]") != null;
      const shown: string[] = [];
      const found: string[] = [];
      for (const { id, anchors } of candidates) {
        const anchor = anchors.find((candidate) => {
          const element = mount?.querySelector(`#${CSS.escape(candidate)}`);
          // A row in a folded section is on the page but not shown; its page opens it.
          return element != null && element.closest(FOLDED_SELECTOR) === null;
        });
        if (anchor === undefined) continue;
        found.push(id);
        if (!shown.includes(anchor)) shown.push(anchor);
      }
      const scope = `[data-settings-list-rows="${path}"]`;
      const ids = shown.map((anchor) => `#${CSS.escape(anchor)}`).join(", ");
      const rules = ids
        ? [
            `${scope} [data-settings-list-page] *:not(:has(${ids}), ${ids}, :is(${ids}) *) { display: none !important; }`,
            `${scope} [data-settings-list-page] :has(${ids}) { display: block !important; margin: 0 !important; padding: 0 !important; border-color: transparent !important; background: transparent !important; box-shadow: none !important; overflow: visible !important; mask-image: none !important; scrollbar-gutter: auto !important; max-width: none !important; height: auto !important; min-height: 0 !important; }`,
            `${scope} [data-settings-list-page] :is(${ids}) { margin: 0 !important; }`,
          ]
        : [`${scope} [data-settings-list-page] { display: none !important; }`];
      if (!loaded) rules.push(`${scope} [data-settings-list-fallback] { display: none; }`);
      for (const id of found) {
        rules.push(`${scope} [data-settings-list-fallback="${CSS.escape(id)}"] { display: none; }`);
      }
      const text = rules.join("\n");
      if (style.textContent !== text) style.textContent = text;
    };
    write();
    // Rows mount after their data loads and move when the scope changes.
    const observer = new MutationObserver(write);
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["id", "hidden", "data-open"],
    });
    return () => observer.disconnect();
  }, [hasPage, itemsKey, path]);

  return (
    <div ref={rootRef} data-settings-list-rows={path}>
      <style ref={styleRef} />
      {Page ? (
        <div data-settings-list-page="">
          <Suspense fallback={null}>
            <Page />
          </Suspense>
        </div>
      ) : null}
      {items.map((item) => (
        <div key={item.id} data-settings-list-fallback={item.id}>
          <SettingsLinkRow
            returnKey={`result:${item.id}`}
            title={m(item.title)}
            onOpen={() => openPage({ to: item.to, hash: item.targetId ?? item.id })}
            prefetch={item.to}
          />
        </div>
      ))}
    </div>
  );
}

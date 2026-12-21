import {
  type EnvironmentId,
  RUNELAY_MCP_SERVER_NAME,
  type RunelayCollection,
  type RunelayGraph,
  type RunelayItem,
  type RunelayStatus,
} from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import {
  BrainIcon,
  EyeIcon,
  EyeOffIcon,
  ExternalLinkIcon,
  MinusIcon,
  PinIcon,
  PlugIcon,
  PlusIcon,
  ScanIcon,
  SearchIcon,
  GraduationCapIcon,
  UnplugIcon,
  XIcon,
} from "lucide-react";
import { useRef, useState } from "react";

import { cn } from "~/lib/utils";
import { useEnvironmentSettings } from "~/hooks/useSettings";
import { useEnvironmentConnected, usePrimaryEnvironmentId } from "~/state/environments";
import { formatEnvironmentQueryError, useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import ChatMarkdown from "../ChatMarkdown";
import { RunelayGlyph, RunelayLogo } from "../RunelayMark";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { SecretInput } from "../settings/SecretInput";
import { SettingsTile, type SettingsTileTint } from "../settings/SettingsTile";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import { ConnectorIcon } from "./ConnectorIcon";
import { maskName, toggleHiddenNames, useHiddenNamesStore } from "./hiddenNamesStore";
import { createMemoryGraph } from "./memoryGraph";

const RUNELAY_SIGN_UP_URL =
  "https://runelay.cloud/start?utm_source=rcode&utm_medium=app&utm_campaign=connect";
const COLLECTIONS = ["memories", "skills", "connectors"] as const;

const COLLECTION_TILES: Record<
  RunelayCollection,
  { readonly icon: typeof BrainIcon; readonly tint: SettingsTileTint }
> = {
  memories: { icon: BrainIcon, tint: "purple" },
  skills: { icon: GraduationCapIcon, tint: "orange" },
  connectors: { icon: PlugIcon, tint: "blue" },
};

const FLOATING = "pointer-events-auto bg-(--app-shell)/80 shadow-lg backdrop-blur-md";

const CENSORED = "blur-xs select-none";

const SEARCH_DELAY_MS = 250;

export function RunelayPage() {
  const environmentId = usePrimaryEnvironmentId();
  const connected = useEnvironmentConnected(environmentId);
  if (environmentId === null || !connected) {
    return (
      <PageMessage>
        <T>Connect an environment to see runelay.</T>
      </PageMessage>
    );
  }
  return <RunelayWorkspace key={environmentId} environmentId={environmentId} />;
}

function PageMessage({ children }: { readonly children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center p-8 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}

function useCollectionLabels(): Record<RunelayCollection, string> {
  const gt = useGT();
  return {
    memories: gt({ context: "runelay section" })`Memories`,
    skills: gt({ context: "runelay section" })`Skills`,
    connectors: gt({ context: "runelay section" })`Connectors`,
  };
}

function RunelayWorkspace({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const labels = useCollectionLabels();
  const [collection, setCollection] = useState<RunelayCollection>("memories");
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [changingConnection, setChangingConnection] = useState(false);
  const [selected, setSelected] = useState<RunelayItem | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const first = useEnvironmentQuery(
    serverEnvironment.runelayList({ environmentId, input: { collection: "memories" } }),
  );
  const status = first.data?.status;

  if (first.data === null) {
    return (
      <PageMessage>
        {first.error === null ? <Spinner aria-label={gt`Loading runelay`} /> : first.error}
      </PageMessage>
    );
  }
  if (status === "disabled" && !changingConnection) {
    return (
      <RunelayDisconnected
        environmentId={environmentId}
        onChanged={first.refresh}
        onChangeConnection={() => setChangingConnection(true)}
      />
    );
  }
  if (status !== "connected" && status !== undefined) {
    return status === "unreachable" && !changingConnection ? (
      <RunelayUnreachable
        retrying={first.isPending}
        onRetry={first.refresh}
        onChangeConnection={() => setChangingConnection(true)}
      />
    ) : (
      <RunelayConnect
        environmentId={environmentId}
        status={status}
        onConnected={() => {
          setChangingConnection(false);
          first.refresh();
        }}
      />
    );
  }

  const closeSearch = () => setSearching(false);
  const open = (item: RunelayItem) => {
    setSelected(item);
    closeSearch();
  };
  const chooseCollection = (next: RunelayCollection) => {
    clearTimeout(searchTimer.current);
    setCollection(next);
    setQuery("");
    setSelected(null);
    closeSearch();
  };
  const total = first.data.total;

  return (
    <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
      {collection === "memories" ? (
        <div className="absolute inset-0" onPointerDownCapture={closeSearch}>
          <MemoryGraph
            environmentId={environmentId}
            selectedId={selected?.id ?? null}
            onOpen={open}
            onClear={() => setSelected(null)}
          />
        </div>
      ) : (
        <section
          key={collection}
          aria-label={labels[collection]}
          className="absolute inset-0 scrollbar-gutter-both overflow-y-auto px-4 pt-18 pb-28 sm:px-6"
        >
          <ul className="mx-auto grid max-w-6xl grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-2">
            <RunelayItems
              key={`${collection}:${query}`}
              environmentId={environmentId}
              collection={collection}
              query={query}
              selectedId={selected?.id ?? null}
              onSelect={open}
            />
          </ul>
        </section>
      )}

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-2 p-3">
        <CollectionSwitch value={collection} labels={labels} onChange={chooseCollection} />
        <div className={cn("flex items-center gap-2", selected !== null && "lg:invisible")}>
          {collection === "connectors" ? null : <HiddenNamesToggle />}
          <RunelayMenu
            environmentId={environmentId}
            workspaceUrl={first.data.workspaceUrl}
            onChanged={first.refresh}
          />
        </div>
      </div>

      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-0 flex justify-center p-4 transition-[padding] duration-300 ease-drawer",
          selected !== null && "lg:pe-(--runelay-reader-inset)",
        )}
      >
        <div
          className="pointer-events-auto flex w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-(--app-shell) p-1.5 shadow-2xl"
          onKeyDown={(event) => {
            if (event.key === "Escape") closeSearch();
          }}
          onBlur={(event) => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
              closeSearch();
            }
          }}
        >
          {collection === "memories" ? (
            <div
              inert={!searching}
              className={cn(
                "grid transition-[grid-template-rows,opacity] duration-300 ease-drawer",
                searching ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
              )}
            >
              <div className="min-h-0 overflow-hidden">
                <ul className="flex h-[min(24rem,50vh)] flex-col gap-0.5 overflow-y-auto pb-1.5">
                  <RunelayItems
                    key={query}
                    environmentId={environmentId}
                    collection={collection}
                    query={query}
                    selectedId={selected?.id ?? null}
                    onSelect={open}
                  />
                </ul>
              </div>
            </div>
          ) : null}
          <label className="flex h-11 shrink-0 cursor-text items-center gap-2.5 rounded-xl bg-(--composer-input-surface) px-3.5 text-muted-foreground focus-within:text-foreground">
            <SearchIcon className="size-4 shrink-0" aria-hidden />
            <input
              key={collection}
              type="search"
              aria-label={gt`Search ${{ section: labels[collection] }}`}
              placeholder={
                collection === "memories"
                  ? gt`Search ${{ total }} memories`
                  : collection === "skills"
                    ? gt`Search skills`
                    : gt`Search connectors`
              }
              className="min-w-0 flex-1 bg-transparent text-sm outline-hidden placeholder:text-muted-foreground"
              onFocus={() => setSearching(true)}
              onChange={(event) => {
                const next = event.currentTarget.value;
                setSearching(true);
                clearTimeout(searchTimer.current);
                searchTimer.current = setTimeout(() => setQuery(next.trim()), SEARCH_DELAY_MS);
              }}
            />
          </label>
        </div>
      </div>

      {selected !== null && collection !== "connectors" ? (
        <aside className="absolute inset-3 z-10 overflow-hidden rounded-2xl bg-(--composer-input-surface) shadow-2xl transition-[translate,opacity] duration-300 ease-drawer lg:start-auto lg:w-[min(34rem,50%)] starting:translate-x-8 starting:opacity-0 motion-reduce:transition-none">
          <RunelayReader
            key={`${collection}:${selected.id}`}
            environmentId={environmentId}
            collection={collection}
            item={selected}
            onClose={() => setSelected(null)}
          />
        </aside>
      ) : null}
    </div>
  );
}

const FLOATING_BUTTON = cn(
  FLOATING,
  "flex size-10 items-center justify-center rounded-xl text-muted-foreground outline-hidden transition-[color,scale] duration-200 hover:text-foreground active:scale-[0.94] focus-visible:text-foreground data-popup-open:text-foreground",
);

function HiddenNamesToggle() {
  const gt = useGT();
  const hidden = useHiddenNamesStore((state) => state.hidden);
  const label = hidden ? gt`Show names` : gt`Hide names`;
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          aria-pressed={hidden}
          aria-label={label}
          onClick={toggleHiddenNames}
          className={cn(FLOATING_BUTTON, hidden && "text-primary hover:text-primary")}
        />
      }
      label={label}
      side="bottom"
    >
      {hidden ? <EyeOffIcon className="size-4.5" /> : <EyeIcon className="size-4.5" />}
    </SharedTooltipTrigger>
  );
}

function useRunelaySwitch(environmentId: EnvironmentId, onChanged: () => void) {
  const gt = useGT();
  const m = useMessages();
  const save = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  const config = useEnvironmentSettings(
    environmentId,
    (settings) => settings.mcpServers[RUNELAY_MCP_SERVER_NAME],
  );
  return async (enabled: boolean) => {
    if (config === undefined) return;
    const result = await save({
      environmentId,
      input: { patch: { mcpServers: { [RUNELAY_MCP_SERVER_NAME]: { ...config, enabled } } } },
    });
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: enabled ? gt`Couldn't connect runelay` : gt`Couldn't disconnect runelay`,
        description: formatEnvironmentQueryError(result.cause, m),
      });
      return;
    }
    toastManager.add({
      type: "success",
      title: enabled ? gt`runelay connected` : gt`runelay disconnected`,
    });
    onChanged();
  };
}

function RunelayMenu({
  environmentId,
  workspaceUrl,
  onChanged,
}: {
  readonly environmentId: EnvironmentId;
  readonly workspaceUrl: string | undefined;
  readonly onChanged: () => void;
}) {
  const setEnabled = useRunelaySwitch(environmentId, onChanged);
  return (
    <Menu>
      <MenuTrigger
        render={<button type="button" aria-label="runelay" className={FLOATING_BUTTON} />}
      >
        <RunelayGlyph className="size-4.5" />
      </MenuTrigger>
      <MenuPopup align="end" className="min-w-52">
        {workspaceUrl ? (
          <MenuItem render={<a href={workspaceUrl} target="_blank" rel="noreferrer noopener" />}>
            <ExternalLinkIcon />
            <T>Open runelay</T>
          </MenuItem>
        ) : null}
        <MenuSeparator />
        <MenuItem variant="destructive" onClick={() => void setEnabled(false)}>
          <UnplugIcon />
          <T>Disconnect</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

function RunelayDisconnected({
  environmentId,
  onChanged,
  onChangeConnection,
}: {
  readonly environmentId: EnvironmentId;
  readonly onChanged: () => void;
  readonly onChangeConnection: () => void;
}) {
  const setEnabled = useRunelaySwitch(environmentId, onChanged);
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 p-6 text-center">
      <RunelayLogo className="size-14" />
      <div className="max-w-sm text-balance">
        <h1 className="text-xl font-semibold">
          <T>runelay is disconnected</T>
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          <T>Agents no longer get your memories, skills and accounts. The key stays saved.</T>
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <Button onClick={() => void setEnabled(true)}>
          <T>Connect again</T>
        </Button>
        <Button variant="ghost" onClick={onChangeConnection}>
          <T>Change connection</T>
        </Button>
      </div>
    </div>
  );
}

function CollectionSwitch({
  value,
  labels,
  onChange,
}: {
  readonly value: RunelayCollection;
  readonly labels: Record<RunelayCollection, string>;
  readonly onChange: (next: RunelayCollection) => void;
}) {
  return (
    <div className={cn(FLOATING, "relative grid grid-cols-3 rounded-xl p-1")}>
      <span aria-hidden className="pointer-events-none absolute inset-1">
        <span
          className="block h-full w-1/3 rounded-lg bg-foreground/10 transition-transform duration-300 ease-drawer motion-reduce:transition-none"
          style={{ transform: `translateX(${COLLECTIONS.indexOf(value) * 100}%)` }}
        />
      </span>
      {COLLECTIONS.map((entry) => (
        <button
          key={entry}
          type="button"
          aria-pressed={entry === value}
          onClick={() => onChange(entry)}
          className={cn(
            "group relative flex h-9 items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-medium outline-hidden transition-[color,scale] duration-200 active:scale-[0.97] focus-visible:underline focus-visible:underline-offset-4",
            entry === value ? "text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <SettingsTile
            {...COLLECTION_TILES[entry]}
            className={cn(
              "transition-[opacity,filter] duration-200",
              entry !== value &&
                "opacity-60 saturate-50 group-hover:opacity-100 group-hover:saturate-100",
            )}
          />
          {labels[entry]}
        </button>
      ))}
    </div>
  );
}

function RunelayItems({
  environmentId,
  collection,
  query,
  selectedId,
  onSelect,
}: {
  readonly environmentId: EnvironmentId;
  readonly collection: RunelayCollection;
  readonly query: string;
  readonly selectedId: string | null;
  readonly onSelect: (item: RunelayItem) => void;
}) {
  const [cursors, setCursors] = useState<ReadonlyArray<number | null>>([null]);
  return cursors.map((cursor, index) => (
    <RunelayItemsPage
      key={cursor ?? "first"}
      environmentId={environmentId}
      collection={collection}
      query={query}
      cursor={cursor}
      isLast={index === cursors.length - 1}
      selectedId={selectedId}
      onSelect={onSelect}
      onMore={(next) => setCursors((current) => [...current, next])}
    />
  ));
}

function RunelayItemsPage({
  environmentId,
  collection,
  query,
  cursor,
  isLast,
  selectedId,
  onSelect,
  onMore,
}: {
  readonly environmentId: EnvironmentId;
  readonly collection: RunelayCollection;
  readonly query: string;
  readonly cursor: number | null;
  readonly isLast: boolean;
  readonly selectedId: string | null;
  readonly onSelect: (item: RunelayItem) => void;
  readonly onMore: (cursor: number) => void;
}) {
  const gt = useGT();
  const hidden = useHiddenNamesStore((state) => state.hidden);
  const page = useEnvironmentQuery(
    serverEnvironment.runelayList({
      environmentId,
      input: {
        collection,
        ...(query === "" ? {} : { query }),
        ...(cursor === null ? {} : { cursor }),
      },
    }),
  );
  if (page.data === null) {
    return (
      <li className="col-span-full flex justify-center py-6 text-sm text-muted-foreground">
        {page.error === null ? <Spinner aria-label={gt`Loading`} /> : page.error}
      </li>
    );
  }
  const { items, nextCursor, status } = page.data;
  if (status !== "connected") {
    return (
      <li className="col-span-full flex flex-col items-center gap-3 py-6 text-sm text-muted-foreground">
        <T>Couldn't reach runelay.</T>
        <Button variant="outline" size="sm" onClick={page.refresh}>
          <T>Try again</T>
        </Button>
      </li>
    );
  }
  if (items.length === 0 && cursor === null) {
    return (
      <li className="col-span-full py-6 text-center text-sm text-muted-foreground">
        <T>Nothing found.</T>
      </li>
    );
  }
  return (
    <>
      {items.map((item) =>
        collection === "connectors" ? (
          <ConnectorCard key={item.id} item={item} workspaceUrl={page.data?.workspaceUrl} />
        ) : (
          <li key={item.id} className="min-w-0">
            <button
              type="button"
              aria-current={item.id === selectedId ? "true" : undefined}
              onClick={() => onSelect(item)}
              className={cn(
                "flex w-full flex-col gap-1 text-start outline-hidden transition-colors duration-200 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-foreground/25",
                collection === "skills"
                  ? "h-full rounded-xl bg-(--composer-input-surface) p-4 hover:bg-accent"
                  : "rounded-lg px-3 py-2 hover:bg-foreground/6",
                item.id === selectedId && "bg-foreground/10",
              )}
            >
              <span className="flex w-full min-w-0 items-center gap-1.5 text-sm font-medium text-foreground">
                <span className="truncate">{hidden ? maskName(item.name) : item.name}</span>
                {item.pinned ? (
                  <PinIcon
                    className="size-3 shrink-0 text-muted-foreground"
                    aria-label={gt`Pinned`}
                  />
                ) : null}
              </span>
              <span
                className={cn(
                  "text-xs text-muted-foreground",
                  collection === "skills" ? "line-clamp-2" : "line-clamp-1",
                  hidden && CENSORED,
                )}
              >
                {item.description}
              </span>
            </button>
          </li>
        ),
      )}
      {isLast && nextCursor !== undefined ? (
        <li className="col-span-full flex justify-center py-3">
          <Button variant="ghost" size="sm" onClick={() => onMore(nextCursor)}>
            <T>Load more</T>
          </Button>
        </li>
      ) : null}
    </>
  );
}

const BRAND_WORDS: Readonly<Record<string, string>> = {
  github: "GitHub",
  posthog: "PostHog",
  mcp: "MCP",
};

function connectorTitle(name: string): string {
  return name
    .split("_")
    .map((word) => BRAND_WORDS[word] ?? word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function ConnectorCard({
  item,
  workspaceUrl,
}: {
  readonly item: RunelayItem;
  readonly workspaceUrl: string | undefined;
}) {
  const gt = useGT();
  const path = item.healthy
    ? `/connectors/${encodeURIComponent(item.id)}`
    : "/connectors/reconnect";
  return (
    <li className="min-w-0">
      <a
        href={`${workspaceUrl ?? ""}${path}`}
        target="_blank"
        rel="noreferrer noopener"
        className="group flex min-w-0 items-center gap-3 rounded-xl bg-(--composer-input-surface) p-3 outline-hidden transition-colors hover:bg-accent focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-foreground/25"
      >
        <ConnectorIcon name={item.name} icon={item.icon} iconData={item.iconData} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium text-foreground">
            {connectorTitle(item.name)}
          </span>
          <span className={cn("text-xs", item.healthy ? "text-muted-foreground" : "text-warning")}>
            {item.healthy ? gt`${{ count: item.toolCount ?? 0 }} tools` : gt`Sign in again`}
          </span>
        </span>
        <ExternalLinkIcon
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
        />
      </a>
    </li>
  );
}

interface MemoryGraphProps {
  readonly selectedId: string | null;
  readonly onOpen: (item: RunelayItem) => void;
  readonly onClear: () => void;
}

function MemoryGraph({
  environmentId,
  ...props
}: MemoryGraphProps & { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const graph = useEnvironmentQuery(serverEnvironment.runelayGraph({ environmentId, input: {} }));
  if (graph.data === null || graph.data.status !== "connected") {
    return (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-8 text-sm text-muted-foreground">
        {graph.data === null && graph.error === null ? (
          <Spinner aria-label={gt`Loading graph`} />
        ) : (
          <>
            {graph.error ?? <T>Couldn't load the graph.</T>}
            <Button variant="outline" size="sm" onClick={graph.refresh}>
              <T>Try again</T>
            </Button>
          </>
        )}
      </div>
    );
  }
  return <MemoryGraphCanvas data={graph.data} {...props} />;
}

function MemoryGraphCanvas({
  data,
  selectedId,
  onOpen,
  onClear,
}: MemoryGraphProps & { readonly data: RunelayGraph }) {
  const gt = useGT();
  const [graph] = useState(() =>
    createMemoryGraph(data, (node) => onOpen({ ...node, description: "" }), onClear),
  );
  const [selectRef] = useState(() => (node: HTMLElement | null) => {
    if (node !== null) graph.select(node.dataset.selected ?? null);
  });
  return (
    <div className="absolute inset-0">
      <div
        ref={graph.attach}
        role="img"
        aria-label={gt`Memory graph`}
        className="absolute inset-0"
      />
      <span
        key={selectedId ?? "none"}
        ref={selectRef}
        data-selected={selectedId ?? undefined}
        hidden
      />
      <div
        className={cn(
          FLOATING,
          "absolute start-3 bottom-4 flex gap-0.5 rounded-xl p-1 max-md:hidden",
        )}
      >
        <Button variant="ghost" size="icon-sm" aria-label={gt`Fit graph`} onClick={graph.fit}>
          <ScanIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={gt`Zoom out`}
          onClick={() => graph.zoomBy(1 / 1.4)}
        >
          <MinusIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={gt`Zoom in`}
          onClick={() => graph.zoomBy(1.4)}
        >
          <PlusIcon />
        </Button>
      </div>
    </div>
  );
}

function RunelayReader({
  environmentId,
  collection,
  item,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly collection: "memories" | "skills";
  readonly item: RunelayItem;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const hidden = useHiddenNamesStore((state) => state.hidden);
  const document = useEnvironmentQuery(
    serverEnvironment.runelayRead({ environmentId, input: { collection, id: item.id } }),
  );
  return (
    <div className="absolute inset-0 overflow-y-auto">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={gt`Close`}
        className="absolute end-3 top-3"
        onClick={onClose}
      >
        <XIcon />
      </Button>
      <div className="px-6 py-6">
        <h1 className="pe-8 text-lg font-semibold text-balance">
          {hidden ? maskName(item.name) : item.name}
        </h1>
        <p className={cn("mt-1 mb-5 text-sm text-muted-foreground empty:mb-3", hidden && CENSORED)}>
          {item.description}
        </p>
        {document.data === null ? (
          document.error === null ? (
            <Spinner aria-label={gt`Loading`} />
          ) : (
            <p className="text-sm text-muted-foreground">{document.error}</p>
          )
        ) : document.data.status === "connected" ? (
          <div inert={hidden} className={cn(hidden && CENSORED)}>
            <ChatMarkdown cwd={undefined} text={document.data.body} />
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            <T>Couldn't reach runelay.</T>
          </p>
        )}
      </div>
    </div>
  );
}

function workspaceMcpUrl(value: string): string | null {
  const trimmed = value.trim().replace(/\/+$/, "");
  if (trimmed === "") return null;
  const candidate = /^[a-z0-9-]+$/i.test(trimmed)
    ? `https://${trimmed}.runelay.cloud`
    : /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
  if (!URL.canParse(candidate)) return null;
  const url = new URL(candidate);
  if (url.protocol !== "https:" && url.hostname !== "localhost") return null;
  return `${url.origin}/v1/mcp`;
}

function RunelayUnreachable({
  retrying,
  onRetry,
  onChangeConnection,
}: {
  readonly retrying: boolean;
  readonly onRetry: () => void;
  readonly onChangeConnection: () => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 p-6 text-center">
      <RunelayLogo className="size-14" />
      <div className="max-w-sm text-balance">
        <h1 className="text-xl font-semibold">
          <T>runelay didn't answer</T>
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          <T>Your connection is saved. Try again in a moment.</T>
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <Button disabled={retrying} onClick={onRetry}>
          <T>Try again</T>
        </Button>
        <Button variant="ghost" onClick={onChangeConnection}>
          <T>Change connection</T>
        </Button>
      </div>
    </div>
  );
}

function RunelayConnect({
  environmentId,
  status,
  onConnected,
}: {
  readonly environmentId: EnvironmentId;
  readonly status: Exclude<RunelayStatus, "connected">;
  readonly onConnected: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const save = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  const [workspace, setWorkspace] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const url = workspaceMcpUrl(workspace);
  const connect = async () => {
    if (url === null || apiKey.trim() === "") return;
    setSaving(true);
    const result = await save({
      environmentId,
      input: {
        patch: {
          mcpServers: {
            [RUNELAY_MCP_SERVER_NAME]: {
              enabled: true,
              transport: {
                type: "http",
                url,
                headers: [
                  {
                    name: "Authorization",
                    value: `Bearer ${apiKey.trim().replace(/^Bearer\s+/i, "")}`,
                    sensitive: true,
                  },
                ],
              },
            },
          },
        },
      },
    });
    setSaving(false);
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: gt`Couldn't connect runelay`,
        description: formatEnvironmentQueryError(result.cause, m),
      });
      return;
    }
    setApiKey("");
    onConnected();
  };
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center scrollbar-gutter-both overflow-y-auto p-6">
      <form
        className="flex w-full max-w-sm flex-col items-center gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          void connect();
        }}
      >
        <RunelayLogo className="size-14" />
        <div className="text-center text-balance">
          <h1 className="text-xl font-semibold">
            <T>Connect runelay</T>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {status === "unauthorized" ? (
              <T>runelay refused the saved key. Enter a new one.</T>
            ) : status === "unreachable" ? (
              <T>Enter the workspace and key to replace the saved connection.</T>
            ) : status === "disabled" ? (
              <T>runelay is turned off. Connect it again to turn it on.</T>
            ) : (
              <T>Every agent gets your memories, skills and connected accounts.</T>
            )}
          </p>
        </div>
        <label className="flex w-full flex-col gap-1.5 text-sm font-medium">
          <T>Workspace</T>
          <Input
            value={workspace}
            placeholder="acme.runelay.cloud"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setWorkspace(event.currentTarget.value)}
          />
        </label>
        <label className="flex w-full flex-col gap-1.5 text-sm font-medium">
          <T>API key</T>
          <SecretInput
            value={apiKey}
            placeholder={gt`Paste the key`}
            onChange={(event) => setApiKey(event.currentTarget.value)}
          />
        </label>
        <div className="flex w-full flex-col gap-2">
          <Button
            type="submit"
            className="w-full"
            disabled={saving || url === null || apiKey.trim() === ""}
          >
            <T>Connect</T>
          </Button>
          {status === "unreachable" ? (
            <Button type="button" variant="ghost" className="w-full" onClick={onConnected}>
              <T>Try again</T>
            </Button>
          ) : null}
        </div>
        <a
          href={RUNELAY_SIGN_UP_URL}
          target="_blank"
          rel="noreferrer noopener"
          className="rounded-md text-sm text-muted-foreground outline-hidden transition-colors hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-foreground/25"
        >
          <T>No account yet? Create one</T>
        </a>
      </form>
    </div>
  );
}

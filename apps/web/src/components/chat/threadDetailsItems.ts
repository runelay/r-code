import type { ClientSettings } from "@t3tools/contracts/settings";
import { arrayMove } from "@dnd-kit/sortable";
import { msg } from "gt-react";

// Ids are stored in client settings, so never rename one.
export const THREAD_DETAILS_ITEMS = [
  { id: "environment", label: msg("Environment"), defaultVisible: true },
  { id: "workspace", label: msg("Local checkout or worktree"), defaultVisible: true },
  { id: "openIn", label: msg("Open in editor"), defaultVisible: true },
  { id: "scripts", label: msg("Project scripts"), defaultVisible: true },
  { id: "branch", label: msg("Branch and pull request"), defaultVisible: true },
  { id: "gitActions", label: msg("Git actions"), defaultVisible: true },
  { id: "repositories", label: msg("Repositories"), defaultVisible: true },
  {
    id: "changes",
    label: msg({ context: "thread details item: version control changes" })`Changes`,
    defaultVisible: true,
  },
  {
    id: "servers",
    label: msg({ context: "thread details item: running dev servers" })`Servers`,
    defaultVisible: true,
  },
  {
    id: "lineage",
    label: msg({ context: "thread details item: parent and child agents" })`Lineage`,
    defaultVisible: true,
  },
  { id: "sideChats", label: msg("Side chats"), defaultVisible: true },
  { id: "tasks", label: msg("Agent tasks"), defaultVisible: false },
  { id: "usage", label: msg("Usage limits"), defaultVisible: true },
  { id: "context", label: msg("Context window"), defaultVisible: true },
  {
    id: "machineLoad",
    label: msg({ context: "thread details item: CPU, memory and disk use" })`Machine load`,
    defaultVisible: false,
  },
] as const;

export type ThreadDetailsItemId = (typeof THREAD_DETAILS_ITEMS)[number]["id"];
export type ThreadDetailsVisibility = Readonly<Record<ThreadDetailsItemId, boolean>>;

type ThreadDetailsItem = (typeof THREAD_DETAILS_ITEMS)[number];
type ThreadDetailsItemSettings = Pick<ClientSettings, "threadDetailsItems">;

// Items split out of an older one start as that one was set, until changed here.
const SPLIT_FROM = { repositories: "gitActions", workspace: "environment" } as const;

function defaultVisible(item: ThreadDetailsItem, settings: ThreadDetailsItemSettings) {
  if (item.id === "repositories" || item.id === "workspace")
    return settings.threadDetailsItems[SPLIT_FROM[item.id]] ?? true;
  return item.defaultVisible;
}

export function resolveThreadDetailsVisibility(
  settings: ThreadDetailsItemSettings,
): ThreadDetailsVisibility {
  return Object.fromEntries(
    THREAD_DETAILS_ITEMS.map((item) => [
      item.id,
      settings.threadDetailsItems[item.id] ?? defaultVisible(item, settings),
    ]),
  ) as Record<ThreadDetailsItemId, boolean>;
}

/** Stores only choices that differ from the default, so a later default change reaches everyone else. */
export function setThreadDetailsItem(
  settings: ThreadDetailsItemSettings,
  item: ThreadDetailsItem,
  visible: boolean,
): ClientSettings["threadDetailsItems"] {
  const { [item.id]: _previous, ...rest } = settings.threadDetailsItems;
  const next = visible === defaultVisible(item, settings) ? rest : { ...rest, [item.id]: visible };
  // Changing the older item would otherwise change the split one's default with it.
  const split = Object.entries(SPLIT_FROM).find(([, from]) => from === item.id)?.[0];
  return split !== undefined && rest[split] === undefined
    ? { ...next, [split]: settings.threadDetailsItems[item.id] ?? true }
    : next;
}

export function isDefaultThreadDetailsVisibility(visibility: ThreadDetailsVisibility) {
  return THREAD_DETAILS_ITEMS.every((item) => visibility[item.id] === item.defaultVisible);
}

// The card's movable blocks. Neighbors with the same surface share one part of the card.
// Ids are stored in client settings, so never rename one.
export const THREAD_DETAILS_BLOCKS = [
  { id: "environment", surface: "environment", label: msg("Environment") },
  { id: "openIn", surface: "row", label: msg("Open in editor") },
  { id: "workspace", surface: "row", label: msg("Local checkout or worktree") },
  { id: "branch", surface: "row", label: msg("Branch and pull request") },
  { id: "git", surface: "row", label: msg("Git actions") },
  { id: "repositories", surface: "row", label: msg("Repositories") },
  { id: "scripts", surface: "row", label: msg("Project scripts") },
  { id: "usage", surface: "meter", label: msg("Usage limits") },
  { id: "context", surface: "meter", label: msg("Context window") },
  {
    id: "machineLoad",
    surface: "load",
    label: msg({ context: "thread details item: CPU, memory and disk use" })`Machine load`,
  },
  {
    id: "servers",
    surface: "card",
    label: msg({ context: "thread details item: running dev servers" })`Servers`,
  },
  { id: "relationships", surface: "card", label: msg("Lineage and side chats") },
  { id: "tasks", surface: "card", label: msg("Agent tasks") },
] as const;

export type ThreadDetailsBlockId = (typeof THREAD_DETAILS_BLOCKS)[number]["id"];

const DEFAULT_BLOCK_ORDER = THREAD_DETAILS_BLOCKS.map((block) => block.id);

/** Saved order first; a block it never mentions, such as one added later, keeps its default neighbor. */
export function resolveThreadDetailsOrder(
  settings: Pick<ClientSettings, "threadDetailsOrder">,
): ReadonlyArray<ThreadDetailsBlockId> {
  const order = [
    ...new Set(
      settings.threadDetailsOrder.filter((id): id is ThreadDetailsBlockId =>
        DEFAULT_BLOCK_ORDER.includes(id as ThreadDetailsBlockId),
      ),
    ),
  ];
  DEFAULT_BLOCK_ORDER.forEach((id, index) => {
    if (order.includes(id)) return;
    const previous = DEFAULT_BLOCK_ORDER[index - 1];
    order.splice(previous === undefined ? 0 : order.indexOf(previous) + 1, 0, id);
  });
  return order;
}

/** Moves a block to where `target` is; an order equal to the default saves as `[]`. */
export function moveThreadDetailsBlock(
  order: ReadonlyArray<ThreadDetailsBlockId>,
  id: ThreadDetailsBlockId,
  target: ThreadDetailsBlockId,
  inlineActions: Partial<Record<ThreadDetailsBlockId, ThreadDetailsBlockId>> = {},
): ClientSettings["threadDetailsOrder"] {
  const actions = Object.values(inlineActions);
  const rows = order.filter((row) => !actions.includes(row));
  const next = arrayMove(rows, rows.indexOf(id), rows.indexOf(target)).flatMap((row) => {
    const action = inlineActions[row];
    return action ? [row, action] : [row];
  });
  return isDefaultThreadDetailsOrder(next) ? [] : next;
}

export function isDefaultThreadDetailsOrder(order: ReadonlyArray<ThreadDetailsBlockId>) {
  return order.join() === DEFAULT_BLOCK_ORDER.join();
}

export const RESET_THREAD_DETAILS_ITEMS = {
  threadDetailsItems: {},
  threadDetailsOrder: [],
} satisfies Partial<ClientSettings>;

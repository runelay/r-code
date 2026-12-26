import {
  isRunelayPortable,
  RUNELAY_MCP_SERVER_NAME,
  runelayConnectorName,
  type RunelayAddConnectorInput,
  type RunelayAddConnectorResult,
  type RunelayDocument,
  type RunelayGraph,
  type RunelayItem,
  type RunelayList,
  type RunelayListInput,
  type RunelayReadInput,
  type RunelaySignInPollInput,
  type RunelaySignInPollResult,
  type RunelaySignInStartInput,
  type RunelaySignInStartResult,
  type RunelayStatus,
} from "@t3tools/contracts/runelay";
import * as NodeOS from "node:os";

import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HttpClient from "effect/http/HttpClient";
import type * as HttpClientError from "effect/http/HttpClientError";
import * as HttpClientRequest from "effect/http/HttpClientRequest";

import * as ServerSettings from "../serverSettings.ts";

const REQUEST_TIMEOUT = Duration.seconds(10);
const PAGE_SIZE = 50;
const ADD_TIMEOUT = Duration.seconds(45);
const ICON_TIMEOUT = Duration.seconds(4);
const ICON_MAX_BYTES = 256 * 1024;
const SIGN_IN_LIFETIME_MS = 11 * 60_000;
const HOSTED_ICON = /^\/logos\/[\w./-]+\.(png|svg)$/;

const RUNELAY_ORIGIN = process.env.RCODE_RUNELAY_ORIGIN ?? "https://runelay.cloud";
const SIGN_IN_HEADERS = { accept: "application/json", "user-agent": "r-code" };

interface PendingSignIn {
  readonly pollToken: string;
  readonly deadline: number;
}

interface Connection {
  readonly origin: string;
  readonly authorization: string;
}

type Reply = "unauthorized" | "unreachable" | { readonly data: unknown };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isLocalHost = (hostname: string) =>
  hostname === "localhost" || hostname.endsWith(".localhost");

function workspaceOriginFrom(value: unknown): string | undefined {
  if (typeof value !== "string" || !URL.canParse(value)) return undefined;
  const workspace = new URL(value);
  const runelay = new URL(RUNELAY_ORIGIN);
  return workspace.protocol === runelay.protocol && workspace.host.endsWith(`.${runelay.host}`)
    ? workspace.origin
    : undefined;
}

const text = (value: unknown) => (typeof value === "string" ? value : "");

function addressOf(config: unknown): string | undefined {
  const url = isRecord(config) ? text(config.url) : "";
  if (!URL.canParse(url)) return undefined;
  const { origin, pathname } = new URL(url);
  return `${origin}${pathname}`;
}

const sameAddress = (a: string | undefined, b: string | undefined) =>
  a !== undefined &&
  b !== undefined &&
  a.replace(/\/+$/, "").toLowerCase() === b.replace(/\/+$/, "").toLowerCase();

function itemOf(collection: RunelayListInput["collection"], value: unknown): RunelayItem[] {
  if (!isRecord(value)) return [];
  const updatedAt = text(value.updatedAt);
  const dated = updatedAt === "" ? {} : { updatedAt };
  if (collection === "connectors") {
    const name = text(value.name);
    if (name === "") return [];
    const url = addressOf(value.config);
    return [
      {
        id: name,
        name,
        description: text(value.error),
        tag: text(value.status),
        ...(text(value.icon) === "" ? {} : { icon: text(value.icon) }),
        healthy: value.status === "ok",
        ...(url === undefined ? {} : { url }),
        ...(typeof value.toolCount === "number" ? { toolCount: value.toolCount } : {}),
        ...dated,
      },
    ];
  }
  const slug = text(value.slug);
  if (slug === "") return [];
  return [
    {
      id: slug,
      name: text(value.name) || slug,
      description: text(value.description),
      ...(text(value.type) === "" ? {} : { tag: text(value.type) }),
      ...(value.pinned === true ? { pinned: true } : {}),
      ...dated,
    },
  ];
}

function withBorrowedIcons(items: ReadonlyArray<RunelayItem>): RunelayItem[] {
  const brandOf = (name: string) => name.split("_")[0] ?? name;
  const icons = new Map(
    items.flatMap((item) =>
      item.icon === undefined ? [] : [[brandOf(item.name), item.icon] as const],
    ),
  );
  return items
    .map((item) => {
      const brand = brandOf(item.name);
      return { ...item, icon: item.icon ?? icons.get(brand) ?? brand };
    })
    .toSorted((a, b) => Number(a.healthy) - Number(b.healthy) || a.name.localeCompare(b.name));
}

const searchable = (value: string) => value.toLowerCase().replaceAll("_", " ");

function matchingConnectors(items: ReadonlyArray<RunelayItem>, query: string | undefined) {
  const term = searchable(query?.trim() ?? "");
  return items.filter((item) => searchable(item.name).includes(term));
}

export class Runelay extends Context.Service<
  Runelay,
  {
    readonly list: (input: RunelayListInput) => Effect.Effect<RunelayList>;
    readonly read: (input: RunelayReadInput) => Effect.Effect<RunelayDocument>;
    readonly graph: Effect.Effect<RunelayGraph>;
    readonly addConnector: (
      input: RunelayAddConnectorInput,
    ) => Effect.Effect<RunelayAddConnectorResult>;
    readonly signInStart: (
      input: RunelaySignInStartInput,
    ) => Effect.Effect<RunelaySignInStartResult>;
    readonly signInPoll: (input: RunelaySignInPollInput) => Effect.Effect<RunelaySignInPollResult>;
  }
>()("t3/runelay/Runelay") {}

export const make = Effect.gen(function* () {
  const settings = yield* ServerSettings.ServerSettingsService;
  const http = yield* HttpClient.HttpClient;

  const connection: Effect.Effect<Connection | RunelayStatus> = settings.getSettings.pipe(
    Effect.map((current): Connection | RunelayStatus => {
      const server = current.mcpServers[RUNELAY_MCP_SERVER_NAME];
      if (server === undefined || server.transport.type !== "http") return "not-connected";
      if (!server.enabled) return "disabled";
      const authorization = server.transport.headers.find(
        (header) => header.name.toLowerCase() === "authorization",
      )?.value;
      if (!authorization) return "unauthorized";
      if (!URL.canParse(server.transport.url)) return "not-connected";
      const url = new URL(server.transport.url);
      if (url.protocol !== "https:" && !isLocalHost(url.hostname)) return "not-connected";
      return { origin: url.origin, authorization };
    }),
    Effect.orElseSucceed(() => "unreachable" as const),
  );

  const request = (target: Connection, path: string) =>
    http
      .execute(
        HttpClientRequest.get(`${target.origin}${path}`, {
          headers: { authorization: target.authorization, accept: "application/json" },
        }),
      )
      .pipe(
        Effect.flatMap((response): Effect.Effect<Reply, HttpClientError.HttpClientError> =>
          response.status === 401 || response.status === 403
            ? Effect.succeed("unauthorized")
            : response.status >= 200 && response.status < 300
              ? response.json.pipe(
                  Effect.map((body): Reply => ({ data: isRecord(body) ? body.data : undefined })),
                )
              : Effect.succeed("unreachable"),
        ),
        Effect.timeout(REQUEST_TIMEOUT),
        Effect.retry({ times: 1 }),
        Effect.orElseSucceed((): Reply => "unreachable"),
      );

  const hostedIcons = new Map<string, string>();
  const hostedIcon = Effect.fn("Runelay.hostedIcon")(function* (origin: string, path: string) {
    const extension = HOSTED_ICON.exec(path)?.[1];
    if (extension === undefined || path.includes("..")) return undefined;
    const url = `${origin}${path}`;
    const cached = hostedIcons.get(url);
    if (cached !== undefined) return cached;
    const response = yield* http.execute(HttpClientRequest.get(url));
    if (response.status !== 200) return undefined;
    const bytes = yield* response.arrayBuffer;
    if (bytes.byteLength > ICON_MAX_BYTES) return undefined;
    const mimeType = extension === "svg" ? "image/svg+xml" : "image/png";
    const data = `data:${mimeType};base64,${Buffer.from(bytes).toString("base64")}`;
    hostedIcons.set(url, data);
    return data;
  });
  const withHostedIcons = (origin: string, items: ReadonlyArray<RunelayItem>) =>
    Effect.forEach(
      items,
      (item) =>
        item.icon?.startsWith("/") === true
          ? hostedIcon(origin, item.icon).pipe(
              Effect.timeout(ICON_TIMEOUT),
              Effect.orElseSucceed(() => undefined),
              Effect.map((iconData) => (iconData === undefined ? item : { ...item, iconData })),
            )
          : Effect.succeed(item),
      { concurrency: 8 },
    );

  const list = Effect.fn("Runelay.list")(function* (input: RunelayListInput) {
    const empty = (status: RunelayStatus): RunelayList => ({ status, items: [], total: 0 });
    const target = yield* connection;
    if (typeof target === "string") return empty(target);
    const params = new URLSearchParams();
    if (input.collection !== "connectors") {
      params.set("limit", String(PAGE_SIZE));
      const query = input.query?.trim() ?? "";
      if (query !== "") params.set("query", query.slice(0, 200));
      if (input.cursor !== undefined) params.set("cursor", String(input.cursor));
    }
    const path = input.collection === "connectors" ? "/v1/sources" : `/v1/${input.collection}`;
    const response = yield* request(target, params.size === 0 ? path : `${path}?${params}`);
    if (typeof response === "string") {
      return { ...empty(response), workspaceUrl: target.origin };
    }
    const { data } = response;
    const rows = Array.isArray(data) ? data : isRecord(data) ? data.items : undefined;
    if (!Array.isArray(rows)) return { ...empty("unreachable"), workspaceUrl: target.origin };
    const page = isRecord(data) ? data : {};
    const items = rows.flatMap((row) => itemOf(input.collection, row));
    return {
      status: "connected",
      workspaceUrl: target.origin,
      items:
        input.collection === "connectors"
          ? yield* withHostedIcons(
              target.origin,
              matchingConnectors(withBorrowedIcons(items), input.query),
            )
          : items,
      total: typeof page.total === "number" ? page.total : rows.length,
      ...(typeof page.nextCursor === "number" ? { nextCursor: page.nextCursor } : {}),
    } satisfies RunelayList;
  });

  const read = Effect.fn("Runelay.read")(function* (input: RunelayReadInput) {
    const empty = (status: RunelayStatus): RunelayDocument => ({ status, name: "", body: "" });
    const target = yield* connection;
    if (typeof target === "string") return empty(target);
    const response = yield* request(
      target,
      `/v1/${input.collection}/${encodeURIComponent(input.id)}`,
    );
    if (typeof response === "string") return empty(response);
    if (!isRecord(response.data)) return empty("unreachable");
    return {
      status: "connected",
      name: text(response.data.name) || input.id,
      body: text(response.data.body),
    } satisfies RunelayDocument;
  });

  const graph = Effect.gen(function* () {
    const empty = (status: RunelayStatus): RunelayGraph => ({
      status,
      nodes: [],
      edges: [],
      folders: [],
    });
    const target = yield* connection;
    if (typeof target === "string") return empty(target);
    const response = yield* request(target, "/v1/memories/graph");
    if (typeof response === "string") return empty(response);
    const { data } = response;
    if (!isRecord(data) || !Array.isArray(data.nodes) || !Array.isArray(data.edges)) {
      return empty("unreachable");
    }
    const nodes = data.nodes.filter(isRecord).flatMap((node) => {
      const id = text(node.slug);
      return id === ""
        ? []
        : [
            {
              id,
              name: text(node.name) || id,
              pinned: node.pinned === true,
              degree: typeof node.degree === "number" ? node.degree : 0,
              folderId: typeof node.folderId === "string" ? node.folderId : null,
            },
          ];
    });
    const known = new Set(nodes.map((node) => node.id));
    return {
      status: "connected",
      nodes,
      edges: data.edges
        .filter(isRecord)
        .map((edge) => ({ source: text(edge.source), target: text(edge.target) }))
        .filter((edge) => known.has(edge.source) && known.has(edge.target)),
      folders: (Array.isArray(data.folders) ? data.folders : []).filter(isRecord).map((folder) => ({
        id: text(folder.id),
        name: text(folder.name),
        color: text(folder.color),
      })),
    } satisfies RunelayGraph;
  }).pipe(Effect.withSpan("Runelay.graph"));

  const addConnector = Effect.fn("Runelay.addConnector")(function* (
    input: RunelayAddConnectorInput,
  ) {
    const target = yield* connection;
    if (typeof target === "string") {
      return { outcome: "failed" } satisfies RunelayAddConnectorResult;
    }
    const workspaceUrl = target.origin;
    const failed = (message = ""): RunelayAddConnectorResult => ({
      outcome: "failed",
      workspaceUrl,
      ...(message === "" ? {} : { message }),
    });
    const name = runelayConnectorName(input.name);
    if (name === "" || !isRunelayPortable(input.url)) return failed();
    const existing = yield* request(target, "/v1/sources");
    if (typeof existing === "string") return failed();
    const rows = isRecord(existing.data) ? existing.data.items : existing.data;
    if (!Array.isArray(rows)) return failed();
    const address = addressOf({ url: input.url });
    if (
      rows
        .filter(isRecord)
        .some((row) => text(row.name) === name || sameAddress(addressOf(row.config), address))
    ) {
      return { outcome: "already-there", workspaceUrl } satisfies RunelayAddConnectorResult;
    }
    return yield* http
      .execute(
        HttpClientRequest.post(`${target.origin}/v1/sources`, {
          headers: { authorization: target.authorization, accept: "application/json" },
        }).pipe(
          HttpClientRequest.bodyJsonUnsafe({ name, config: { kind: "mcp", url: input.url } }),
        ),
      )
      .pipe(
        Effect.flatMap((response) =>
          response.json.pipe(
            Effect.map((body): RunelayAddConnectorResult => {
              if (response.status < 200 || response.status >= 300) {
                const error = isRecord(body) ? body.error : undefined;
                return failed(isRecord(error) ? text(error.message) : "");
              }
              const view = isRecord(body) ? body.data : undefined;
              const connected = isRecord(view) && view.status === "ok";
              return { outcome: connected ? "connected" : "needs-sign-in", workspaceUrl };
            }),
          ),
        ),
        Effect.timeout(ADD_TIMEOUT),
        Effect.orElseSucceed(() => failed()),
      );
  });

  const pendingSignIns = new Map<string, PendingSignIn>();

  const signInPost = (url: string, body: unknown) =>
    http
      .execute(
        HttpClientRequest.post(url, { headers: SIGN_IN_HEADERS }).pipe(
          HttpClientRequest.bodyJsonUnsafe(body),
        ),
      )
      .pipe(
        Effect.flatMap((response) =>
          response.json.pipe(
            Effect.map((reply) => ({
              status: response.status,
              data: isRecord(reply) && isRecord(reply.data) ? reply.data : {},
            })),
          ),
        ),
        Effect.timeout(REQUEST_TIMEOUT),
        Effect.orElseSucceed(() => undefined),
      );

  const signInStart = Effect.fn("Runelay.signInStart")(function* (input: RunelaySignInStartInput) {
    const now = yield* Clock.currentTimeMillis;
    for (const [code, pending] of pendingSignIns) {
      if (pending.deadline <= now) pendingSignIns.delete(code);
    }
    const reply = yield* signInPost(`${RUNELAY_ORIGIN}/v1/control/app/start`, {
      device: `r/code ${NodeOS.hostname().replace(/\.local$/, "")}`.slice(0, 80),
    });
    if (reply?.status === 429) return { outcome: "busy" } satisfies RunelaySignInStartResult;
    const code = text(reply?.data.code);
    const pollToken = text(reply?.data.pollToken);
    if (code === "" || pollToken === "") {
      return { outcome: "failed" } satisfies RunelaySignInStartResult;
    }
    pendingSignIns.set(code, { pollToken, deadline: now + SIGN_IN_LIFETIME_MS });
    const page = new URL("/connect", RUNELAY_ORIGIN);
    page.searchParams.set("code", code);
    if (input.provider === "email") page.searchParams.set("mode", "login");
    else page.searchParams.set("provider", input.provider);
    page.searchParams.set("utm_source", "rcode");
    page.searchParams.set("utm_medium", "app");
    page.searchParams.set("utm_campaign", "connect");
    return {
      outcome: "started",
      code,
      verificationUrl: page.href,
    } satisfies RunelaySignInStartResult;
  });

  const signInPoll = Effect.fn("Runelay.signInPoll")(function* (input: RunelaySignInPollInput) {
    const pending = pendingSignIns.get(input.code);
    if (pending === undefined || pending.deadline <= (yield* Clock.currentTimeMillis)) {
      pendingSignIns.delete(input.code);
      return { outcome: "expired" } satisfies RunelaySignInPollResult;
    }
    const polled = yield* signInPost(`${RUNELAY_ORIGIN}/v1/control/app/poll`, {
      pollToken: pending.pollToken,
    });
    if (polled?.data.status === "expired") {
      pendingSignIns.delete(input.code);
      return { outcome: "expired" } satisfies RunelaySignInPollResult;
    }
    if (polled?.data.status !== "approved") {
      return { outcome: "pending" } satisfies RunelaySignInPollResult;
    }
    const origin = workspaceOriginFrom(polled.data.workspaceUrl);
    if (origin === undefined) {
      pendingSignIns.delete(input.code);
      return { outcome: "failed" } satisfies RunelaySignInPollResult;
    }
    const exchanged = yield* signInPost(`${origin}/v1/cli/auth/exchange`, {
      token: pending.pollToken,
    });
    if (exchanged === undefined) return { outcome: "pending" } satisfies RunelaySignInPollResult;
    pendingSignIns.delete(input.code);
    const apiKey = text(exchanged.data.apiKey);
    if (apiKey === "") return { outcome: "failed" } satisfies RunelaySignInPollResult;
    return yield* settings
      .updateSettings({
        mcpServers: {
          [RUNELAY_MCP_SERVER_NAME]: {
            enabled: true,
            transport: {
              type: "http",
              url: `${origin}/v1/mcp`,
              headers: [{ name: "Authorization", value: `Bearer ${apiKey}`, sensitive: true }],
            },
          },
        },
      })
      .pipe(
        Effect.as({ outcome: "connected" } satisfies RunelaySignInPollResult),
        Effect.orElseSucceed((): RunelaySignInPollResult => ({ outcome: "failed" })),
      );
  });

  return Runelay.of({ list, read, graph, addConnector, signInStart, signInPoll });
});

export const layer = Layer.effect(Runelay, make);

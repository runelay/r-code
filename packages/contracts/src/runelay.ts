import * as Schema from "effect/Schema";
import { TrimmedNonEmptyString } from "./baseSchemas.ts";

export const RUNELAY_MCP_SERVER_NAME = "runelay";

export const RunelayCollection = Schema.Literals(["memories", "skills", "connectors"]);
export type RunelayCollection = typeof RunelayCollection.Type;

export const RunelayStatus = Schema.Literals([
  "connected",
  "not-connected",
  "disabled",
  "unauthorized",
  "unreachable",
]);
export type RunelayStatus = typeof RunelayStatus.Type;

export const RunelayListInput = Schema.Struct({
  collection: RunelayCollection,
  query: Schema.optionalKey(Schema.String),
  cursor: Schema.optionalKey(Schema.Number),
});
export type RunelayListInput = typeof RunelayListInput.Type;

export const RunelayItem = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  description: Schema.String,
  tag: Schema.optionalKey(Schema.String),
  pinned: Schema.optionalKey(Schema.Boolean),
  healthy: Schema.optionalKey(Schema.Boolean),
  toolCount: Schema.optionalKey(Schema.Number),
  icon: Schema.optionalKey(Schema.String),
  iconData: Schema.optionalKey(Schema.String),
  url: Schema.optionalKey(Schema.String),
  updatedAt: Schema.optionalKey(Schema.String),
});
export type RunelayItem = typeof RunelayItem.Type;

export const RunelayList = Schema.Struct({
  status: RunelayStatus,
  workspaceUrl: Schema.optionalKey(Schema.String),
  items: Schema.Array(RunelayItem),
  total: Schema.Number,
  nextCursor: Schema.optionalKey(Schema.Number),
});
export type RunelayList = typeof RunelayList.Type;

export const RunelayReadInput = Schema.Struct({
  collection: Schema.Literals(["memories", "skills"]),
  id: TrimmedNonEmptyString,
});
export type RunelayReadInput = typeof RunelayReadInput.Type;

export const RunelayDocument = Schema.Struct({
  status: RunelayStatus,
  name: Schema.String,
  body: Schema.String,
});
export type RunelayDocument = typeof RunelayDocument.Type;

export const RunelayAddConnectorInput = Schema.Struct({
  name: TrimmedNonEmptyString,
  url: TrimmedNonEmptyString,
});
export type RunelayAddConnectorInput = typeof RunelayAddConnectorInput.Type;

export const RunelayAddConnectorResult = Schema.Struct({
  outcome: Schema.Literals(["connected", "needs-sign-in", "already-there", "failed"]),
  workspaceUrl: Schema.optionalKey(Schema.String),
  message: Schema.optionalKey(Schema.String),
});
export type RunelayAddConnectorResult = typeof RunelayAddConnectorResult.Type;

export const RunelaySignInStartInput = Schema.Struct({
  workspace: TrimmedNonEmptyString,
});
export type RunelaySignInStartInput = typeof RunelaySignInStartInput.Type;

export const RunelaySignInStartResult = Schema.Union([
  Schema.Struct({
    outcome: Schema.Literal("started"),
    code: TrimmedNonEmptyString,
    verificationUrl: TrimmedNonEmptyString,
  }),
  Schema.Struct({ outcome: Schema.Literals(["unknown-workspace", "busy", "failed"]) }),
]);
export type RunelaySignInStartResult = typeof RunelaySignInStartResult.Type;

export const RunelaySignInPollInput = Schema.Struct({ code: TrimmedNonEmptyString });
export type RunelaySignInPollInput = typeof RunelaySignInPollInput.Type;

export const RunelaySignInPollResult = Schema.Struct({
  outcome: Schema.Literals(["pending", "connected", "expired", "failed"]),
});
export type RunelaySignInPollResult = typeof RunelaySignInPollResult.Type;

export function runelayWorkspaceOrigin(value: string): string | null {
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
  return url.origin;
}

export const runelayConnectorName = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

const PRIVATE_HOST =
  /^(localhost|0\.0\.0\.0|\[.*\]|127\..*|10\..*|192\.168\..*|169\.254\..*|172\.(1[6-9]|2\d|3[01])\..*)$|\.(local|localhost|internal|ts\.net)$/i;

export function isRunelayPortable(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const { protocol, hostname } = new URL(url);
  return protocol === "https:" && hostname.includes(".") && !PRIVATE_HOST.test(hostname);
}

export const RunelayGraphNode = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  pinned: Schema.Boolean,
  degree: Schema.Number,
  folderId: Schema.NullOr(Schema.String),
});
export type RunelayGraphNode = typeof RunelayGraphNode.Type;

export const RunelayGraphFolder = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  color: Schema.String,
});
export type RunelayGraphFolder = typeof RunelayGraphFolder.Type;

export const RunelayGraph = Schema.Struct({
  status: RunelayStatus,
  nodes: Schema.Array(RunelayGraphNode),
  edges: Schema.Array(Schema.Struct({ source: Schema.String, target: Schema.String })),
  folders: Schema.Array(RunelayGraphFolder),
});
export type RunelayGraph = typeof RunelayGraph.Type;

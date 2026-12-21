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

import * as Schema from "effect/Schema";
import { TrimmedNonEmptyString } from "./baseSchemas.ts";

/** Asks a sandbox for a folder that can receive one project, and the token that fills it. */
export const SandboxProjectReceiveInput = Schema.Struct({ name: TrimmedNonEmptyString });
export type SandboxProjectReceiveInput = typeof SandboxProjectReceiveInput.Type;

export const SandboxProjectReceiveResult = Schema.Struct({
  token: Schema.NullOr(Schema.String),
  path: Schema.String,
});
export type SandboxProjectReceiveResult = typeof SandboxProjectReceiveResult.Type;

export const SandboxProjectSendInput = Schema.Struct({
  url: Schema.String,
  token: Schema.String,
  cwd: TrimmedNonEmptyString,
  includeEnvFiles: Schema.Boolean,
});
export type SandboxProjectSendInput = typeof SandboxProjectSendInput.Type;

export const SandboxProjectSendFailure = Schema.Literals([
  "insecure",
  "worktree",
  "too-large",
  "unreadable",
  "unreachable",
]);
export type SandboxProjectSendFailure = typeof SandboxProjectSendFailure.Type;

export const SandboxProjectSendEvent = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("progress"),
    sentBytes: Schema.Number,
    totalBytes: Schema.Number,
  }),
  /** `folder` is where the project sits below the received path, or "". */
  Schema.Struct({ type: Schema.Literal("done"), folder: Schema.String }),
  Schema.Struct({ type: Schema.Literal("failed"), reason: SandboxProjectSendFailure }),
]);
export type SandboxProjectSendEvent = typeof SandboxProjectSendEvent.Type;

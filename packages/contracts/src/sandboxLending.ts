import * as Schema from "effect/Schema";
import { EnvironmentId } from "./baseSchemas.ts";
import { ProviderInstanceId } from "./providerInstance.ts";

export const SandboxLoanStatus = Schema.Literals([
  "sending",
  "active",
  "signed-out",
  "unreachable",
  "refused",
]);
export type SandboxLoanStatus = typeof SandboxLoanStatus.Type;

export const SandboxLoan = Schema.Struct({
  environmentId: EnvironmentId,
  claudeInstanceId: Schema.NullOr(ProviderInstanceId),
  codexInstanceId: Schema.NullOr(ProviderInstanceId),
  github: Schema.Boolean,
  status: SandboxLoanStatus,
});
export type SandboxLoan = typeof SandboxLoan.Type;

export const SandboxLoanList = Schema.Struct({ loans: Schema.Array(SandboxLoan) });
export type SandboxLoanList = typeof SandboxLoanList.Type;

export const SandboxLendingGrant = Schema.Struct({ token: Schema.NullOr(Schema.String) });
export type SandboxLendingGrant = typeof SandboxLendingGrant.Type;

export const SandboxLendingSetInput = Schema.Struct({
  environmentId: EnvironmentId,
  url: Schema.String,
  token: Schema.String,
  claudeInstanceId: Schema.NullOr(ProviderInstanceId),
  codexInstanceId: Schema.NullOr(ProviderInstanceId),
  github: Schema.Boolean,
});
export type SandboxLendingSetInput = typeof SandboxLendingSetInput.Type;

export const SandboxLendingSetResult = Schema.Struct({
  outcome: Schema.Literals(["saved", "insecure", "failed"]),
});
export type SandboxLendingSetResult = typeof SandboxLendingSetResult.Type;

export const SandboxLendingRemoveInput = Schema.Struct({ environmentId: EnvironmentId });
export type SandboxLendingRemoveInput = typeof SandboxLendingRemoveInput.Type;

export const SandboxLendingRemoveResult = Schema.Struct({ revoked: Schema.Boolean });
export type SandboxLendingRemoveResult = typeof SandboxLendingRemoveResult.Type;

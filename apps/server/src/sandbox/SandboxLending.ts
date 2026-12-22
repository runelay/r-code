import {
  ClaudeSettings,
  CodexSettings,
  EnvironmentId,
  ProviderInstanceId,
  type ProviderInstanceConfig,
  type SandboxLendingRemoveInput,
  type SandboxLendingRemoveResult,
  type SandboxLendingSetInput,
  type SandboxLendingSetResult,
  type SandboxLoanList,
  type SandboxLoanStatus,
} from "@t3tools/contracts";
import { mergeProviderInstanceEnvironment } from "@t3tools/provider-core/server/instanceEnvironment";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import * as HostProcess from "@t3tools/shared/HostProcess";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Effect's Crypto digest is effectful; a sync hash keeps claudeKeychainService a plain function.
import * as NodeCrypto from "node:crypto";

import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ProcessRunner from "../processRunner.ts";
import {
  makeClaudeEnvironment,
  mergeClaudeProcessEnvironment,
  resolveClaudeHomePath,
} from "../provider/Drivers/ClaudeHome.ts";
import { runelayConnection } from "../runelay/Runelay.ts";
import { resolveCodexHomeLayout } from "../provider/Drivers/CodexHomeLayout.ts";
import { deriveProviderInstanceConfigMap } from "../provider/ProviderInstanceRegistryHydration.ts";
import * as ServerSettings from "../serverSettings.ts";

const SECRET_NAME = "sandbox-lending";
export const SIGN_INS_PATH = "/api/rbox/sign-ins";
const CLAUDE_RENEW_BEFORE_MS = 4.5 * 60_000;
const RENEW_RETRY_MS = 5 * 60_000;
const RUNELAY_RENEW_BEFORE_MS = 24 * 60 * 60_000;
const REVOKE_FOR_MS = 14 * 24 * 60 * 60_000;

const RunelayKey = Schema.Struct({
  origin: Schema.String,
  key: Schema.NonEmptyString,
  expiresAt: Schema.NullOr(Schema.Number),
});
const IssuedRunelayKey = Schema.Struct({
  data: Schema.Struct({
    key: Schema.NonEmptyString,
    expiresAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
});
const decodeIssuedRunelayKey = Schema.decodeUnknownEffect(IssuedRunelayKey);

const StoredLoan = Schema.Struct({
  environmentId: EnvironmentId,
  url: Schema.String,
  token: Schema.String,
  claudeInstanceId: Schema.NullOr(ProviderInstanceId),
  codexInstanceId: Schema.NullOr(ProviderInstanceId),
  github: Schema.optionalKey(Schema.Boolean),
  runelay: Schema.optionalKey(RunelayKey),
  removedAt: Schema.optionalKey(Schema.Number),
});
type StoredLoan = typeof StoredLoan.Type;

const StoredLoans = Schema.fromJsonString(Schema.Array(StoredLoan));
const decodeLoans = Schema.decodeUnknownEffect(StoredLoans);
const encodeLoans = Schema.encodeEffect(StoredLoans);
const encodeJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
const decodeClaudeSettings = Schema.decodeUnknownEffect(ClaudeSettings);
const decodeCodexSettings = Schema.decodeUnknownEffect(CodexSettings);

const ClaudeLogin = Schema.fromJsonString(
  Schema.Struct({
    claudeAiOauth: Schema.Struct({
      accessToken: Schema.NonEmptyString,
      expiresAt: Schema.Number,
      scopes: Schema.Array(Schema.String),
      subscriptionType: Schema.optionalKey(Schema.NullOr(Schema.String)),
    }),
  }),
);
const decodeClaudeLogin = Schema.decodeUnknownEffect(ClaudeLogin);

const CodexLogin = Schema.fromJsonString(
  Schema.Struct({
    tokens: Schema.Struct({
      id_token: Schema.NonEmptyString,
      access_token: Schema.NonEmptyString,
      account_id: Schema.optionalKey(Schema.NullOr(Schema.String)),
    }),
  }),
);
const decodeCodexLogin = Schema.decodeUnknownEffect(CodexLogin);

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function sandboxUrl(address: string, pathname: string): string | undefined {
  if (!URL.canParse(address)) return undefined;
  const url = new URL(address);
  const secure =
    url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname));
  return secure ? `${url.origin}${pathname}` : undefined;
}

export const sandboxSignInsUrl = (address: string) => sandboxUrl(address, SIGN_INS_PATH);

export const claudeKeychainService = (customConfigDir: string | undefined) =>
  customConfigDir === undefined
    ? "Claude Code-credentials"
    : `Claude Code-credentials-${NodeCrypto.createHash("sha256")
        .update(customConfigDir.normalize("NFC"))
        .digest("hex")
        .slice(0, 8)}`;

const digest = (value: string) => NodeCrypto.createHash("sha256").update(value).digest("hex");

export class SandboxLending extends Context.Service<
  SandboxLending,
  {
    readonly list: Effect.Effect<SandboxLoanList>;
    readonly set: (input: SandboxLendingSetInput) => Effect.Effect<SandboxLendingSetResult>;
    readonly remove: (
      input: SandboxLendingRemoveInput,
    ) => Effect.Effect<SandboxLendingRemoveResult>;
  }
>()("t3/sandbox/SandboxLending") {}

export const make = Effect.gen(function* () {
  const settings = yield* ServerSettings.ServerSettingsService;
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const processes = yield* ProcessRunner.ProcessRunner;
  const http = yield* HttpClient.HttpClient;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
  const homeDirectory = yield* HostProcess.HomeDirectory;
  const lock = yield* Semaphore.make(1);

  let loans: ReadonlyArray<StoredLoan> = yield* secrets.get(SECRET_NAME).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeed([]),
        onSome: (bytes) => decodeLoans(new TextDecoder().decode(bytes)),
      }),
    ),
    Effect.catchCause((cause) =>
      Effect.logWarning("Could not read the sandbox loans", cause).pipe(Effect.as([])),
    ),
  );
  const statuses = new Map<EnvironmentId, SandboxLoanStatus>();
  const sent = new Map<EnvironmentId, string>();
  const renewals = new Map<ProviderInstanceId, number>();
  const runelayAttempts = new Map<EnvironmentId, number>();

  const save = (next: ReadonlyArray<StoredLoan>) =>
    encodeLoans(next).pipe(
      Effect.flatMap((text) => secrets.set(SECRET_NAME, new TextEncoder().encode(text))),
      Effect.tap(() =>
        Effect.sync(() => {
          loans = next;
        }),
      ),
    );

  const instanceConfig = (instanceId: ProviderInstanceId, driver: string) =>
    settings.getSettings.pipe(
      Effect.map((current): ProviderInstanceConfig | undefined => {
        const instance = deriveProviderInstanceConfigMap(current)[instanceId];
        return instance?.driver === driver ? instance : undefined;
      }),
    );

  const readClaude = Effect.fn("SandboxLending.readClaude")(function* (
    instanceId: ProviderInstanceId,
  ) {
    const instance = yield* instanceConfig(instanceId, "claudeAgent");
    if (instance === undefined) return undefined;
    const config = yield* decodeClaudeSettings(instance.config ?? {});
    const environment = yield* mergeClaudeProcessEnvironment(
      { homePath: config.homePath, enabled: true },
      instance.environment,
      process.env,
    );
    const configDir = yield* resolveClaudeHomePath(config, environment);
    const custom = config.homePath.trim() !== "" || Boolean(environment.CLAUDE_CONFIG_DIR?.trim());
    const fromFile = fileSystem
      .readFileString(path.join(configDir, ".credentials.json"))
      .pipe(Effect.flatMap(decodeClaudeLogin));
    const fromKeychain = processes
      .run({
        command: "/usr/bin/security",
        args: [
          "find-generic-password",
          "-s",
          claudeKeychainService(custom ? configDir : undefined),
          "-w",
        ],
        timeout: "10 seconds",
      })
      .pipe(Effect.flatMap((result) => decodeClaudeLogin(result.stdout.trim())));
    const read = (
      platform === "darwin" ? fromKeychain.pipe(Effect.catch(() => fromFile)) : fromFile
    ).pipe(Effect.map((login) => login.claudeAiOauth));

    const login = yield* read;
    const now = yield* Clock.currentTimeMillis;
    if (login.expiresAt - now > CLAUDE_RENEW_BEFORE_MS) return login;
    const lastRenewal = renewals.get(instanceId) ?? 0;
    const expiredSince = login.expiresAt <= now && lastRenewal < login.expiresAt;
    if (expiredSince || now - lastRenewal >= RENEW_RETRY_MS) {
      renewals.set(instanceId, now);
      yield* processes
        .run({
          command: expandHomePath(config.binaryPath, homeDirectory) || "claude",
          args: [
            "-p",
            "/usage",
            "--no-session-persistence",
            "--strict-mcp-config",
            "--settings",
            '{"disableAllHooks":true}',
          ],
          cwd: configDir,
          env: yield* makeClaudeEnvironment(config, environment),
          stdin: "",
          timeout: "60 seconds",
        })
        .pipe(Effect.ignore);
    }
    const renewed = yield* read;
    return renewed.expiresAt > (yield* Clock.currentTimeMillis) ? renewed : undefined;
  });

  const readCodex = Effect.fn("SandboxLending.readCodex")(function* (
    instanceId: ProviderInstanceId,
  ) {
    const instance = yield* instanceConfig(instanceId, "codex");
    if (instance === undefined) return undefined;
    const config = yield* decodeCodexSettings(instance.config ?? {});
    const environment = yield* mergeProviderInstanceEnvironment(instance.environment, process.env);
    const homePath = config.homePath.trim() || environment.CODEX_HOME?.trim() || "";
    const layout = yield* resolveCodexHomeLayout({ ...config, homePath });
    const text = yield* fileSystem.readFileString(
      path.join(layout.effectiveHomePath ?? layout.sharedHomePath, "auth.json"),
    );
    return (yield* decodeCodexLogin(text)).tokens;
  });

  const readGitHub = processes
    .run({
      command: "gh",
      args: ["auth", "token", "--hostname", "github.com"],
      timeout: "10 seconds",
    })
    .pipe(Effect.map((result) => result.stdout.trim() || undefined));

  // The sandbox gets a key of its own, so it can be revoked in runelay without touching this
  // computer. A key revoked there stays revoked until sharing is turned on again.
  const readRunelay = Effect.fn("SandboxLending.readRunelay")(function* (loan: StoredLoan) {
    const target = runelayConnection(yield* settings.getSettings);
    if (typeof target === "string") return null;
    const now = yield* Clock.currentTimeMillis;
    const current = loan.runelay?.origin === target.origin ? loan.runelay : undefined;
    if (
      current !== undefined &&
      (current.expiresAt === null || current.expiresAt - now > RUNELAY_RENEW_BEFORE_MS)
    ) {
      return current;
    }
    if (now - (runelayAttempts.get(loan.environmentId) ?? 0) < RENEW_RETRY_MS) return current;
    runelayAttempts.set(loan.environmentId, now);
    const response = yield* http
      .execute(
        HttpClientRequest.post(`${target.origin}/v1/api-keys/agent`, {
          headers: { authorization: target.authorization, accept: "application/json" },
        }).pipe(
          HttpClientRequest.bodyJsonUnsafe({
            name: `r/code sandbox ${loan.environmentId}`.slice(0, 64),
          }),
        ),
      )
      .pipe(
        Effect.timeout("20 seconds"),
        Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
        Effect.provideService(HttpClient.TracerPropagationEnabled, false),
      );
    if (response.status < 200 || response.status >= 300) return current;
    const { data } = yield* response.json.pipe(Effect.flatMap(decodeIssuedRunelayKey));
    const issued = {
      origin: target.origin,
      key: data.key,
      expiresAt: data.expiresAt ? Date.parse(data.expiresAt) : null,
    };
    yield* save(
      loans.map((entry) =>
        entry.environmentId === loan.environmentId ? { ...entry, runelay: issued } : entry,
      ),
    );
    return issued;
  }, Effect.scoped);

  const provided = <A, E>(
    effect: Effect.Effect<A, E, FileSystem.FileSystem | Path.Path>,
  ): Effect.Effect<A | undefined> =>
    effect.pipe(
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, path),
      Effect.catchCause(() => Effect.undefined),
    );

  const request = (loan: StoredLoan, message: HttpClientRequest.HttpClientRequest) =>
    http.execute(message.pipe(HttpClientRequest.bearerToken(loan.token))).pipe(
      Effect.map((response) => response.status),
      Effect.timeout("20 seconds"),
      Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
      Effect.provideService(HttpClient.TracerPropagationEnabled, false),
      Effect.orElseSucceed(() => 0),
      Effect.scoped,
    );

  const send = Effect.fn("SandboxLending.send")(function* (loan: StoredLoan) {
    const { claudeInstanceId, codexInstanceId, environmentId } = loan;
    const claude = claudeInstanceId ? yield* provided(readClaude(claudeInstanceId)) : null;
    const codex = codexInstanceId ? yield* provided(readCodex(codexInstanceId)) : null;
    const github = loan.github ? yield* provided(readGitHub) : null;
    const runelay = yield* provided(readRunelay(loan));
    const body = {
      ...(claude === undefined
        ? {}
        : {
            claude: claude && {
              accessToken: claude.accessToken,
              expiresAt: claude.expiresAt,
              scopes: claude.scopes,
              subscriptionType: claude.subscriptionType ?? null,
            },
          }),
      ...(codex === undefined
        ? {}
        : {
            codex: codex && {
              idToken: codex.id_token,
              accessToken: codex.access_token,
              accountId: codex.account_id ?? null,
            },
          }),
      ...(github === undefined ? {} : { github: github && { token: github } }),
      ...(runelay === undefined
        ? {}
        : { runelay: runelay && { url: `${runelay.origin}/v1/mcp`, key: runelay.key } }),
    };
    const settled = [claude, codex, github].includes(undefined) ? "signed-out" : "active";
    const fingerprint = digest(encodeJson([loan.token, body]));
    if (sent.get(environmentId) === fingerprint) {
      statuses.set(environmentId, settled);
      return;
    }
    const status = yield* request(
      loan,
      HttpClientRequest.put(loan.url).pipe(HttpClientRequest.bodyJsonUnsafe(body)),
    );
    if (status >= 200 && status < 300) {
      sent.set(environmentId, fingerprint);
      statuses.set(environmentId, settled);
      return;
    }
    sent.delete(environmentId);
    statuses.set(environmentId, status >= 400 && status < 500 ? "refused" : "unreachable");
  });

  const revoke = Effect.fn("SandboxLending.revoke")(function* (loan: StoredLoan) {
    const status = yield* request(loan, HttpClientRequest.delete(loan.url));
    const revoked = (status >= 200 && status < 300) || status === 401;
    const now = yield* Clock.currentTimeMillis;
    if (revoked || now - (loan.removedAt ?? now) > REVOKE_FOR_MS) {
      yield* save(loans.filter((entry) => entry !== loan)).pipe(Effect.ignore);
    }
    return revoked;
  });

  const tick = lock.withPermits(1)(
    Effect.suspend(() =>
      Effect.forEach(loans, (loan) => (loan.removedAt === undefined ? send(loan) : revoke(loan)), {
        discard: true,
      }),
    ),
  );

  yield* tick.pipe(
    Effect.catchCause((cause) => Effect.logWarning("Could not renew the sandbox loans", cause)),
    Effect.repeat(Schedule.spaced("1 minute")),
    Effect.forkScoped,
  );

  const list = Effect.sync((): SandboxLoanList => ({
    loans: loans.flatMap((loan) =>
      loan.removedAt === undefined
        ? [
            {
              environmentId: loan.environmentId,
              claudeInstanceId: loan.claudeInstanceId,
              codexInstanceId: loan.codexInstanceId,
              github: loan.github ?? false,
              status: statuses.get(loan.environmentId) ?? "sending",
            },
          ]
        : [],
    ),
  }));

  const set = Effect.fn("SandboxLending.set")(function* (input: SandboxLendingSetInput) {
    const url = sandboxSignInsUrl(input.url);
    if (url === undefined) return { outcome: "insecure" } satisfies SandboxLendingSetResult;
    return yield* lock.withPermits(1)(
      Effect.suspend(() => {
        const current = loans.find(
          (entry) => entry.environmentId === input.environmentId && entry.removedAt === undefined,
        );
        const loan: StoredLoan = {
          ...input,
          url,
          ...(current?.runelay === undefined ? {} : { runelay: current.runelay }),
        };
        runelayAttempts.delete(input.environmentId);
        return save([
          ...loans.filter((entry) => entry.environmentId !== input.environmentId),
          loan,
        ]).pipe(Effect.andThen(send(loan)));
      }).pipe(
        Effect.as({ outcome: "saved" } satisfies SandboxLendingSetResult),
        Effect.orElseSucceed((): SandboxLendingSetResult => ({ outcome: "failed" })),
      ),
    );
  });

  const remove = Effect.fn("SandboxLending.remove")(function* (input: SandboxLendingRemoveInput) {
    return yield* lock.withPermits(1)(
      Effect.gen(function* () {
        const current = loans.find((entry) => entry.environmentId === input.environmentId);
        if (current === undefined) return { revoked: true } satisfies SandboxLendingRemoveResult;
        const removed: StoredLoan = { ...current, removedAt: yield* Clock.currentTimeMillis };
        const next = loans.map((entry) => (entry === current ? removed : entry));
        loans = next;
        yield* save(next).pipe(Effect.ignore);
        sent.delete(input.environmentId);
        statuses.delete(input.environmentId);
        return { revoked: yield* revoke(removed) } satisfies SandboxLendingRemoveResult;
      }),
    );
  });

  return SandboxLending.of({ list, set, remove });
});

export const layer = Layer.effect(SandboxLending, make);

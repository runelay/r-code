import { RUNELAY_MCP_SERVER_NAME } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- timingSafeEqual has no Effect counterpart, and the same module hashes the tokens.
import * as NodeCrypto from "node:crypto";

import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import { base64UrlEncode } from "../auth/utils.ts";
import * as ServerSettings from "../serverSettings.ts";
import { SIGN_INS_PATH } from "./SandboxLending.ts";

const GRANT_SECRET = "sandbox-sign-ins-grant";
const GITHUB_SECRET = "sandbox-sign-ins-github";
const RUNELAY_SECRET = "sandbox-sign-ins-runelay";
const LENT = "lent-by-r-code";

const Token = Schema.String.check(Schema.isPattern(/^[\x21-\x7e]{1,16384}$/u));
const SignIns = Schema.Struct({
  claude: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({
        accessToken: Token,
        expiresAt: Schema.Number,
        scopes: Schema.Array(Schema.String),
        subscriptionType: Schema.NullOr(Schema.String),
      }),
    ),
  ),
  codex: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({
        idToken: Token,
        accessToken: Token,
        accountId: Schema.NullOr(Schema.String),
      }),
    ),
  ),
  github: Schema.optionalKey(Schema.NullOr(Schema.Struct({ token: Token }))),
  runelay: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({ url: Schema.String.check(Schema.isPattern(/^https:\/\//u)), key: Token }),
    ),
  ),
});
type SignIns = typeof SignIns.Type;
const decodeSignIns = Schema.decodeUnknownEffect(SignIns);

const isLentClaude = Schema.is(Schema.Struct({ lentBy: Schema.Literal(LENT) }));
const isLentCodex = Schema.is(
  Schema.Struct({ tokens: Schema.Struct({ refresh_token: Schema.Literal(LENT) }) }),
);
const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));
const encodeJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));

const digest = (value: string) => NodeCrypto.createHash("sha256").update(value).digest("hex");
const sameDigest = (left: string, right: string) =>
  left.length === right.length && NodeCrypto.timingSafeEqual(Buffer.from(left), Buffer.from(right));

const isLentFile = (accepts: (value: unknown) => boolean) => (text: string) =>
  Option.exists(decodeJson(text), accepts);
const githubToken = (hosts: string) => /^\s*oauth_token:\s*(\S+)\s*$/mu.exec(hosts)?.[1];

/** Receives the temporary access another computer lends, when this server runs in a sandbox. */
export class SandboxSignIns extends Context.Service<
  SandboxSignIns,
  {
    readonly grant: Effect.Effect<{ readonly token: string | null }>;
    readonly accepts: (token: string) => Effect.Effect<boolean>;
    readonly put: (input: SignIns) => Effect.Effect<boolean>;
    readonly revoke: Effect.Effect<boolean>;
  }
>()("t3/sandbox/SandboxSignIns") {}

export const make = Effect.gen(function* () {
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const settings = yield* ServerSettings.ServerSettingsService;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const random = yield* SecureRandom.SecureRandom;
  const home = yield* HostProcess.HomeDirectory;
  const machine = yield* Config.String("T3CODE_ENVIRONMENT_MACHINE_KIND").pipe(
    Config.option,
    Effect.orElseSucceed(() => Option.none<string>()),
  );
  const isSandbox = Option.contains(machine, "sandbox");
  const lock = yield* Semaphore.make(1);

  const claudePath = path.join(home, ".claude", ".credentials.json");
  const codexPath = path.join(home, ".codex", "auth.json");
  const githubPath = path.join(home, ".config", "gh", "hosts.yml");

  const readSecret = (name: string) =>
    secrets.get(name).pipe(
      Effect.map(Option.map((bytes) => new TextDecoder().decode(bytes))),
      Effect.orElseSucceed(() => Option.none<string>()),
    );

  const place = Effect.fn("SandboxSignIns.place")(function* (
    file: string,
    content: string | null,
    isLent: (text: string) => boolean,
  ) {
    const current = yield* fileSystem.readFileString(file).pipe(Effect.option);
    if (Option.isSome(current) && current.value.trim() !== "" && !isLent(current.value)) return;
    if (content === null) {
      yield* fileSystem.remove(file, { force: true });
      return;
    }
    yield* fileSystem.makeDirectory(path.dirname(file), { recursive: true });
    const staged = `${file}.${LENT}`;
    yield* fileSystem.writeFileString(staged, content, { mode: 0o600 });
    yield* fileSystem.rename(staged, file);
  });

  const placeRunelay = Effect.fn("SandboxSignIns.placeRunelay")(function* (
    runelay: NonNullable<SignIns["runelay"]> | null,
  ) {
    const lent = yield* readSecret(RUNELAY_SECRET);
    const server = (yield* settings.getSettings).mcpServers[RUNELAY_MCP_SERVER_NAME];
    const authorization =
      server?.transport.type === "http"
        ? server.transport.headers.find((header) => header.name.toLowerCase() === "authorization")
            ?.value
        : undefined;
    const isLent = authorization !== undefined && Option.contains(lent, digest(authorization));
    if (server !== undefined && !isLent) return;
    if (runelay === null) {
      if (server !== undefined) {
        yield* settings.updateSettings({ mcpServers: { [RUNELAY_MCP_SERVER_NAME]: null } });
      }
      yield* secrets.remove(RUNELAY_SECRET);
      return;
    }
    const value = `Bearer ${runelay.key}`;
    yield* settings.updateSettings({
      mcpServers: {
        [RUNELAY_MCP_SERVER_NAME]: {
          enabled: server?.enabled ?? true,
          transport: {
            type: "http",
            url: runelay.url,
            headers: [{ name: "Authorization", value, sensitive: true }],
          },
        },
      },
    });
    yield* secrets.set(RUNELAY_SECRET, new TextEncoder().encode(digest(value)));
  });

  const write = Effect.fn("SandboxSignIns.write")(function* (input: SignIns) {
    const { claude, codex, github, runelay } = input;
    if (runelay !== undefined) yield* placeRunelay(runelay);
    if (claude !== undefined) {
      yield* place(
        claudePath,
        claude && encodeJson({ claudeAiOauth: claude, lentBy: LENT }),
        isLentFile(isLentClaude),
      );
    }
    if (codex !== undefined) {
      yield* place(
        codexPath,
        codex &&
          encodeJson({
            auth_mode: "chatgpt",
            OPENAI_API_KEY: null,
            tokens: {
              id_token: codex.idToken,
              access_token: codex.accessToken,
              refresh_token: LENT,
              account_id: codex.accountId,
            },
            last_refresh: DateTime.formatIso(yield* DateTime.now),
          }),
        isLentFile(isLentCodex),
      );
    }
    if (github !== undefined) {
      const lent = yield* readSecret(GITHUB_SECRET);
      const isLentHosts = (hosts: string) => {
        const token = githubToken(hosts);
        return (
          token !== undefined && (token === github?.token || Option.contains(lent, digest(token)))
        );
      };
      if (github !== null) {
        const next = new TextEncoder().encode(digest(github.token));
        yield* place(
          githubPath,
          `github.com:\n    oauth_token: ${github.token}\n    git_protocol: https\n`,
          isLentHosts,
        );
        yield* secrets.set(GITHUB_SECRET, next);
      } else if (Option.isSome(lent)) {
        yield* place(githubPath, null, isLentHosts);
        yield* secrets.remove(GITHUB_SECRET);
      }
    }
  });

  const settled = <A, E>(effect: Effect.Effect<A, E>) =>
    lock
      .withPermits(1)(effect)
      .pipe(
        Effect.as(true),
        Effect.catchCause((cause) =>
          Effect.logWarning("Could not update the lent sign-ins", cause).pipe(Effect.as(false)),
        ),
      );

  const grant = Effect.gen(function* () {
    if (!isSandbox) return { token: null };
    const token = base64UrlEncode(yield* random.randomBytes(32));
    yield* secrets.set(GRANT_SECRET, new TextEncoder().encode(digest(token)));
    return { token };
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("Could not grant sandbox lending", cause).pipe(Effect.as({ token: null })),
    ),
  );

  const accepts = Effect.fn("SandboxSignIns.accepts")(function* (token: string) {
    if (!isSandbox) return false;
    return Option.exists(yield* readSecret(GRANT_SECRET), (saved) =>
      sameDigest(saved, digest(token)),
    );
  });

  const revoke = settled(
    write({ claude: null, codex: null, github: null, runelay: null }).pipe(
      Effect.andThen(secrets.remove(GRANT_SECRET)),
    ),
  );

  const put = Effect.fn("SandboxSignIns.put")(function* (input: SignIns) {
    return yield* settled(write(input));
  });

  return SandboxSignIns.of({ grant, accepts, put, revoke });
});

export const layer = Layer.effect(SandboxSignIns, make);

const handler = Effect.gen(function* () {
  const signIns = yield* SandboxSignIns;
  const request = yield* HttpServerRequest.HttpServerRequest;
  const token = /^Bearer (\S+)$/u.exec(request.headers["authorization"] ?? "")?.[1];
  if (token === undefined || !(yield* signIns.accepts(token))) {
    return HttpServerResponse.empty({ status: 401 });
  }
  if (request.method === "DELETE") {
    return HttpServerResponse.empty({ status: (yield* signIns.revoke) ? 204 : 500 });
  }
  const input = yield* request.json.pipe(Effect.flatMap(decodeSignIns), Effect.option);
  if (Option.isNone(input)) return HttpServerResponse.empty({ status: 400 });
  return HttpServerResponse.empty({ status: (yield* signIns.put(input.value)) ? 204 : 500 });
});

export const routeLayer = Layer.mergeAll(
  HttpRouter.add("PUT", SIGN_INS_PATH, handler),
  HttpRouter.add("DELETE", SIGN_INS_PATH, handler),
);

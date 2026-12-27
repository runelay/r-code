import type {
  DesktopGuaraVm,
  DesktopGuaraVmAction,
  DesktopGuaraVmCreateInput,
  DesktopGuaraVmRef,
  DesktopProviderLoginCopyInput,
  DesktopSshEnvironmentTarget,
} from "@t3tools/contracts/ipc";
import { runSshCommand, shellSingleQuote } from "@t3tools/ssh/command";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import * as Hex from "effect/encoding/Hex";
import * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as ElectronSafeStorage from "../electron/ElectronSafeStorage.ts";

export const GUARA_SSH_HOST = "ssh.guara.run";
const API_BASE_URL = "https://api.guaracloud.com/api/v1";
const POLL_INTERVAL = "3 seconds";
const MAX_POLLS = 120;
const RETRY_INTERVAL = "3 seconds";
const MAX_RETRIES = 30;

export class GuaraError extends Schema.TaggedError<GuaraError>()("GuaraError", {
  message: Schema.String,
  cause: Schema.optionalKey(Schema.Defect()),
  transient: Schema.optionalKey(Schema.Boolean),
}) {}

const GuaraVm = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  status: Schema.String,
  failure_reason: Schema.optional(Schema.NullOr(Schema.String)),
  auto_stop_minutes: Schema.optional(Schema.NullOr(Schema.Number)),
  ssh: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        port: Schema.Number,
        user: Schema.String,
        host_key_fingerprints: Schema.Array(Schema.String),
      }),
    ),
  ),
});
type GuaraVm = typeof GuaraVm.Type;

const GuaraVmPage = Schema.Struct({
  data: Schema.Array(GuaraVm),
  next_cursor: Schema.optional(Schema.NullOr(Schema.String)),
});

const decodeVm = Schema.decodeUnknownEffect(GuaraVm);
const decodeVmPage = Schema.decodeUnknownEffect(GuaraVmPage);

export const isGuaraTarget = (target: DesktopSshEnvironmentTarget) =>
  target.hostname === GUARA_SSH_HOST && target.port !== null;

const isGuaraError = Schema.is(GuaraError);

const asGuaraError =
  (message: string) =>
  (cause: unknown): GuaraError =>
    isGuaraError(cause) ? cause : new GuaraError({ message, cause });

const apiKeyPath = Effect.map(DesktopEnvironment.DesktopEnvironment, (environment) =>
  environment.path.join(environment.stateDir, "guara-api-key"),
);

const readApiKey = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const safeStorage = yield* ElectronSafeStorage.ElectronSafeStorage;
  const stored = yield* fileSystem.readFileString(yield* apiKeyPath).pipe(
    Effect.catchIf(
      (cause) => cause.reason._tag === "NotFound",
      () => Effect.succeed(""),
    ),
  );
  if (stored.trim().length === 0) return null;
  const encrypted = yield* Effect.fromResult(Base64.decode(stored.trim()));
  return yield* safeStorage.decryptString(encrypted);
}).pipe(Effect.mapError(asGuaraError("Could not read the saved guara.run API key.")));

const requireApiKey = readApiKey.pipe(
  Effect.filterOrFail(
    (apiKey): apiKey is string => apiKey !== null,
    () => new GuaraError({ message: "Add a guara.run API key first." }),
  ),
);

export const hasApiKey = Effect.map(readApiKey, (apiKey) => apiKey !== null);

export const setApiKey = Effect.fn("GuaraClient.setApiKey")(function* (apiKey: string | null) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* apiKeyPath;
  const trimmed = apiKey?.trim() ?? "";
  if (trimmed.length === 0) {
    return yield* fileSystem
      .remove(path, { force: true })
      .pipe(Effect.mapError(asGuaraError("Could not remove the guara.run API key.")));
  }
  const safeStorage = yield* ElectronSafeStorage.ElectronSafeStorage;
  if (!(yield* safeStorage.isEncryptionAvailable.pipe(Effect.orElseSucceed(() => false)))) {
    return yield* new GuaraError({ message: "Secure storage is unavailable on this system." });
  }
  const encrypted = yield* safeStorage
    .encryptString(trimmed)
    .pipe(Effect.mapError(asGuaraError("Could not encrypt the guara.run API key.")));
  yield* fileSystem
    .writeFileString(path, `${Base64.encode(encrypted)}\n`, { mode: 0o600 })
    .pipe(Effect.mapError(asGuaraError("Could not save the guara.run API key.")));
});

const errorMessage = (body: unknown, status: number) => {
  const message =
    typeof body === "object" && body !== null && "message" in body ? body.message : undefined;
  if (typeof message === "string") return message;
  if (Array.isArray(message)) return message.join("; ");
  return `guara.run request failed with HTTP ${status}.`;
};

const decodeJsonBody = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

const request = Effect.fn("GuaraClient.request")(function* (
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  options: { readonly body?: unknown; readonly idempotencyKey?: string } = {},
) {
  const apiKey = yield* requireApiKey;
  const client = yield* HttpClient.HttpClient;
  const baseRequest = HttpClientRequest.make(method)(`${API_BASE_URL}${path}`, {
    acceptJson: true,
    headers: {
      "X-API-Key": apiKey,
      ...(options.idempotencyKey === undefined
        ? {}
        : { "Idempotency-Key": options.idempotencyKey }),
    },
  });
  const httpRequest =
    options.body === undefined
      ? baseRequest
      : yield* HttpClientRequest.bodyJson(baseRequest, options.body).pipe(
          Effect.mapError(asGuaraError("Could not encode the guara.run request.")),
        );
  return yield* Effect.gen(function* () {
    const response = yield* client
      .execute(httpRequest)
      .pipe(
        Effect.mapError(
          (cause) =>
            new GuaraError({ message: "Could not reach guara.run.", cause, transient: true }),
        ),
      );
    const text = yield* response.text.pipe(
      Effect.mapError(
        (cause) =>
          new GuaraError({
            message: "Could not read the guara.run response.",
            cause,
            transient: true,
          }),
      ),
    );
    const body =
      text.length === 0 ? null : yield* decodeJsonBody(text).pipe(Effect.orElseSucceed(() => null));
    if (response.status >= 200 && response.status < 300) return body;
    const transient = response.status === 429 || response.status >= 500;
    const retryAfter = Number(response.headers["retry-after"]);
    if (response.status === 429 && Number.isFinite(retryAfter) && retryAfter > 0) {
      yield* Effect.sleep(`${Math.min(retryAfter, 30)} seconds`);
    }
    return yield* new GuaraError({ message: errorMessage(body, response.status), transient });
  }).pipe(
    Effect.retry({
      while: (error) => error.transient === true,
      schedule: Schedule.spaced(RETRY_INTERVAL),
      times: MAX_RETRIES,
    }),
  );
});

const readData = (body: unknown) =>
  typeof body === "object" && body !== null && "data" in body ? body.data : undefined;

const summarize = (vm: GuaraVm): DesktopGuaraVm => ({
  id: vm.id,
  name: vm.name,
  status: vm.status,
  failureReason: vm.failure_reason ?? null,
});

const readVm = (id: string) =>
  request("GET", `/vms/${encodeURIComponent(id)}`).pipe(
    Effect.flatMap((body) => decodeVm(readData(body))),
    Effect.mapError(asGuaraError("Unexpected VM data.")),
  );

const findVmByPort = Effect.fn("GuaraClient.findVmByPort")(function* (port: number) {
  let cursor: string | null = null;
  do {
    const query: string = cursor === null ? "" : `&cursor=${encodeURIComponent(cursor)}`;
    const page = yield* request("GET", `/vms?limit=100${query}`).pipe(
      Effect.flatMap(decodeVmPage),
      Effect.mapError(asGuaraError("Unexpected VM list data.")),
    );
    const vm = page.data.find(
      (candidate) => candidate.ssh?.port === port && candidate.status !== "deleted",
    );
    if (vm !== undefined) return vm;
    cursor = page.next_cursor ?? null;
  } while (cursor !== null);
  return null;
});

const waitUntilRunning = Effect.fn("GuaraClient.waitUntilRunning")(function* (initial: GuaraVm) {
  let vm = initial;
  for (let poll = 0; poll < MAX_POLLS; poll++) {
    switch (vm.status) {
      case "running":
        return vm;
      case "stopped":
        yield* request("POST", `/vms/${encodeURIComponent(vm.id)}/start`);
        break;
      case "provisioning":
      case "starting":
      case "stopping":
        yield* Effect.sleep(POLL_INTERVAL);
        break;
      default:
        return yield* new GuaraError({
          message: vm.failure_reason ?? `The guara.run VM ${vm.name} is ${vm.status}.`,
        });
    }
    vm = yield* readVm(vm.id);
  }
  return yield* new GuaraError({ message: `The guara.run VM ${vm.name} did not start in time.` });
});

const sshToolCommand = (tool: "ssh-keygen" | "ssh-keyscan", platform: NodeJS.Platform) =>
  platform === "win32" ? `${tool}.exe` : tool;

const ensureSshPublicKey = Effect.gen(function* () {
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  const fileSystem = yield* FileSystem.FileSystem;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const sshDirectory = environment.path.join(environment.homeDirectory, ".ssh");
  for (const name of ["id_ed25519", "id_ecdsa"]) {
    const publicKeyPath = environment.path.join(sshDirectory, `${name}.pub`);
    if (yield* fileSystem.exists(publicKeyPath)) {
      const publicKey = (yield* fileSystem.readFileString(publicKeyPath)).trim().split(/\r?\n/u)[0];
      if (publicKey) return publicKey;
    }
  }
  const privateKeyPath = environment.path.join(sshDirectory, "id_ed25519");
  if (yield* fileSystem.exists(privateKeyPath)) {
    return yield* new GuaraError({
      message: `${privateKeyPath} has no matching .pub file. Restore it with ssh-keygen -y and try again.`,
    });
  }
  yield* fileSystem.makeDirectory(sshDirectory, { recursive: true, mode: 0o700 });
  const exitCode = yield* spawner.exitCode(
    ChildProcess.make(
      sshToolCommand("ssh-keygen", environment.platform),
      ["-q", "-t", "ed25519", "-N", "", "-C", "r/code", "-f", privateKeyPath],
      { stdin: "ignore" },
    ),
  );
  if (exitCode !== 0) {
    return yield* new GuaraError({ message: "ssh-keygen could not create an SSH key." });
  }
  return (yield* fileSystem.readFileString(`${privateKeyPath}.pub`)).trim();
}).pipe(Effect.mapError(asGuaraError("Could not prepare an SSH key.")));

const pinHostKey = Effect.fn("GuaraClient.pinHostKey")(
  function* (port: number, fingerprints: ReadonlyArray<string>) {
    const environment = yield* DesktopEnvironment.DesktopEnvironment;
    const fileSystem = yield* FileSystem.FileSystem;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const digest = yield* Digest.Digest;
    const hostPattern = `[${GUARA_SSH_HOST}]:${port}`;
    const scanned = yield* spawner.string(
      ChildProcess.make(
        sshToolCommand("ssh-keyscan", environment.platform),
        ["-T", "10", "-p", String(port), GUARA_SSH_HOST],
        { stdin: "ignore", stderr: "ignore" },
      ),
    );
    const trusted: Array<string> = [];
    for (const line of scanned.split(/\r?\n/u)) {
      const [, type, key] = line.trim().split(/\s+/u);
      if (line.startsWith("#") || type === undefined || key === undefined) continue;
      const blob = Base64.decode(key);
      if (blob._tag !== "Success") continue;
      const hash = yield* digest.digest(Digest.sha256, blob.success);
      const fingerprint = `SHA256:${Base64.encode(hash).replace(/=+$/u, "")}`;
      if (fingerprints.includes(fingerprint)) trusted.push(`${hostPattern} ${type} ${key}`);
    }
    if (trusted.length === 0) {
      return yield* new GuaraError({
        message: `The SSH host key of ${hostPattern} does not match the fingerprint guara.run reported.`,
      });
    }
    const knownHostsPath = environment.path.join(environment.homeDirectory, ".ssh", "known_hosts");
    yield* spawner
      .exitCode(
        ChildProcess.make(
          sshToolCommand("ssh-keygen", environment.platform),
          ["-R", hostPattern, "-f", knownHostsPath],
          { stdin: "ignore" },
        ),
      )
      .pipe(Effect.ignore);
    const existing = yield* fileSystem.readFileString(knownHostsPath).pipe(
      Effect.catchIf(
        (cause) => cause.reason._tag === "NotFound",
        () => Effect.succeed(""),
      ),
    );
    const separator = existing.length === 0 || existing.endsWith("\n") ? "" : "\n";
    yield* fileSystem.writeFileString(
      knownHostsPath,
      `${existing}${separator}${trusted.join("\n")}\n`,
    );
  },
  Effect.mapError(asGuaraError("Could not trust the VM's SSH host key.")),
);

export const createVm = Effect.fn("GuaraClient.createVm")(function* (
  input: DesktopGuaraVmCreateInput,
) {
  const publicKey = yield* ensureSshPublicKey;
  const random = yield* SecureRandom.SecureRandom;
  const idempotencyKey = yield* random
    .uuidV4()
    .pipe(Effect.mapError(asGuaraError("Secure randomness is unavailable.")));
  const name = input.name?.trim() ?? "";
  const created = yield* request("POST", "/vms", {
    idempotencyKey,
    body: {
      size: input.size,
      ssh_public_key: publicKey,
      auto_stop_minutes: input.autoStopMinutes,
      ...(name.length === 0 ? {} : { name }),
    },
  }).pipe(
    Effect.flatMap((body) => decodeVm(readData(body))),
    Effect.mapError(asGuaraError("Unexpected VM data.")),
  );
  return summarize(created);
});

export const getVmById = Effect.fn("GuaraClient.getVmById")(function* (id: string) {
  return summarize(yield* readVm(id));
});

export const prepareVm = Effect.fn("GuaraClient.prepareVm")(function* (id: string) {
  const vm = yield* readVm(id);
  if (vm.status !== "running" || vm.ssh === undefined || vm.ssh === null) {
    return yield* new GuaraError({
      message: `The guara.run VM ${vm.name} is not ready for SSH yet.`,
    });
  }
  yield* pinHostKey(vm.ssh.port, vm.ssh.host_key_fingerprints);
  const target: DesktopSshEnvironmentTarget = {
    alias: GUARA_SSH_HOST,
    hostname: GUARA_SSH_HOST,
    username: vm.ssh.user,
    port: vm.ssh.port,
  };
  return target;
});

export const getVm = Effect.fn("GuaraClient.getVm")(function* (port: number) {
  const vm = yield* findVmByPort(port);
  return vm === null ? null : summarize(vm);
});

export const runVmAction = Effect.fn("GuaraClient.runVmAction")(function* (
  vmRef: DesktopGuaraVmRef,
  action: DesktopGuaraVmAction,
) {
  const vm = "id" in vmRef ? { id: vmRef.id } : yield* findVmByPort(vmRef.port);
  if (vm === null) {
    if (action === "delete") return;
    return yield* new GuaraError({ message: "This guara.run VM no longer exists." });
  }
  const path = `/vms/${encodeURIComponent(vm.id)}`;
  if (action === "delete") yield* request("DELETE", path);
  else yield* request("POST", `${path}/${action}`);
});

export const ensureTargetRunning = Effect.fn("GuaraClient.ensureTargetRunning")(function* (
  target: DesktopSshEnvironmentTarget,
) {
  if (!isGuaraTarget(target) || target.port === null || !(yield* hasApiKey)) return;
  const vm = yield* findVmByPort(target.port);
  if (vm === null) return;
  if (vm.status === "stopped" || vm.status === "stopping") {
    return yield* new GuaraError({
      message: `The guara.run VM ${vm.name} is stopped. Start it from Settings → Connections.`,
    });
  }
  yield* waitUntilRunning(vm);
});

const CLAUDE_KEYCHAIN_SERVICE = "Claude Code-credentials";
const ClaudeOnboarding = Schema.fromJsonString(
  Schema.Struct({
    oauthAccount: Schema.optionalKey(Schema.Unknown),
    hasCompletedOnboarding: Schema.optionalKey(Schema.Unknown),
  }),
);
const decodeOnboarding = Schema.decodeUnknownEffect(ClaudeOnboarding);
const encodeOnboarding = Schema.encodeEffect(ClaudeOnboarding);

const REMOTE_WRITE_SCRIPT = `set -e
umask 077
put() { mkdir -p "$(dirname "$HOME/$1")"; printf '%s' "$2" | base64 -d > "$HOME/$1.r-code-tmp"; chmod 600 "$HOME/$1.r-code-tmp"; mv -f "$HOME/$1.r-code-tmp" "$HOME/$1"; }
keep() { [ -e "$HOME/$1" ] || put "$1" "$2"; }
`;

export const copyProviderLogins = Effect.fn("GuaraClient.copyProviderLogins")(
  function* (input: DesktopProviderLoginCopyInput) {
    if (!isGuaraTarget(input.target)) {
      return yield* new GuaraError({ message: "Accounts are only copied to guara.run VMs." });
    }
    const environment = yield* DesktopEnvironment.DesktopEnvironment;
    const fileSystem = yield* FileSystem.FileSystem;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const digest = yield* Digest.Digest;
    const { path, homeDirectory } = environment;
    const readOptional = (file: string) =>
      fileSystem.readFileString(file).pipe(
        Effect.catchIf(
          (cause) => cause.reason._tag === "NotFound",
          () => Effect.succeed(null),
        ),
      );
    const lines: Array<string> = [];
    const put = (mode: "put" | "keep", file: string, content: string) =>
      lines.push(`${mode} ${shellSingleQuote(file)} ${shellSingleQuote(Base64.encode(content))}`);
    const remoteHomes: Array<string | null> = [];
    for (const account of input.accounts) {
      const homePath = account.homePath.trim();
      const localDir =
        homePath.length === 0
          ? path.join(homeDirectory, account.driver === "codex" ? ".codex" : ".claude")
          : path.resolve(
              homePath === "~" || homePath.startsWith("~/")
                ? path.join(homeDirectory, homePath.slice(1))
                : homePath,
            );
      const relative = path.relative(homeDirectory, localDir).split(path.sep).join("/");
      if (relative.length === 0 || relative.startsWith("..") || path.isAbsolute(relative)) {
        return yield* new GuaraError({
          message: `${account.homePath} is outside your home folder, so it can't be copied.`,
        });
      }
      if (account.driver === "codex") {
        const auth = yield* readOptional(path.join(localDir, "auth.json"));
        if (auth === null) {
          remoteHomes.push(null);
          continue;
        }
        put("put", `${relative}/auth.json`, auth);
      } else {
        const service =
          homePath.length === 0
            ? CLAUDE_KEYCHAIN_SERVICE
            : `${CLAUDE_KEYCHAIN_SERVICE}-${Hex.encode(
                yield* digest.digest(Digest.sha256, new TextEncoder().encode(localDir)),
              ).slice(0, 8)}`;
        const credentials =
          environment.platform === "darwin"
            ? (yield* spawner.string(
                ChildProcess.make("security", ["find-generic-password", "-s", service, "-w"], {
                  stdin: "ignore",
                  stderr: "ignore",
                }),
              )).trim()
            : ((yield* readOptional(path.join(localDir, ".credentials.json"))) ?? "");
        if (credentials.length === 0) {
          remoteHomes.push(null);
          continue;
        }
        put("put", `${relative}/.credentials.json`, credentials);
        const configFile = homePath.length === 0 ? ".claude.json" : `${relative}/.claude.json`;
        const config = yield* readOptional(path.join(homeDirectory, configFile));
        const onboarding =
          config === null
            ? null
            : yield* decodeOnboarding(config).pipe(Effect.orElseSucceed(() => null));
        if (onboarding !== null && Object.keys(onboarding).length > 0) {
          put("keep", configFile, yield* encodeOnboarding(onboarding));
        }
      }
      remoteHomes.push(homePath.length === 0 ? "" : `~/${relative}`);
    }
    if (lines.length > 0) {
      yield* runSshCommand(input.target, {
        remoteCommandArgs: ["sh", "-s"],
        stdin: `${REMOTE_WRITE_SCRIPT}${lines.join("\n")}\n`,
      });
    }
    return remoteHomes;
  },
  Effect.mapError((cause) =>
    isGuaraError(cause)
      ? cause
      : new GuaraError({
          message: `Could not copy your accounts to the VM: ${cause.message}`,
          cause,
        }),
  ),
);

export const renewAutoStop = Effect.fn("GuaraClient.renewAutoStop")(function* (port: number) {
  const vm = yield* findVmByPort(port);
  if (vm === null || vm.status !== "running") return;
  const minutes = (yield* readVm(vm.id)).auto_stop_minutes ?? null;
  if (minutes === null) return;
  yield* request("PATCH", `/vms/${encodeURIComponent(vm.id)}`, {
    body: { auto_stop_minutes: minutes },
  });
});

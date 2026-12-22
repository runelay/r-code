import * as EffectNodeStream from "@effect/platform-node/NodeStream";
import * as NodeHttpServerRequest from "@effect/platform-node/NodeHttpServerRequest";
import type {
  SandboxProjectReceiveInput,
  SandboxProjectReceiveResult,
  SandboxProjectSendEvent,
  SandboxProjectSendFailure,
  SandboxProjectSendInput,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import {
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  HttpRouter,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";

import { base64UrlEncode } from "../auth/utils.ts";
import { allowLongUpload } from "../httpResponseErrorGuard.ts";
import * as ProcessRunner from "../processRunner.ts";
import { sandboxUrl } from "./SandboxLending.ts";
import {
  collectSandboxProject,
  packSandboxProject,
  SandboxProjectRefused,
  unpackSandboxProject,
} from "./sandboxProjectArchive.ts";

const PROJECT_PATH = "/api/sandbox/project";
const TOKEN_LIFETIME_MS = 15 * 60_000;
const GIT_OUTPUT_MAX_BYTES = 128 * 1024 * 1024;

class SandboxProjectNotReceived extends Schema.TaggedError<SandboxProjectNotReceived>()(
  "SandboxProjectNotReceived",
  { cause: Schema.Defect() },
) {}

const isRefused = Schema.is(SandboxProjectRefused);

const refusal = (cause: unknown): SandboxProjectSendFailure =>
  isRefused(cause) ? cause.reason : "unreadable";

const folderName = (name: string) =>
  name
    .replace(/[^\p{L}\p{N}._-]+/gu, "-")
    .replace(/^[.-]+|[.-]+$/gu, "")
    .slice(0, 100) || "project";

/** Copies a project from this computer into a sandbox, without a git host in between. */
export class SandboxProjects extends Context.Service<
  SandboxProjects,
  {
    readonly receive: (
      input: SandboxProjectReceiveInput,
    ) => Effect.Effect<SandboxProjectReceiveResult>;
    /** The folder a token fills. Each token works once. */
    readonly claim: (token: string) => Effect.Effect<string | undefined>;
    readonly send: (input: SandboxProjectSendInput) => Stream.Stream<SandboxProjectSendEvent>;
  }
>()("t3/sandbox/SandboxProjects") {}

export const make = Effect.gen(function* () {
  const processes = yield* ProcessRunner.ProcessRunner;
  const http = yield* HttpClient.HttpClient;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const random = yield* SecureRandom.SecureRandom;
  const home = yield* HostProcess.HomeDirectory;
  const machine = yield* Config.String("T3CODE_ENVIRONMENT_MACHINE_KIND").pipe(
    Config.option,
    Effect.orElseSucceed(() => Option.none<string>()),
  );
  const isSandbox = Option.contains(machine, "sandbox");
  const expected = new Map<string, { readonly path: string; readonly expiresAt: number }>();

  const receive = Effect.fn("SandboxProjects.receive")(function* (
    input: SandboxProjectReceiveInput,
  ) {
    if (!isSandbox) return { token: null, path: "" };
    const now = yield* Clock.currentTimeMillis;
    for (const [token, entry] of expected) if (entry.expiresAt <= now) expected.delete(token);
    const taken = new Set([...expected.values()].map((entry) => entry.path));
    const base = path.join(home, folderName(input.name));
    let destination = base;
    for (let suffix = 2; ; suffix += 1) {
      const exists = yield* fileSystem.exists(destination).pipe(Effect.orElseSucceed(() => true));
      if (!exists && !taken.has(destination)) break;
      destination = `${base}-${suffix}`;
    }
    const token = base64UrlEncode(yield* random.randomBytes(32));
    expected.set(token, { path: destination, expiresAt: now + TOKEN_LIFETIME_MS });
    return { token, path: destination };
  });

  const claim = Effect.fn("SandboxProjects.claim")(function* (token: string) {
    const entry = expected.get(token);
    expected.delete(token);
    return entry !== undefined && entry.expiresAt > (yield* Clock.currentTimeMillis)
      ? entry.path
      : undefined;
  });

  const context = yield* Effect.context<never>();
  const git = (cwd: string, args: ReadonlyArray<string>) =>
    Effect.runPromiseWith(context)(
      processes
        .run({
          command: "git",
          args,
          cwd,
          timeout: "2 minutes",
          maxOutputBytes: GIT_OUTPUT_MAX_BYTES,
        })
        .pipe(
          Effect.flatMap((result) =>
            result.code === 0
              ? Effect.succeed(result.stdout)
              : Effect.die(new Error(`git ${args[0]} failed: ${result.stderr.slice(0, 500)}`)),
          ),
        ),
    );

  const transfer = Effect.fn("SandboxProjects.send")(function* (
    input: SandboxProjectSendInput,
    offer: (event: SandboxProjectSendEvent) => Effect.Effect<unknown>,
  ) {
    const url = sandboxUrl(input.url, PROJECT_PATH);
    if (url === undefined) return yield* offer({ type: "failed", reason: "insecure" });
    const cwd = yield* fileSystem.realPath(input.cwd).pipe(Effect.orElseSucceed(() => input.cwd));
    const root = yield* processes
      .run({ command: "git", args: ["rev-parse", "--show-toplevel"], cwd, timeout: "10 seconds" })
      .pipe(
        Effect.map((result) => (result.code === 0 ? result.stdout.trim() : "") || cwd),
        Effect.orElseSucceed(() => cwd),
      );
    const contents = yield* Effect.tryPromise({
      try: () => collectSandboxProject({ root, includeEnvFiles: input.includeEnvFiles, git }),
      catch: refusal,
    });
    let sentBytes = 0;
    const progress = Effect.suspend(() =>
      offer({
        type: "progress",
        sentBytes: Math.min(sentBytes, contents.bytes),
        totalBytes: contents.bytes,
      }),
    );

    let unreadable = false;
    const archive = EffectNodeStream.fromReadable<Uint8Array, unknown>({
      evaluate: () =>
        packSandboxProject(contents, (count) => {
          sentBytes += count;
        }),
      onError: (cause) => {
        unreadable = true;
        return cause;
      },
    });
    const request = http
      .execute(
        HttpClientRequest.put(url).pipe(
          HttpClientRequest.bearerToken(input.token),
          HttpClientRequest.bodyStream(archive, { contentType: "application/gzip" }),
        ),
      )
      .pipe(
        Effect.map((response) => response.status),
        Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
        Effect.provideService(HttpClient.TracerPropagationEnabled, false),
        Effect.tapCause((cause) => Effect.logWarning("Could not send the project", cause)),
        Effect.orElseSucceed(() => 0),
      );
    const status = yield* progress.pipe(
      Effect.repeat(Schedule.spaced("500 millis")),
      Effect.forkScoped,
      Effect.andThen(request),
      Effect.scoped,
    );
    if (status < 200 || status >= 300) {
      return yield* offer({ type: "failed", reason: unreadable ? "unreadable" : "unreachable" });
    }
    const subdirectory = path.relative(root, cwd).split(path.sep).join("/");
    return yield* offer({
      type: "done",
      folder: [contents.folder, subdirectory].filter((part) => part !== "").join("/"),
    });
  });

  const send = (input: SandboxProjectSendInput) =>
    Stream.callback<SandboxProjectSendEvent>((queue) =>
      transfer(input, (event) => Queue.offer(queue, event)).pipe(
        Effect.catch((reason) => Queue.offer(queue, { type: "failed", reason })),
        Effect.andThen(Queue.end(queue)),
      ),
    );

  return SandboxProjects.of({ receive, claim, send });
});

export const layer = Layer.effect(SandboxProjects, make);

const handler = Effect.gen(function* () {
  const projects = yield* SandboxProjects;
  const request = yield* HttpServerRequest.HttpServerRequest;
  const token = /^Bearer (\S+)$/u.exec(request.headers["authorization"] ?? "")?.[1];
  const destination = token === undefined ? undefined : yield* projects.claim(token);
  if (destination === undefined) return HttpServerResponse.empty({ status: 401 });
  const incoming = NodeHttpServerRequest.toIncomingMessage(request);
  allowLongUpload(incoming);
  const received = yield* Effect.tryPromise({
    try: () => unpackSandboxProject(incoming, destination),
    catch: (cause) => new SandboxProjectNotReceived({ cause }),
  }).pipe(
    Effect.as(true),
    Effect.catchCause((cause) =>
      Effect.logWarning("Could not receive the project", cause).pipe(Effect.as(false)),
    ),
  );
  return HttpServerResponse.empty({ status: received ? 204 : 500 });
});

export const routeLayer = HttpRouter.add("PUT", PROJECT_PATH, handler);

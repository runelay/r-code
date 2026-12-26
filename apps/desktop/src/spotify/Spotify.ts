import type { DesktopSpotifyCommand, DesktopSpotifyState } from "@t3tools/contracts/ipc";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";

const BUNDLE_ID = "com.spotify.client";
const OSASCRIPT = "/usr/bin/osascript";
const OPEN = "/usr/bin/open";
const AUTOMATION_SETTINGS_URL =
  "x-apple.systempreferences:com.apple.preference.security?Privacy_Automation";
const FIELD_SEPARATOR = "\u001e";
const SCRIPT_TIMEOUT = Duration.seconds(5);
const COMMAND_SETTLE = Duration.millis(150);

const PROBE_SCRIPT = `application id "${BUNDLE_ID}" is running`;

const STATUS_SCRIPT = `on txt(v)
    try
        if v is missing value then return ""
        return v as text
    on error
        return ""
    end try
end txt
if application id "${BUNDLE_ID}" is not running then return "closed"
set trackId to ""
set trackName to ""
set trackArtist to ""
set trackAlbum to ""
set trackArtwork to ""
set trackDuration to 0
set playerPosition to 0
tell application id "${BUNDLE_ID}"
    set playerState to player state as text
    try
        set playerPosition to player position
    end try
    try
        set currentTrack to current track
        set trackId to id of currentTrack
        set trackName to name of currentTrack
        set trackArtist to artist of currentTrack
        set trackAlbum to album of currentTrack
        set trackArtwork to artwork url of currentTrack
        set trackDuration to duration of currentTrack
    end try
end tell
set sep to character id 30
return playerState & sep & my txt(trackId) & sep & my txt(trackName) & sep & my txt(trackArtist) & sep & my txt(trackAlbum) & sep & my txt(trackArtwork) & sep & my txt(trackDuration) & sep & ((round (playerPosition * 1000)) as text)`;

const COMMAND_VERBS: Record<DesktopSpotifyCommand, string> = {
  playpause: "playpause",
  next: "next track",
  previous: "previous track",
};

const commandScript = (command: DesktopSpotifyCommand) =>
  `if application id "${BUNDLE_ID}" is running then tell application id "${BUNDLE_ID}" to ${COMMAND_VERBS[command]}`;

type ScriptOutcome =
  | { readonly kind: "output"; readonly text: string }
  | { readonly kind: "denied" }
  | { readonly kind: "failed" };

const scriptFailed: ScriptOutcome = { kind: "failed" };

const unavailable: DesktopSpotifyState = { phase: "unavailable" };
const closed: DesktopSpotifyState = { phase: "closed" };
const denied: DesktopSpotifyState = { phase: "denied" };
const idle: DesktopSpotifyState = { phase: "idle" };

const toMilliseconds = (value: string | undefined) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

const toArtworkUrl = (value: string | undefined) =>
  value !== undefined && value.startsWith("https://") ? value : null;

export function parseSpotifyStatus(text: string): DesktopSpotifyState {
  if (text === "closed") return closed;
  const fields = text.split(FIELD_SEPARATOR);
  const id = fields[1];
  if (fields.length < 8 || id === undefined || id === "") return idle;
  return {
    phase: "track",
    track: {
      id,
      name: fields[2] ?? "",
      artist: fields[3] ?? "",
      album: fields[4] ?? "",
      artworkUrl: toArtworkUrl(fields[5]),
      durationMs: toMilliseconds(fields[6]),
      positionMs: toMilliseconds(fields[7]),
      isPlaying: fields[0]?.toLowerCase() === "playing",
    },
  };
}

export class Spotify extends Context.Service<
  Spotify,
  {
    readonly state: Effect.Effect<DesktopSpotifyState>;
    readonly sendCommand: (command: DesktopSpotifyCommand) => Effect.Effect<DesktopSpotifyState>;
    readonly open: Effect.Effect<void>;
    readonly openAutomationSettings: Effect.Effect<void>;
  }
>()("@t3tools/desktop/spotify/Spotify") {}

export const layer = Layer.effect(
  Spotify,
  Effect.gen(function* () {
    const environment = yield* DesktopEnvironment.DesktopEnvironment;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const hostEnvironment = yield* HostProcess.Environment;
    const supported = environment.platform === "darwin";

    const run = (command: string, args: readonly string[]) =>
      Effect.scoped(
        Effect.gen(function* () {
          const handle = yield* spawner.spawn(
            ChildProcess.make(command, args, { stdin: "ignore", env: hostEnvironment }),
          );
          const [stdout, stderr, exitCode] = yield* Effect.all(
            [
              handle.stdout.pipe(Stream.decodeText(), Stream.mkString),
              handle.stderr.pipe(Stream.decodeText(), Stream.mkString),
              handle.exitCode,
            ],
            { concurrency: "unbounded" },
          );
          if (Number(exitCode) === 0) {
            return { kind: "output", text: stdout.replace(/[\r\n]+$/, "") } as const;
          }
          if (stderr.includes("-1743") || stderr.includes("-1744")) {
            return { kind: "denied" } as const;
          }
          return scriptFailed;
        }),
      ).pipe(
        Effect.timeoutOrElse({
          duration: SCRIPT_TIMEOUT,
          orElse: () => Effect.succeed(scriptFailed),
        }),
        Effect.orElseSucceed(() => scriptFailed),
      );

    const runScript = (script: string) => run(OSASCRIPT, ["-e", script]);

    let installed = true;
    let last: DesktopSpotifyState = unavailable;

    const probeInstalled = runScript(PROBE_SCRIPT).pipe(
      Effect.map((outcome) => {
        installed = outcome.kind === "output";
        return installed;
      }),
    );

    const read = Effect.gen(function* () {
      if (!supported) return unavailable;
      if (!installed && !(yield* probeInstalled)) return unavailable;
      const outcome = yield* runScript(STATUS_SCRIPT);
      if (outcome.kind === "denied") return denied;
      if (outcome.kind === "output") return parseSpotifyStatus(outcome.text);
      if (!(yield* probeInstalled)) return unavailable;
      return last.phase === "track" ? last : idle;
    });

    const state = read.pipe(
      Effect.tap((next) =>
        Effect.sync(() => {
          last = next;
        }),
      ),
      Effect.withSpan("Spotify.state"),
    );

    return Spotify.of({
      state,
      sendCommand: Effect.fn("Spotify.sendCommand")(function* (command) {
        if (!supported || !installed) return unavailable;
        const outcome = yield* runScript(commandScript(command));
        if (outcome.kind === "denied") {
          last = denied;
          return denied;
        }
        yield* Effect.sleep(COMMAND_SETTLE);
        return yield* state;
      }),
      open: Effect.suspend(() =>
        supported ? Effect.asVoid(run(OPEN, ["-b", BUNDLE_ID])) : Effect.void,
      ).pipe(Effect.withSpan("Spotify.open")),
      openAutomationSettings: Effect.suspend(() =>
        supported ? Effect.asVoid(run(OPEN, [AUTOMATION_SETTINGS_URL])) : Effect.void,
      ).pipe(Effect.withSpan("Spotify.openAutomationSettings")),
    });
  }),
);

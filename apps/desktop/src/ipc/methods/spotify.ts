import { DesktopSpotifyCommandSchema, DesktopSpotifyStateSchema } from "@t3tools/contracts/ipc";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as Spotify from "../../spotify/Spotify.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";

export const getSpotifyState = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SPOTIFY_GET_STATE_CHANNEL,
  payload: Schema.Void,
  result: DesktopSpotifyStateSchema,
  handler: Effect.fn("desktop.ipc.spotify.getState")(function* () {
    return yield* (yield* Spotify.Spotify).state;
  }),
});

export const sendSpotifyCommand = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SPOTIFY_SEND_COMMAND_CHANNEL,
  payload: DesktopSpotifyCommandSchema,
  result: DesktopSpotifyStateSchema,
  handler: Effect.fn("desktop.ipc.spotify.sendCommand")(function* (command) {
    return yield* (yield* Spotify.Spotify).sendCommand(command);
  }),
});

export const openSpotify = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SPOTIFY_OPEN_CHANNEL,
  payload: Schema.Void,
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.spotify.open")(function* () {
    yield* (yield* Spotify.Spotify).open;
  }),
});

export const openSpotifyAutomationSettings = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SPOTIFY_OPEN_AUTOMATION_SETTINGS_CHANNEL,
  payload: Schema.Void,
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.spotify.openAutomationSettings")(function* () {
    yield* (yield* Spotify.Spotify).openAutomationSettings;
  }),
});

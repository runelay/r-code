import type { DesktopSpotifyCommand, DesktopSpotifyState } from "@t3tools/contracts/ipc";
import { useSyncExternalStore } from "react";

const POLL_INTERVAL_MS = 1500;

export interface SpotifySnapshot {
  readonly state: DesktopSpotifyState;
  readonly receivedAt: number;
}

let snapshot: SpotifySnapshot = { state: { phase: "unavailable" }, receivedAt: 0 };
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
let pollInFlight = false;
let commandEpoch = 0;

function sameState(current: DesktopSpotifyState, next: DesktopSpotifyState): boolean {
  if (current.phase !== next.phase) return false;
  if (current.phase !== "track" || next.phase !== "track") return true;
  const a = current.track;
  const b = next.track;
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.artist === b.artist &&
    a.artworkUrl === b.artworkUrl &&
    a.durationMs === b.durationMs &&
    a.positionMs === b.positionMs &&
    a.isPlaying === b.isPlaying
  );
}

function publish(state: DesktopSpotifyState): void {
  if (sameState(snapshot.state, state)) return;
  snapshot = { state, receivedAt: Date.now() };
  for (const listener of listeners) listener();
}

async function poll(): Promise<void> {
  const bridge = window.desktopBridge?.spotify;
  if (!bridge || pollInFlight) return;
  pollInFlight = true;
  const epoch = commandEpoch;
  const state = await bridge.getState().catch(() => null);
  pollInFlight = false;
  if (state && epoch === commandEpoch && listeners.size > 0) publish(state);
}

function syncTimer(): void {
  const active = listeners.size > 0 && document.visibilityState === "visible";
  if (active && timer === undefined) {
    void poll();
    timer = setInterval(() => void poll(), POLL_INTERVAL_MS);
  } else if (!active && timer !== undefined) {
    clearInterval(timer);
    timer = undefined;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) document.addEventListener("visibilitychange", syncTimer);
  syncTimer();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) document.removeEventListener("visibilitychange", syncTimer);
    syncTimer();
  };
}

function getSnapshot(): SpotifySnapshot {
  return snapshot;
}

export function spotifyElapsedMs(current: SpotifySnapshot, now: number): number {
  if (current.state.phase !== "track") return 0;
  const { durationMs, positionMs, isPlaying } = current.state.track;
  const elapsed = isPlaying ? positionMs + (now - current.receivedAt) : positionMs;
  return Math.min(Math.max(elapsed, 0), durationMs);
}

export function sendSpotifyCommand(command: DesktopSpotifyCommand): void {
  const bridge = window.desktopBridge?.spotify;
  if (!bridge) return;
  commandEpoch += 1;
  const epoch = commandEpoch;
  if (command === "playpause" && snapshot.state.phase === "track") {
    const track = snapshot.state.track;
    publish({
      phase: "track",
      track: {
        ...track,
        isPlaying: !track.isPlaying,
        positionMs: spotifyElapsedMs(snapshot, Date.now()),
      },
    });
  }
  void bridge.sendCommand(command).then(
    (state) => {
      if (epoch === commandEpoch) publish(state);
    },
    () => undefined,
  );
}

export function openSpotify(): void {
  void window.desktopBridge?.spotify?.open().then(poll, () => undefined);
}

export function openSpotifyAutomationSettings(): void {
  void window.desktopBridge?.spotify?.openAutomationSettings().catch(() => undefined);
}

export function useSpotifySnapshot(): SpotifySnapshot {
  return useSyncExternalStore(subscribe, getSnapshot);
}

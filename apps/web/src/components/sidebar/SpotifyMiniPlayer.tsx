import type { DesktopSpotifyTrack } from "@t3tools/contracts/ipc";
import { useGT } from "gt-react";
import {
  LockIcon,
  PauseIcon,
  PlayIcon,
  SkipBackIcon,
  SkipForwardIcon,
} from "~/components/appIcons";
import { type ComponentProps, type ReactNode, useState } from "react";

import { observeResize } from "~/lib/observeResize";

import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  openSpotify,
  openSpotifyAutomationSettings,
  sendSpotifyCommand,
  useSpotifySnapshot,
} from "./spotifyPlayerStore";

function SpotifyGlyph(props: ComponentProps<"svg">) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z" />
    </svg>
  );
}

function SpotifySlimRow({
  icon,
  label,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left text-xs font-medium text-sidebar-muted-foreground outline-none hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
}

function SpotifyArtwork({ url }: { url: string | null }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  return (
    <span className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-sidebar-row-hover text-sidebar-muted-foreground">
      {url !== null && failedUrl !== url ? (
        <img
          src={url}
          alt=""
          draggable={false}
          className="size-full object-cover"
          onError={() => setFailedUrl(url)}
        />
      ) : (
        <SpotifyGlyph className="size-4" />
      )}
    </span>
  );
}

function SpotifyNowPlaying({ track }: { track: DesktopSpotifyTrack | null }) {
  const gt = useGT();
  const isPlaying = track?.isPlaying ?? false;
  const progress =
    track !== null && track.durationMs > 0
      ? Math.min(Math.max(track.positionMs / track.durationMs, 0), 1)
      : 0;
  return (
    <div className="flex flex-col gap-1.5 px-2 py-1.5">
      <div className="flex items-center gap-1">
        <SharedTooltipTrigger
          label={gt`Open Spotify`}
          render={
            <button
              type="button"
              onClick={openSpotify}
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            />
          }
        >
          <SpotifyArtwork url={track?.artworkUrl ?? null} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-xs font-medium text-sidebar-foreground">
              {track?.name || gt`Nothing playing`}
            </span>
            {track?.artist ? (
              <span className="truncate text-2xs text-sidebar-muted-foreground">
                {track.artist}
              </span>
            ) : null}
          </span>
        </SharedTooltipTrigger>
        <div className="flex shrink-0 items-center">
          <SharedTooltipTrigger
            label={gt`Previous`}
            render={
              <Button
                variant="ghost-muted"
                size="icon-xs"
                aria-label={gt`Previous`}
                onClick={() => sendSpotifyCommand("previous")}
              />
            }
          >
            <SkipBackIcon className="fill-current" />
          </SharedTooltipTrigger>
          <SharedTooltipTrigger
            label={isPlaying ? gt`Pause` : gt`Play`}
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={isPlaying ? gt`Pause` : gt`Play`}
                onClick={() => sendSpotifyCommand("playpause")}
              />
            }
          >
            {isPlaying ? (
              <PauseIcon className="fill-current" />
            ) : (
              <PlayIcon className="fill-current" />
            )}
          </SharedTooltipTrigger>
          <SharedTooltipTrigger
            label={gt`Next`}
            render={
              <Button
                variant="ghost-muted"
                size="icon-xs"
                aria-label={gt`Next`}
                onClick={() => sendSpotifyCommand("next")}
              />
            }
          >
            <SkipForwardIcon className="fill-current" />
          </SharedTooltipTrigger>
        </div>
      </div>
      {track !== null ? (
        <div aria-hidden="true" className="h-0.5 overflow-hidden rounded-full bg-sidebar-row-hover">
          <div
            className="h-full origin-left rounded-full bg-sidebar-muted-foreground"
            style={{ transform: `scaleX(${progress})` }}
          />
        </div>
      ) : null}
    </div>
  );
}

// The rail centers its Settings button on this row, whatever the player's height.
function observePlayerHeight(node: HTMLDivElement) {
  const columns = node.closest<HTMLElement>("[data-sidebar-columns]");
  if (!columns) return;
  const stop = observeResize(node, ([entry]) => {
    const height = entry?.borderBoxSize[0]?.blockSize ?? node.offsetHeight;
    if (height > 0) columns.style.setProperty("--sidebar-player-height", `${height}px`);
    else columns.style.removeProperty("--sidebar-player-height");
  });
  return () => {
    stop();
    columns.style.removeProperty("--sidebar-player-height");
  };
}

export function SpotifyMiniPlayer() {
  return (
    <div ref={observePlayerHeight}>
      <SpotifyPlayerBody />
    </div>
  );
}

function SpotifyPlayerBody() {
  const gt = useGT();
  const { state } = useSpotifySnapshot();
  switch (state.phase) {
    case "unavailable":
      return null;
    case "closed":
      return (
        <SpotifySlimRow
          icon={<SpotifyGlyph className="size-4 shrink-0" />}
          label={gt`Open Spotify`}
          onClick={openSpotify}
        />
      );
    case "denied":
      return (
        <SpotifySlimRow
          icon={<LockIcon className="size-4 shrink-0" />}
          label={gt`Allow Spotify control`}
          onClick={openSpotifyAutomationSettings}
        />
      );
    case "idle":
      return <SpotifyNowPlaying track={null} />;
    case "track":
      return <SpotifyNowPlaying track={state.track} />;
  }
}

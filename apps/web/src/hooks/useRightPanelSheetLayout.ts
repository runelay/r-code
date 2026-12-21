import { useSyncExternalStore } from "react";

import { observeResize } from "../lib/observeResize";
import { useOwnerWindow } from "../lib/ownerWindow";
import {
  RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY,
  RIGHT_PANEL_SHEET_MAX_WIDTH,
} from "../rightPanelLayout";

// Element fullscreen grows the viewport to the screen. Switching layout then would remount
// the panel, and removing the fullscreen element (e.g. a video) makes the browser exit fullscreen.
// Kept per window, so a thread pop-out follows its own size.
const sheetLayoutBeforeFullscreen = new WeakMap<Window, boolean>();

export function readRightPanelSheetLayout(
  view: Window,
  workspace = view.document.querySelector<HTMLElement>("[data-chat-workspace]"),
) {
  if (view.document.fullscreenElement) return sheetLayoutBeforeFullscreen.get(view) ?? false;
  const width = workspace?.clientWidth;
  const sheetLayout = width
    ? width <= RIGHT_PANEL_SHEET_MAX_WIDTH
    : view.matchMedia(RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY).matches;
  sheetLayoutBeforeFullscreen.set(view, sheetLayout);
  return sheetLayout;
}

function getServerSnapshot() {
  return false;
}

export function useRightPanelSheetLayout(workspace: HTMLElement | null = null): boolean {
  const view = useOwnerWindow();
  const subscribe = (callback: () => void) => {
    const stop = workspace ? observeResize(workspace, callback) : undefined;
    const mql = view.matchMedia(RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY);
    mql.addEventListener("change", callback);
    view.document.addEventListener("fullscreenchange", callback);
    return () => {
      stop?.();
      mql.removeEventListener("change", callback);
      view.document.removeEventListener("fullscreenchange", callback);
    };
  };
  return useSyncExternalStore(
    subscribe,
    () => readRightPanelSheetLayout(view, workspace),
    getServerSnapshot,
  );
}

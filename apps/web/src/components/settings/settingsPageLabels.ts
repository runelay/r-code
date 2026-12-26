import { msg, type Msg } from "gt-react";

import { SETTINGS_SECTION_LABELS } from "./settingsSearch";

export const SETTINGS_LABEL = msg("Settings");

const SETTINGS_PAGE_LABELS: Readonly<Record<string, string | Msg>> = {
  ...SETTINGS_SECTION_LABELS,
  "/settings/diagnostics": msg("Diagnostics"),
  "/settings/open-source-licenses": msg("Open source licenses"),
};

/** The name a settings page shows beside its back arrow. */
export function settingsPageLabel(pathname: string): string | Msg | null {
  const normalizedPathname = pathname.replace(/\/+$/, "") || "/";
  return SETTINGS_PAGE_LABELS[normalizedPathname] ?? null;
}

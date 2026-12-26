import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { mergeWithDefaultKeybindings } from "@t3tools/shared/keybindings";
import { msg, useGT, useMessages, part, plural } from "gt-react";
import type { ComponentType } from "react";

import { APP_VERSION } from "../../branding";
import { useTheme } from "../../hooks/useTheme";
import { useClientSettings } from "../../hooks/useSettings";
import { usePrimaryEnvironment } from "../../state/environments";
import { providersIgnoringCheckedAtAtom } from "../../state/server";
import { getThemeDefinition } from "../../themePalette";
import { NOTIFICATION_MODE_LABELS } from "../../threadNotifications";
import { buildKeybindingRows } from "./KeybindingsSettings.logic";
import { useSettingsScope } from "./SettingsScopeContext";
import { STANDARD_THEME_CARDS } from "./ThemePreviewCircles";
import type { SettingsPath } from "./settingsSearch";
import { useScopedSettings } from "./useScopedSettings";

/**
 * The muted line beside each page on the settings list. A page whose state reads cheaply shows
 * it, from the same settings the page shows; any other page names what is inside it.
 */
export const SETTINGS_PAGE_SUMMARIES: Readonly<Record<SettingsPath, string | ComponentType>> = {
  "/settings/general": GeneralSummary,
  "/settings/appearance": AppearanceSummary,
  "/settings/chat": msg("Send shortcut, follow-ups"),
  "/settings/diffs": msg("Diff layout, colors"),
  "/settings/keybindings": KeybindingsSummary,
  "/settings/voice": msg("Transcribe"),
  "/settings/providers": ProvidersSummary,
  "/settings/tools": msg("MCP servers"),
  "/settings/threads": msg("Model, permissions, snooze"),
  "/settings/browser": msg("Profiles, zoom"),
  "/settings/devices": msg("Device sources, agent access"),
  "/settings/projects": msg("Actions, repositories"),
  "/settings/source-control": msg("Accounts, commit messages"),
  "/settings/worktrees": msg("Branch naming, location"),
  "/settings/connections": EnvironmentsSummary,
  "/settings/access": msg("r/code Connect, network access"),
  "/settings/secrets": msg("Secret providers"),
  "/settings/maintenance": msg("Background activity, storage"),
  "/settings/about": AboutSummary,
  "/settings/archived": msg("Archived threads"),
  "/settings/diagnostics": msg("Logs, telemetry"),
};

/** General: the thread notifications choice, as its picker names it. */
function GeneralSummary() {
  const gt = useGT();
  const m = useMessages();
  const mode = useScopedSettings((settings) => settings.notificationMode);
  return <>{mode === "off" ? gt`Notifications off` : m(NOTIFICATION_MODE_LABELS[mode])}</>;
}

/** Appearance: the color scheme tile that is pressed, and the theme in use. */
function AppearanceSummary() {
  const gt = useGT();
  const { appearanceMode, theme, themeHalves, resolvedTheme } = useTheme();
  const scheme =
    appearanceMode === "system" ? gt`System` : appearanceMode === "light" ? gt`Light` : gt`Dark`;
  // As the page's theme grid reads it: the half for the shown appearance, else the base theme,
  // and the standard theme when neither names one it knows.
  const owner = themeHalves?.[resolvedTheme] ?? getThemeDefinition(theme)?.id ?? null;
  const themeLabel =
    (owner === null ? null : getThemeDefinition(owner)?.label) ?? STANDARD_THEME_CARDS[0]?.label;
  return <>{themeLabel ? `${scheme} · ${themeLabel}` : scheme}</>;
}

/** Keybindings: the shortcuts its list shows with a key, defaults included. */
function KeybindingsSummary() {
  const gt = useGT();
  const m = useMessages();
  const sendShortcut = useClientSettings((settings) => settings.sendShortcut);
  const serverKeybindings = useSettingsScope().environment?.serverConfig?.keybindings;
  const rows = buildKeybindingRows(
    mergeWithDefaultKeybindings(serverKeybindings ?? []),
    navigator.platform,
    sendShortcut,
    m,
  );
  const count = rows.filter((row) => !row.isUnassigned && row.key !== "").length;
  return (
    <>
      {gt`${plural(
        { count },
        { one: part`${{ count }} shortcut`, other: part`${{ count }} shortcuts` },
      )}`}
    </>
  );
}

/** Providers: how many of the environment's provider instances are on. */
function ProvidersSummary() {
  const { environment } = useSettingsScope();
  return environment ? (
    <ProvidersOn environmentId={environment.environmentId} />
  ) : (
    <ProvidersInside />
  );
}

function ProvidersOn({ environmentId }: { environmentId: EnvironmentId }) {
  const gt = useGT();
  const providers = useAtomValue(providersIgnoringCheckedAtAtom(environmentId));
  if (providers.length === 0) return <ProvidersInside />;
  const on = providers.filter((provider) => provider.enabled).length;
  return <>{gt`${{ on }} of ${{ total: providers.length }} on`}</>;
}

function ProvidersInside() {
  const gt = useGT();
  return <>{gt`Agents, accounts, models`}</>;
}

/** Environments: this machine's name. */
function EnvironmentsSummary() {
  const gt = useGT();
  const environment = usePrimaryEnvironment();
  return <>{environment?.label ?? gt`Machines and links`}</>;
}

/** About: the version this app runs. */
function AboutSummary() {
  const gt = useGT();
  return <>{gt`Version ${{ version: APP_VERSION }}`}</>;
}

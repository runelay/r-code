import { type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { RUNELAY_MCP_SERVER_NAME } from "@t3tools/contracts/runelay";
import { T, useGT } from "gt-react";
import { BrainIcon, GraduationCapIcon, PlugIcon } from "~/components/appIcons";
import * as Schema from "effect/Schema";
import { type ReactNode, useState } from "react";

import { isElectron } from "../../env";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import {
  useClientSettings,
  useClientSettingsHydrationStatus,
  useEnvironmentSettings,
} from "../../hooks/useSettings";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { RunelayConnect } from "../runelay/RunelayConnect";
import { SettingsTile } from "../settings/SettingsTile";
import { SidebarInset } from "../ui/sidebar";
import { WorkspacePageHeader } from "../WorkspacePageHeader";

const DONE_STORAGE_KEY = "rcode:welcome-runelay-done:v1";

function WelcomeIntro() {
  return (
    <div className="flex w-full flex-col gap-5">
      <div className="text-center text-balance">
        <h1 className="text-2xl font-semibold tracking-tight">
          <T>Welcome to r/code</T>
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          <T>runelay is the memory behind it. Every agent you use here shares the same one.</T>
        </p>
      </div>
      <ul className="flex w-full flex-col gap-3 text-sm">
        <li className="flex items-center gap-3">
          <SettingsTile icon={BrainIcon} tint="purple" />
          <T>Memories: agents remember what you decided</T>
        </li>
        <li className="flex items-center gap-3">
          <SettingsTile icon={GraduationCapIcon} tint="orange" />
          <T>Skills: teach a task once, use it in any agent</T>
        </li>
        <li className="flex items-center gap-3">
          <SettingsTile icon={PlugIcon} tint="blue" />
          <T>Connectors: Gmail, GitHub, Linear and more, signed in once</T>
        </li>
      </ul>
    </div>
  );
}

export function RunelayWelcomeStep({
  enabled,
  environmentId,
  children,
}: {
  readonly enabled: boolean;
  readonly environmentId: EnvironmentId;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const hydrated = useClientSettingsHydrationStatus() === "ready";
  const onboardingDone = useClientSettings((settings) => settings.onboardingCompletedAt) !== null;
  const alreadySaved = useEnvironmentSettings(
    environmentId,
    (settings) => settings.mcpServers[RUNELAY_MCP_SERVER_NAME] !== undefined,
  );
  const [done, setDone] = useLocalStorage(DONE_STORAGE_KEY, false, Schema.Boolean);
  const [doneNow, setDoneNow] = useState(false);
  if (!enabled || !isElectron || !hydrated || onboardingDone || alreadySaved || done || doneNow) {
    return children;
  }
  const finish = () => {
    setDoneNow(true);
    setDone(true);
  };
  return (
    <SidebarInset
      {...workspaceAreaProps("home", 1, gt`Welcome`)}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron />
        <RunelayConnect
          environmentId={environmentId}
          status="not-connected"
          intro={<WelcomeIntro />}
          onSkip={finish}
          onConnected={finish}
        />
      </div>
    </SidebarInset>
  );
}

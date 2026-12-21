import { createFileRoute } from "@tanstack/react-router";

import { RunelayPage } from "../components/runelay/RunelayPage";
import { SidebarInset } from "../components/ui/sidebar";

export const Route = createFileRoute("/_chat/runelay")({ component: RunelayRoute });

function RunelayRoute() {
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden">
      <RunelayPage />
    </SidebarInset>
  );
}

import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ChevronsUpDownIcon } from "~/components/appIcons";

import { cn } from "../../lib/utils";
import {
  useEnvironmentConnected,
  useEnvironmentLabel,
  usePrimaryEnvironmentId,
} from "../../state/environments";
import { RbotsMark } from "../RbotsMark";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
export function SidebarEnvironmentPill() {
  const gt = useGT();
  const navigate = useNavigate();
  const environmentId = usePrimaryEnvironmentId();
  const label = useEnvironmentLabel(environmentId);
  const connected = useEnvironmentConnected(environmentId);
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          aria-label={gt`Environments`}
          className="flex h-7 min-w-0 cursor-pointer items-center gap-2 rounded-md px-1.5 text-sm font-medium text-sidebar-foreground outline-hidden [-webkit-app-region:no-drag] hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onClick={() => void navigate({ to: "/settings/connections" })}
        />
      }
      label={gt`Environments`}
      side="bottom"
    >
      <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
        <RbotsMark className="size-3" />
      </span>
      <span className="truncate">{label ?? gt`This device`}</span>
      <span
        aria-hidden
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          connected ? "bg-success-foreground" : "bg-sidebar-muted-foreground",
        )}
      />
      <ChevronsUpDownIcon className="size-3 shrink-0 text-sidebar-muted-foreground" />
    </SharedTooltipTrigger>
  );
}

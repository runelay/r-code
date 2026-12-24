import type { ComponentProps } from "react";

import { cn } from "../../lib/utils";

export function SettingsGroup({
  variant = "grouped",
  divided = true,
  className,
  ...props
}: ComponentProps<"div"> & {
  variant?: "grouped" | "plain";
  divided?: boolean;
}) {
  return (
    <div
      data-slot="settings-group"
      // calmPages.css draws the hairline between rows, inset to the rows' text column.
      data-settings-divided={variant === "grouped" && divided ? "" : undefined}
      {...props}
      className={cn(
        "relative overflow-visible text-foreground",
        // Rows sit on the page; hairlines between them and space between groups do the grouping.
        variant === "plain" && "space-y-1",
        variant === "grouped" && divided && "[&>[data-slot=settings-row]]:rounded-none",
        className,
      )}
    />
  );
}

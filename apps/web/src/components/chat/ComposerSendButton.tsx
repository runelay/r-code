import { ArrowUpIcon } from "~/components/appIcons";
import type { ComponentProps } from "react";

import { cn } from "~/lib/utils";

import { Spinner } from "../ui/spinner";

/** The round button that posts a comment from a composer card. */
export function ComposerSendButton({
  pending,
  size = "default",
  className,
  ...props
}: Omit<ComponentProps<"button">, "children"> & { pending: boolean; size?: "sm" | "default" }) {
  return (
    <button
      type="button"
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-message-action text-message-action-foreground shadow-xs transition-all duration-150 enabled:cursor-pointer enabled:shadow-message-action/24 enabled:inset-shadow-control-highlight hover:scale-105 hover:bg-message-action-hover active:shadow-none active:inset-shadow-control-pressed disabled:pointer-events-none disabled:bg-foreground/12 disabled:text-muted-foreground disabled:shadow-none",
        size === "sm" ? "size-6" : "size-8",
        className,
      )}
      {...props}
    >
      {pending ? (
        <Spinner size="sm" aria-hidden />
      ) : (
        <ArrowUpIcon aria-hidden className={size === "sm" ? "size-3.5" : "size-4"} />
      )}
    </button>
  );
}

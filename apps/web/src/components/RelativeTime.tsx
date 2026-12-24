import { formatCompactRelativeElapsed } from "@t3tools/client-runtime/relative-time";
import { useMessages } from "gt-react";

import { useRelativeTimeState } from "../hooks/useRelativeTimeState";

// Use a live clock because the compiler caches inline formatting on the timestamp.
export function RelativeTime(props: { timestamp: string }) {
  const relative = useRelativeTimeState(props.timestamp);
  if (relative.status !== "relative") return null;
  return relative.label;
}

/** The bare "5m" or "now", with the whole phrase for screen readers. */
export function CompactRelativeTime(props: { timestamp: string }) {
  const m = useMessages();
  const relative = useRelativeTimeState(props.timestamp);
  if (relative.status !== "relative") return null;
  return (
    <>
      <span aria-hidden>
        {relative.suffix === null ? formatCompactRelativeElapsed(0, m) : relative.value}
      </span>
      <span className="sr-only">{relative.label}</span>
    </>
  );
}

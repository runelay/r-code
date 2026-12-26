import { CircleAlertIcon } from "~/components/appIcons";

import type { ComposerBannerStackItem } from "./ComposerBannerStack";

/** A prompt too long to send, as an error notice that takes the composer's activity pill. */
export function promptLengthStatusItem(message: string | null): ComposerBannerStackItem | null {
  if (!message) return null;
  return {
    id: "prompt-length",
    variant: "error",
    icon: <CircleAlertIcon />,
    title: message,
  };
}

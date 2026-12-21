import { useState } from "react";

import { cn } from "~/lib/utils";

import { ProjectMonogram } from "../ProjectMonogram";

const SIMPLE_ICONS_URL = "https://cdn.simpleicons.org";
const FULL_BLEED = /^\/logos\/(catalog\/color\/|conty\.png$|doop\.png$)/;
const MONOCHROME_BRANDS = new Set([
  "cursor",
  "github",
  "mapbox",
  "miro",
  "ngrok",
  "notion",
  "ollama",
  "planetscale",
  "posthog",
  "prisma",
  "render",
  "replicate",
  "resend",
  "sanity",
  "sentry",
  "tailscale",
  "temporal",
  "typeform",
  "v0",
  "vercel",
  "x",
]);

export function ConnectorIcon({
  name,
  icon,
  iconData,
}: {
  readonly name: string;
  readonly icon: string | undefined;
  readonly iconData: string | undefined;
}) {
  const [failed, setFailed] = useState(false);
  const hosted = icon?.startsWith("/") === true;
  if (icon === undefined || failed || (hosted && iconData === undefined)) {
    return <ProjectMonogram text={name.slice(0, 2)} color="gray" className="size-9 text-sm" />;
  }
  const fullBleed = FULL_BLEED.test(icon);
  return (
    <span
      aria-hidden
      className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-tile bg-foreground/8"
    >
      <img
        src={hosted ? iconData : `${SIMPLE_ICONS_URL}/${icon}`}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className={cn(
          fullBleed ? "size-full object-cover" : "size-5 object-contain",
          !fullBleed && (hosted || MONOCHROME_BRANDS.has(icon)) && "brightness-0 dark:invert",
        )}
      />
    </span>
  );
}

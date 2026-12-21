import type { ComponentType } from "react";

import { cn } from "~/lib/utils";

const TILE_TINTS = {
  blue: "from-[#2f8dfb] to-[#0a6ff0]",
  graphite: "from-[#8a8c93] to-[#6a6c73]",
  slate: "from-[#4a4d57] to-[#33363d]",
  red: "from-[#fb6262] to-[#ee3a3a]",
  orange: "from-[#fd9d4a] to-[#f27a14]",
  purple: "from-[#a874f2] to-[#8c4fe6]",
  green: "from-[#48cc76] to-[#28b058]",
  teal: "from-[#35bfd3] to-[#1299b3]",
  indigo: "from-[#7476f5] to-[#5254e6]",
  amber: "from-[#f8ba3f] to-[#e89a0e]",
  pink: "from-[#f36a9c] to-[#e43d7c]",
} as const;

export type SettingsTileTint = keyof typeof TILE_TINTS;

export function SettingsTile({
  icon: Icon,
  tint,
  className,
}: {
  readonly icon: ComponentType<{ className?: string }>;
  readonly tint: SettingsTileTint;
  readonly className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      data-slot="settings-tile"
      className={cn(
        "flex size-5 shrink-0 items-center justify-center rounded-tile bg-linear-to-b text-white shadow-xs",
        TILE_TINTS[tint],
        className,
      )}
    >
      <Icon className="size-3 text-white [stroke-width:2.4]" />
    </span>
  );
}

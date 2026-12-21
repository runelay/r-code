import { useId } from "react";

import { cn } from "~/lib/utils";

const HALVES = ["M492 285A256 256 0 0 0 492 797Z", "M532 226A256 256 0 0 1 532 738Z"] as const;

export function RunelayGlyph({ className }: { readonly className?: string }) {
  return (
    <svg viewBox="212 211 600 600" fill="currentColor" aria-hidden className={className}>
      {HALVES.map((half) => (
        <path key={half} d={half} />
      ))}
    </svg>
  );
}

export function RunelayLogo({ className }: { readonly className?: string }) {
  const gradientId = useId();
  return (
    <svg viewBox="0 0 1024 1024" aria-hidden className={cn("shrink-0", className)}>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--color-white)" />
          <stop offset="1" stopColor="var(--runelay-silver)" />
        </linearGradient>
      </defs>
      <rect width="1024" height="1024" rx="230" fill="var(--runelay-ink)" />
      {HALVES.map((half) => (
        <path key={half} d={half} fill={`url(#${gradientId})`} />
      ))}
    </svg>
  );
}

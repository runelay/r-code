import { useGT } from "gt-react";
import { memo } from "react";

import { BookmarkIcon, ChevronDownIcon } from "~/components/appIcons";

import { cn } from "~/lib/utils";

/** Opens the stash on the composer's activity pill, showing how many are kept. */
export const ComposerStashButton = memo(function ComposerStashButton(props: {
  count: number;
  menuOpen: boolean;
  /** Bumped per stash; each new key replays the pulse. 0 means never pulsed. */
  pulseKey: number;
  onToggleMenu: () => void;
}) {
  const gt = useGT();
  const pulsed = props.pulseKey > 0;
  return (
    <button
      type="button"
      data-prompt-stash-badge="true"
      data-activity="stash"
      aria-label={
        props.menuOpen
          ? gt`Close stash`
          : gt`Stashed prompts: ${{ count: props.count }}. Open stash.`
      }
      aria-expanded={props.menuOpen}
      className={cn(
        // The button keeps its identity (focus, hover) across stashes. Swapping between two
        // identical keyframes restarts its animation instead.
        pulsed &&
          (props.pulseKey % 2 === 0 ? "animate-stash-pulse-row-alt" : "animate-stash-pulse-row"),
      )}
      onPointerDown={(event) => event.preventDefault()}
      onClick={props.onToggleMenu}
    >
      <BookmarkIcon aria-hidden />
      {props.menuOpen && (
        <span data-stash-label="">{gt({
          context: "noun, saved prompts set aside for later",
        })`Stash`}</span>
      )}
      <span
        // Remounting the count per stash restarts its CSS pulse; no timer has to end it.
        key={props.pulseKey}
        className={cn(
          pulsed &&
            "animate-stash-pulse-count transition-[opacity,translate] duration-180 ease-out starting:translate-y-0.5 starting:opacity-0 motion-reduce:transition-none",
        )}
      >
        {props.count}
      </span>
      {props.menuOpen && <ChevronDownIcon aria-hidden />}
    </button>
  );
});

import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";

/**
 * A step change fades the new step in with an 8px shift while an inert DOM copy of the old step
 * fades out above it. The copy is plain DOM, so nothing in it (a prompt editor) mounts twice.
 * Under reduced motion the steps swap at once.
 */

const SCROLLERS = "[data-settings-list-scroll], [data-settings-page-scroll]";
// Past the longest step animation, in case animationend never arrives (a hidden tab).
const STEP_FALLBACK_MS = 400;

interface LeavingStep {
  readonly stepKey: string;
  /** Null under reduced motion, when the old step is not shown. */
  readonly node: HTMLElement | null;
  readonly scrollTops: readonly number[];
  readonly depth: number;
}

interface StepMemory {
  leaving: LeavingStep | null;
  /** The list's scroll offset when it was left, restored when it comes back. */
  listScrollTop: number;
  /** The row that opened the page, focused again when the list comes back. */
  returnKey: string | null;
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function SettingsStepFrame({
  stepKey,
  depth,
  children,
}: {
  /** Changes when the step changes; the content remounts under a new key. */
  stepKey: string;
  /** 0 for the list, 1 for a page, 2 for a step inside a page. Sets the direction. */
  depth: number;
  children: ReactNode;
}) {
  const ghostRef = useRef<HTMLDivElement>(null);
  const memoryRef = useRef<StepMemory>({
    leaving: null,
    listScrollTop: 0,
    returnKey: null,
  });

  return (
    <div data-settings-steps="" className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <SettingsStepLayer
        key={stepKey}
        stepKey={stepKey}
        depth={depth}
        ghostRef={ghostRef}
        memoryRef={memoryRef}
      >
        {children}
      </SettingsStepLayer>
      <div
        ref={ghostRef}
        data-settings-step-ghost=""
        aria-hidden
        inert
        className="pointer-events-none absolute inset-0 flex flex-col"
      />
    </div>
  );
}

function SettingsStepLayer({
  stepKey,
  depth,
  ghostRef,
  memoryRef,
  children,
}: {
  stepKey: string;
  depth: number;
  ghostRef: RefObject<HTMLDivElement | null>;
  memoryRef: RefObject<StepMemory>;
  children: ReactNode;
}) {
  const layerRef = useRef<HTMLDivElement>(null);
  // Read once: the layer is keyed by its step, so a new depth is a new layer.
  const [step] = useState({ key: stepKey, depth });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- plays the step change before paint and snapshots this step as it unmounts
  useLayoutEffect(() => {
    const layer = layerRef.current;
    // Null on the first step: the ghost after this layer gets its ref after this effect runs.
    const ghost = ghostRef.current;
    const memory = memoryRef.current;
    if (!layer) return;
    // A suspended navigation hides the old step and runs this cleanup before the new step
    // commits; the same step shown again after a suspension is no step change.
    const leaving = memory.leaving?.stepKey === step.key ? null : memory.leaving;
    memory.leaving = null;

    if (step.depth === 0) {
      const list = layer.querySelector<HTMLElement>("[data-settings-list-scroll]");
      if (list && memory.listScrollTop > 0) list.scrollTop = memory.listScrollTop;
      const key = memory.returnKey;
      memory.returnKey = null;
      if (key !== null && leaving !== null) {
        layer
          .querySelector<HTMLElement>(`[data-settings-return-key="${CSS.escape(key)}"]`)
          ?.focus({ preventScroll: true });
      }
    }

    const node = leaving?.node ?? null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      clearTimeout(timer);
      layer.removeEventListener("animationend", onAnimationEnd);
      delete layer.dataset.settingsStepEnter;
      if (node !== null && ghost?.firstChild === node) ghost.replaceChildren();
    };
    const onAnimationEnd = (event: AnimationEvent) => {
      if (event.target === layer) finish();
    };
    if (ghost !== null && leaving !== null && node !== null && !prefersReducedMotion()) {
      const direction = step.depth < leaving.depth ? "back" : "forward";
      node.setAttribute("data-settings-step-leave", direction);
      ghost.replaceChildren(node);
      node.querySelectorAll<HTMLElement>(SCROLLERS).forEach((scroller, index) => {
        scroller.scrollTo({ top: leaving.scrollTops[index] ?? 0 });
      });
      layer.dataset.settingsStepEnter = direction;
      layer.addEventListener("animationend", onAnimationEnd);
      timer = setTimeout(finish, STEP_FALLBACK_MS);
    } else {
      ghost?.replaceChildren();
    }

    return () => {
      finish();
      if (step.depth === 0) {
        const list = layer.querySelector<HTMLElement>("[data-settings-list-scroll]");
        memory.listScrollTop = list?.scrollTop ?? 0;
        const active = document.activeElement;
        memory.returnKey =
          active instanceof HTMLElement && layer.contains(active)
            ? (active.closest<HTMLElement>("[data-settings-return-key]")?.dataset
                .settingsReturnKey ?? null)
            : null;
      }
      memory.leaving = prefersReducedMotion()
        ? { stepKey: step.key, node: null, scrollTops: [], depth: step.depth }
        : snapshotStep(layer, step.key, step.depth);
    };
  }, [ghostRef, memoryRef, step]);

  return (
    <div ref={layerRef} data-settings-step-layer="" className="flex min-h-0 flex-1 flex-col">
      {children}
    </div>
  );
}

/** A static copy of the step on screen, safe to show beside the live one for a moment. */
function snapshotStep(layer: HTMLElement, stepKey: string, depth: number): LeavingStep {
  const scrollTops = [...layer.querySelectorAll<HTMLElement>(SCROLLERS)].map(
    (scroller) => scroller.scrollTop,
  );
  const node = layer.cloneNode(true) as HTMLElement;
  delete node.dataset.settingsStepEnter;
  node.removeAttribute("data-settings-step-layer");
  // A copied radio would take the checked state from its live twin; frames would load again.
  for (const element of node.querySelectorAll("[name]")) element.removeAttribute("name");
  for (const element of node.querySelectorAll("[contenteditable]")) {
    element.removeAttribute("contenteditable");
  }
  for (const element of node.querySelectorAll("[autofocus]")) element.removeAttribute("autofocus");
  for (const element of node.querySelectorAll("iframe, video, audio, object, embed")) {
    element.remove();
  }
  return { stepKey, node, scrollTops, depth };
}

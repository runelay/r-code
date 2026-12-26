import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useRef, useState, type RefObject } from "react";
import type { DraftId } from "../../composerDraftStore";
import type { PendingUserInput } from "../../session-logic";
import {
  useChildThreadInputs,
  useThreadOutline,
  useThreadStructureValue,
} from "../../state/entities";
import type { ChatComposerHandle } from "./ChatComposer";
import { selectPendingRequests } from "./threadSelections";
import { usePendingThreadRequests } from "./usePendingThreadRequests";

/** A delegated child's question, answered from its parent's composer pill. */
export interface ChildThreadQuestion {
  readonly child: Pick<EnvironmentThreadShell, "environmentId" | "id" | "title" | "projectId">;
  /** Position among the children waiting on a question, and how many there are. */
  readonly index: number;
  readonly count: number;
  readonly onStep: (delta: 1 | -1) => void;
  readonly pendingUserInputs: PendingUserInput[];
  readonly isResponding: boolean;
  readonly respondingRequestIds: RuntimeRequestId[];
  readonly onSelectOption: (questionId: string, optionValue: string) => boolean;
  readonly onChangeCustomAnswer: (questionId: string, value: string) => void;
  readonly onAdvance: () => void;
  readonly onPrevious: () => void;
  readonly onDismiss: (requestId: RuntimeRequestId) => void;
}

/**
 * The first child of `parentRef` waiting on a question, read from the child's own thread and
 * answered there, exactly as answering inside the child would. Null while none is waiting or
 * the child's thread has not loaded its request yet.
 */
export function useChildThreadQuestion(input: {
  readonly environmentId: EnvironmentId;
  readonly parentRef: ScopedThreadRef | null;
  /** The parent's draft; only read when no child is waiting, so no draft is ever touched. */
  readonly fallbackDraftTarget: ScopedThreadRef | DraftId;
  readonly setComposerDraftPrompt: (target: ScopedThreadRef | DraftId, prompt: string) => void;
  readonly composerRef: RefObject<ChatComposerHandle | null>;
  readonly setThreadError: (threadId: ThreadId, error: string | null) => void;
}): ChildThreadQuestion | null {
  const { parentRef } = input;
  // Approvals and secrets stay one click away in the child.
  const waiting = useChildThreadInputs(parentRef).filter(
    (child) => child.hasPendingUserInput && !child.hasPendingApprovals,
  );
  const [picked, setPicked] = useState<string | null>(null);
  const pickedIndex = waiting.findIndex(
    (child) => scopedThreadKey(scopeThreadRef(child.environmentId, child.id)) === picked,
  );
  // An answered child leaves the list; the first one still waiting takes its place.
  const index = Math.max(0, pickedIndex);
  const child = waiting[index] ?? null;
  const childRef = child ? scopeThreadRef(child.environmentId, child.id) : null;
  const projection = useThreadOutline(childRef)?.projection ?? null;
  const pendingRequests = useThreadStructureValue(childRef, selectPendingRequests);
  const promptRef = useRef("");
  const parentThreadId = parentRef?.threadId ?? null;
  const requests = usePendingThreadRequests({
    environmentId: child?.environmentId ?? input.environmentId,
    activeThreadId: child?.id ?? null,
    serverProjection: projection,
    pendingRequests,
    // Its answer field takes text here; files are attached in the child.
    supportsQuestionAttachments: false,
    composerDraftTarget: childRef ?? input.fallbackDraftTarget,
    setComposerDraftPrompt: input.setComposerDraftPrompt,
    promptRef,
    composerRef: input.composerRef,
    // A failed answer is reported where it was given.
    setThreadError: (_threadId, error) => {
      if (parentThreadId) input.setThreadError(parentThreadId, error);
    },
  });
  const request = requests.activePendingUserInput;
  if (!child || !request) return null;
  return {
    child,
    index,
    count: waiting.length,
    onStep: (delta) => {
      const next = waiting[(index + delta + waiting.length) % waiting.length];
      if (next) setPicked(scopedThreadKey(scopeThreadRef(next.environmentId, next.id)));
    },
    pendingUserInputs: requests.pendingUserInputs,
    isResponding: requests.activePendingIsResponding,
    respondingRequestIds: requests.respondingRequestIds,
    onSelectOption: requests.onSelectActivePendingUserInputOption,
    onChangeCustomAnswer: requests.onChangeActivePendingUserInputCustomAnswer,
    onAdvance: requests.onAdvanceActivePendingUserInputStable,
    onPrevious: requests.onPreviousActivePendingUserInputQuestion,
    onDismiss: (requestId) => void requests.onDismissUserInput(requestId),
  };
}

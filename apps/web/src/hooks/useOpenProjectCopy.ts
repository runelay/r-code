import { pastedSecretReferenceFiles } from "@t3tools/client-runtime/secret-request";
import type { ScopedProjectRef } from "@t3tools/contracts";
import { useParams } from "@tanstack/react-router";

import { type DraftId, useComposerDraftStore } from "../composerDraftStore";
import { seedDraftModelSelection } from "../lib/seedDraftModelSelection";
import { useNewThreadHandler } from "./useHandleNewThread";

/**
 * Lands the user on another machine's copy of a project. A draft open on the source project moves
 * over with whatever was typed in it.
 */
export function useOpenProjectCopy() {
  const handleNewThread = useNewThreadHandler();
  const { draftId: routeDraftId } = useParams({ strict: false });
  return (source: ScopedProjectRef, target: ScopedProjectRef) => {
    const drafts = useComposerDraftStore.getState();
    const draftId = routeDraftId as DraftId | undefined;
    const draft = draftId ? drafts.getDraftSession(draftId) : null;
    if (
      draftId &&
      draft &&
      !draft.promotedTo &&
      draft.environmentId === source.environmentId &&
      draft.projectId === source.projectId &&
      pastedSecretReferenceFiles(drafts.getComposerDraft(draftId)?.prompt ?? "").length === 0
    ) {
      drafts.setDraftThreadContext(draftId, {
        projectRef: target,
        environmentSelection: "manual",
        loadBalancedEnvironmentId: null,
      });
      seedDraftModelSelection(draftId, target);
      return;
    }
    void handleNewThread(target);
  };
}

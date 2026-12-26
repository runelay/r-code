import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PullRequestDetailView, PullRequestRef } from "@t3tools/contracts/pullRequest";
import { useGT } from "gt-react";
import { useRef, type ComponentProps, type RefObject } from "react";

import { ComposerSurface } from "../chat/ComposerSurface";
import { Button } from "../ui/button";
import { PullRequestCommentForm } from "./PullRequestCommentForm";
import { usePendingReviewComments } from "./pullRequestReviewStore";

/** The comment box that stays under the Summary's conversation. */
export function PullRequestCommentBar({
  environmentId,
  reference,
  detail,
  actionPending,
  onCommentAction,
  onCommented,
  onReview,
  reviewButtonRef,
}: {
  environmentId: EnvironmentId;
  reference: PullRequestRef;
  detail: PullRequestDetailView;
  actionPending: boolean;
  onCommentAction: ComponentProps<typeof PullRequestCommentForm>["onCommentAction"];
  onCommented: () => void;
  onReview?: (() => void) | undefined;
  reviewButtonRef?: RefObject<HTMLButtonElement | null> | undefined;
}) {
  const gt = useGT();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingComments = usePendingReviewComments(reference);
  const canReview = detail.capabilities.review.verdicts.some((verdict) =>
    detail.viewerPermissions.verdicts.includes(verdict),
  );
  return (
    <div className="px-4 pt-1 pb-4">
      <ComposerSurface.Shell className="max-w-none">
        <ComposerSurface.Host>
          <PullRequestCommentForm
            layout="bar"
            environmentId={environmentId}
            reference={reference}
            detail={detail}
            actionPending={actionPending}
            textareaRef={textareaRef}
            onCommentAction={onCommentAction}
            onCommented={onCommented}
            barActions={
              canReview && onReview ? (
                <Button ref={reviewButtonRef} size="xs" variant="ghost-muted" onClick={onReview}>
                  {pendingComments.length > 0
                    ? gt`Review (${{ count: pendingComments.length }})`
                    : gt({ context: "noun, composer mode" })`Review`}
                </Button>
              ) : null
            }
          />
        </ComposerSurface.Host>
      </ComposerSurface.Shell>
    </div>
  );
}

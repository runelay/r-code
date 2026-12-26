import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { canPerformPullRequestAction } from "@t3tools/client-runtime/pull-request-actions";
import { useAtomCommand } from "~/state/use-atom-command";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PullRequestDetailView, PullRequestRef } from "@t3tools/contracts/pullRequest";
import { SendIcon } from "~/components/appIcons";
import { getMessages, msg, T, useGT, select } from "gt-react";
import { useState, type ReactNode, type RefObject } from "react";

import { pullRequestEnvironment } from "~/state/pullRequests";

import { ComposerSendButton } from "../chat/ComposerSendButton";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { PullRequestGlyph } from "./pullRequestIcons";
import { trimCommentBody } from "./pullRequestDetail.logic";
import {
  PullRequestMarkdownTextarea,
  pullRequestCompletionScope,
} from "./PullRequestMarkdownTextarea";
import { pullRequestReviewKey, usePullRequestReviewStore } from "./pullRequestReviewStore";
import { useInlineActionConfirm } from "./useInlineActionConfirm";

import { changeRequestTermKind } from "./changeRequestTerm";

const BAR_TEXTAREA =
  "flex w-full text-sm text-foreground has-disabled:opacity-64 [&>textarea]:resize-none [&>textarea]:px-0 [&>textarea]:placeholder:text-muted-foreground/70";

export function PullRequestCommentForm({
  environmentId,
  reference,
  detail,
  actionPending,
  textareaRef,
  onCommentAction,
  onCommented,
  onClose,
  layout = "form",
  barActions,
}: {
  environmentId: EnvironmentId;
  reference: PullRequestRef;
  detail: PullRequestDetailView;
  actionPending: boolean;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  onCommentAction: (
    body: string,
    action: "close" | "reopen",
  ) => Promise<{ readonly commentPosted: boolean }>;
  onCommented: () => void;
  onClose?: () => void;
  /** `bar` is one quiet line until it is used, for a composer that is always on screen. */
  layout?: "form" | "bar";
  barActions?: ReactNode;
}) {
  const gt = useGT();
  const reviewKey = pullRequestReviewKey(reference);
  // Kept outside the form, which unmounts when the user leaves the pull request.
  const body = usePullRequestReviewStore((store) => store.commentBodies[reviewKey] ?? "");
  const setCommentBody = usePullRequestReviewStore((store) => store.setCommentBody);
  const clearCommentBody = usePullRequestReviewStore((store) => store.clearCommentBody);
  const setBody = (next: string) => setCommentBody(reviewKey, next);
  const [submitting, setSubmitting] = useState<"comment" | "close" | "reopen" | null>(null);
  const locked = submitting !== null || actionPending;
  const postComment = useAtomCommand(pullRequestEnvironment.comment, {
    reportFailure: false,
  });
  const inlineConfirm = useInlineActionConfirm(reviewKey);
  const followUpAction = canPerformPullRequestAction(detail, "close")
    ? ("close" as const)
    : canPerformPullRequestAction(detail, "reopen")
      ? ("reopen" as const)
      : null;

  const submit = async (action: "comment" | "close" | "reopen") => {
    const trimmed = trimCommentBody(body);
    if (trimmed.length === 0 || submitting !== null || actionPending) return;
    setSubmitting(action);
    if (action !== "comment") {
      const result = await onCommentAction(trimmed, action);
      if (result.commentPosted) {
        clearCommentBody(reviewKey, body);
        onClose?.();
      }
      setSubmitting(null);
      return;
    }
    const result = await postComment({
      environmentId,
      input: {
        ...reference,
        body: trimmed,
      },
    });
    if (result._tag === "Failure") {
      setSubmitting(null);
      toastManager.add({
        type: "error",
        title: (await getMessages())(msg("Could not post the comment")),
      });
      return;
    }
    clearCommentBody(reviewKey, body);
    setSubmitting(null);
    onClose?.();
    onCommented();
  };
  const submitDisabled = body.trim().length === 0 || locked;

  const bar = layout === "bar";
  const editor = (
    <PullRequestMarkdownTextarea
      ref={textareaRef}
      completionScope={pullRequestCompletionScope(detail, environmentId, reference)}
      // Lock while posting because success clears the draft.
      disabled={locked}
      value={body}
      {...(bar ? { rows: 1, unstyled: true, className: BAR_TEXTAREA } : { rows: 3 })}
      placeholder={gt`Leave a comment`}
      aria-label={gt`Comment on this ${select(
        {
          term: changeRequestTermKind(sourceControlClients.get(detail.provider).changeRequest),
        },
        {
          mr: "merge request",
          cr: "change request",
          other: "pull request",
        },
      )}`}
      onValueChange={setBody}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (
          event.key === "Enter" &&
          (event.metaKey || event.ctrlKey) &&
          !event.shiftKey &&
          !event.altKey
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) void submit("comment");
        }
      }}
    />
  );
  const followUp =
    followUpAction === null ? null : (
      <Button
        size="xs"
        variant={
          bar ? "ghost-muted" : followUpAction === "close" ? "destructive-outline" : "outline"
        }
        disabled={submitDisabled}
        {...(followUpAction === "close"
          ? inlineConfirm.props("close", () => void submit("close"))
          : { onClick: () => void submit("reopen") })}
      >
        {followUpAction === "close" ? (
          <PullRequestGlyph.closed className="size-3.5" />
        ) : (
          <PullRequestGlyph.reopen className="size-3.5" />
        )}
        {followUpAction === "close" ? (
          // The longest label holds the width, so the confirming click lands on the button.
          <span className="inline-grid">
            <span aria-hidden className="invisible col-start-1 row-start-1">
              <T>Close with comment</T>
            </span>
            <span className="col-start-1 row-start-1">
              {submitting === "close"
                ? gt`Closing...`
                : inlineConfirm.isArmed("close")
                  ? gt`Confirm close?`
                  : gt`Close with comment`}
            </span>
          </span>
        ) : submitting === "reopen" ? (
          gt`Reopening...`
        ) : (
          gt`Reopen with comment`
        )}
      </Button>
    );

  if (bar) {
    return (
      <div
        data-started={body.length > 0 || undefined}
        className="flex items-center gap-2 py-2 pr-2 pl-3.5 has-[textarea:focus]:flex-col has-[textarea:focus]:items-stretch data-started:flex-col data-started:items-stretch"
      >
        <div className="min-w-0 flex-1">{editor}</div>
        <div
          className="flex shrink-0 flex-wrap items-center justify-end gap-1.5"
          // Keeps focus in the text: losing it folds the bar, and the button moves from under the press.
          onMouseDown={(event) => event.preventDefault()}
        >
          {body.trim().length > 0 ? followUp : null}
          {barActions}
          <ComposerSendButton
            size="sm"
            pending={submitting === "comment"}
            disabled={submitDisabled}
            aria-label={
              submitting === "comment"
                ? gt`Posting...`
                : gt({ context: "verb, submit button" })`Comment`
            }
            onClick={() => void submit("comment")}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {editor}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {followUp}
        <Button
          size="xs"
          variant="outline"
          disabled={submitDisabled}
          onClick={() => void submit("comment")}
        >
          <SendIcon className="size-3.5" />
          {submitting === "comment"
            ? gt`Posting...`
            : gt({ context: "verb, submit button" })`Comment`}
        </Button>
      </div>
    </div>
  );
}

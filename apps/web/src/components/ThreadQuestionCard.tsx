import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  buildPendingUserInputAnswers,
  isPendingUserInputOptionSelected,
  resolvePendingUserInputAnswer,
  togglePendingUserInputOptionSelection,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  userInputDraftKey,
  type ThreadPendingUserInput,
  type ThreadUserInputQuestion,
} from "@t3tools/client-runtime/state/thread-requests";
import {
  waitsOnlyOnUserAction,
  type ThreadListStatusInput,
} from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useRouter } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { ArrowUpRightIcon, CheckIcon } from "~/components/appIcons";
import { useState, type ReactNode } from "react";

import { useComposerDraftStore } from "../composerDraftStore";
import { observeResize } from "../lib/observeResize";
import { cn } from "../lib/utils";
import {
  questionAttachmentDraftId,
  usePendingUserInputAnswers,
  usePendingUserInputQuestionIndex,
} from "../questionAttachments";
import { derivePendingUserInputs } from "../session-logic";
import { useChildThreadInputs } from "../state/entities";
import { environmentThreadDetails, threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { textDirection } from "../textDirection";
import { buildThreadRouteParams } from "../threadRoutes";
import { toastManager } from "./ui/toast";

const NO_ANSWERS: Record<string, PendingUserInputDraftAnswer> = {};
const SELECTION_BEAT_MS = 220;
const STAGGER_MS = 35;
const ENTER_CLASS =
  "transition-[opacity,translate,filter] duration-300 ease-drawer starting:translate-y-1.5 starting:opacity-0 starting:blur-xs motion-reduce:transition-none";

export function threadAsksQuestion(
  thread: Pick<
    ThreadListStatusInput,
    "hasPendingUserInput" | "pendingSubagentRequest" | "source" | "pendingBackgroundTasks"
  >,
): boolean {
  return (
    (thread.hasPendingUserInput || thread.pendingSubagentRequest === "user_input") &&
    !waitsOnlyOnUserAction(thread)
  );
}

export function ThreadQuestionDot({ className }: { readonly className?: string }) {
  return (
    <span aria-hidden className={cn("relative flex size-2 shrink-0", className)}>
      <span className="absolute inset-0 animate-ping rounded-full bg-question/60 motion-reduce:hidden" />
      <span className="relative size-2 rounded-full bg-question" />
    </span>
  );
}

function followContentHeight(content: HTMLDivElement | null) {
  const frame = content?.parentElement;
  if (!content || !frame) return;
  return observeResize(content, () => {
    frame.style.height = `${content.offsetHeight}px`;
  });
}

export function ThreadQuestionCard({
  threadRef,
  title,
  asksItself,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly title: string;
  readonly asksItself: boolean;
}) {
  const children = useChildThreadInputs(asksItself ? null : threadRef);
  const child = children.find((entry) => entry.hasPendingUserInput);
  const target = child ? scopeThreadRef(child.environmentId, child.id) : threadRef;
  return (
    <div className="w-72 overflow-hidden transition-[height] duration-300 ease-drawer motion-reduce:transition-none">
      <div ref={followContentHeight} className="flex flex-col gap-2.5 px-1 py-2">
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <ThreadQuestionDot />
          <span className="min-w-0 truncate" dir={textDirection(title)}>
            {child?.title ?? title}
          </span>
        </div>
        <PendingQuestion key={`${target.environmentId}:${target.threadId}`} threadRef={target} />
      </div>
    </div>
  );
}

function PendingQuestion({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const requests = useAtomValue(environmentThreadDetails.pendingRequestsAtom(threadRef));
  const request = requests ? derivePendingUserInputs(requests.userInputs)[0] : undefined;
  if (!request) {
    return (
      <div aria-hidden className="flex flex-col gap-2">
        <div className="h-3.5 w-4/5 animate-pulse rounded bg-foreground/8" />
        <div className="h-9 animate-pulse rounded-lg bg-foreground/5" />
        <div className="h-9 animate-pulse rounded-lg bg-foreground/5" />
      </div>
    );
  }
  return <QuestionSteps key={request.requestId} threadRef={threadRef} request={request} />;
}

function QuestionSteps({
  threadRef,
  request,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly request: ThreadPendingUserInput;
}) {
  const gt = useGT();
  const m = useMessages();
  const router = useRouter();
  const { environmentId, threadId } = threadRef;
  const requestKey = userInputDraftKey(environmentId, threadId, request.requestId);
  const answers = usePendingUserInputAnswers((state) => state[requestKey] ?? NO_ANSWERS);
  const storedIndex = usePendingUserInputQuestionIndex((state) => state[requestKey] ?? 0);
  const [phase, setPhase] = useState<"open" | "moving" | "sent">("open");
  const respond = useOrchestrationCommand(threadEnvironment.respondToUserInput, {
    reportFailure: false,
  });
  const hasWrittenAnswer = useComposerDraftStore((state) =>
    request.questions.some((question) => {
      const draft =
        state.draftsByThreadKey[
          questionAttachmentDraftId(environmentId, threadId, request.requestId, question.id)
        ];
      return (
        (draft !== undefined && draft.images.length + draft.files.length > 0) ||
        (answers[question.id]?.customAnswer?.trim() ?? "") !== ""
      );
    }),
  );

  const index = Math.min(storedIndex, request.questions.length - 1);
  const question = request.questions[index];
  const openThread = () =>
    void router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(threadRef),
    });

  if (!question) return null;
  if (phase === "sent") {
    return (
      <div
        role="status"
        className={cn("flex items-center gap-2 text-sm text-foreground", ENTER_CLASS)}
      >
        <SelectedMark selected />
        {gt`Answer sent`}
      </div>
    );
  }

  const send = async (draft: Record<string, PendingUserInputDraftAnswer>) => {
    const resolved = buildPendingUserInputAnswers(request.questions, draft);
    if (resolved === null) {
      const missing = request.questions.findIndex(
        (entry) =>
          entry.required !== false &&
          resolvePendingUserInputAnswer(entry, draft[entry.id]) === null,
      );
      if (missing >= 0) usePendingUserInputQuestionIndex.setState({ [requestKey]: missing });
      setPhase("open");
      return;
    }
    setPhase("sent");
    const result = await respond({
      environmentId,
      input: { threadId, requestId: request.requestId, answers: resolved },
    });
    if (result._tag !== "Failure") return;
    setPhase("open");
    if (isAtomCommandInterrupted(result)) return;
    toastManager.add({
      type: "error",
      title: gt`Couldn't send the answer`,
      description: thrownErrorMessage(squashAtomCommandFailure(result), m) ?? undefined,
    });
  };
  const advance = (draft: Record<string, PendingUserInputDraftAnswer>) => {
    if (index < request.questions.length - 1) {
      usePendingUserInputQuestionIndex.setState({ [requestKey]: index + 1 });
      setPhase("open");
      return;
    }
    void send(draft);
  };
  const choose = (value: string) => {
    if (phase !== "open") return;
    const next = {
      ...answers,
      [question.id]: togglePendingUserInputOptionSelection(question, answers[question.id], value),
    };
    usePendingUserInputAnswers.setState({ [requestKey]: next });
    if (question.multiSelect) return;
    setPhase("moving");
    setTimeout(() => advance(next), SELECTION_BEAT_MS);
  };

  const answerable =
    request.responseCapability !== "not_resumable" &&
    !hasWrittenAnswer &&
    question.options.length > 0;
  const last = index === request.questions.length - 1;

  return (
    <div key={question.id} className="flex flex-col gap-2.5">
      <div className={cn("flex items-start gap-3", ENTER_CLASS)}>
        <p
          className="line-clamp-6 min-w-0 flex-1 text-sm leading-snug font-medium text-pretty text-foreground"
          dir={textDirection(question.question)}
        >
          {question.question}
        </p>
        {request.questions.length > 1 ? (
          <span className="pt-0.5 text-xs text-muted-foreground tabular-nums">
            {index + 1}/{request.questions.length}
          </span>
        ) : null}
      </div>
      {answerable ? (
        <div className="-mx-1 flex max-h-72 flex-col gap-0.5 overflow-y-auto">
          {question.options.map((option, position) => (
            <Entering key={option.value ?? option.label} position={position + 1}>
              <QuestionOption
                option={option}
                multiSelect={question.multiSelect}
                selected={isPendingUserInputOptionSelected(
                  question,
                  answers[question.id],
                  option.value ?? option.label,
                )}
                settling={phase === "moving"}
                onChoose={() => choose(option.value ?? option.label)}
              />
            </Entering>
          ))}
        </div>
      ) : null}
      <Entering position={answerable ? question.options.length + 1 : 1}>
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={openThread}
            className="-ms-1.5 flex h-7 cursor-pointer items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground outline-hidden transition-[color,scale] duration-150 hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-foreground/25 active:scale-[0.97]"
          >
            {hasWrittenAnswer ? gt`Finish your answer in the thread` : gt`Answer in the thread`}
            <ArrowUpRightIcon className="size-3.5" />
          </button>
          {answerable && question.multiSelect ? (
            <button
              type="button"
              disabled={
                phase !== "open" ||
                (question.required !== false &&
                  resolvePendingUserInputAnswer(question, answers[question.id]) === null)
              }
              onClick={() => advance(answers)}
              className="h-7 cursor-pointer rounded-md bg-foreground px-2.5 text-xs font-medium text-background outline-hidden transition-[opacity,scale] duration-150 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-foreground/25 active:scale-[0.97] disabled:cursor-default disabled:opacity-40"
            >
              {last ? gt`Send` : gt`Next`}
            </button>
          ) : null}
        </div>
      </Entering>
    </div>
  );
}

function Entering({
  position,
  children,
}: {
  readonly position: number;
  readonly children: ReactNode;
}) {
  return (
    <div
      className={ENTER_CLASS}
      style={{ transitionDelay: `${Math.min(position, 8) * STAGGER_MS}ms` }}
    >
      {children}
    </div>
  );
}

function QuestionOption({
  option,
  multiSelect,
  selected,
  settling,
  onChoose,
}: {
  readonly option: ThreadUserInputQuestion["options"][number];
  readonly multiSelect: boolean;
  readonly selected: boolean;
  readonly settling: boolean;
  readonly onChoose: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onChoose}
      className={cn(
        "flex w-full cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 text-start outline-hidden transition-[background-color,opacity,scale] duration-200 ease-drawer hover:bg-foreground/6 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-foreground/25 active:scale-[0.98]",
        selected && "bg-foreground/8",
        settling && !selected && "opacity-35",
      )}
    >
      <SelectedMark selected={selected} square={multiSelect} className="mt-0.5" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm leading-snug text-foreground" dir={textDirection(option.label)}>
          {option.label}
        </span>
        {option.description === option.label ? null : (
          <span
            className="line-clamp-2 text-xs leading-snug text-muted-foreground"
            dir={textDirection(option.description)}
          >
            {option.description}
          </span>
        )}
      </span>
    </button>
  );
}

function SelectedMark({
  selected,
  square = false,
  className,
}: {
  readonly selected: boolean;
  readonly square?: boolean;
  readonly className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-4 shrink-0 items-center justify-center transition-[background-color,scale] duration-200 ease-drawer",
        square ? "rounded-sm" : "rounded-full",
        selected ? "bg-primary text-primary-foreground" : "bg-foreground/10 text-transparent",
        className,
      )}
    >
      <CheckIcon
        className={cn(
          "size-3 stroke-3 transition-[scale,opacity] duration-200 ease-drawer",
          selected ? "scale-100 opacity-100" : "scale-50 opacity-0",
        )}
      />
    </span>
  );
}

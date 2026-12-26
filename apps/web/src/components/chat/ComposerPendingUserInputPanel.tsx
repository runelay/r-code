import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { markdownFieldsDirection, markdownProseDirection, textDirection } from "~/textDirection";
import { useGT } from "gt-react";
import {
  type ReactNode,
  memo,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { BackgroundThreadContext } from "./backgroundThread";
import { useStableCallback } from "~/hooks/useStableCallback";
import { type PendingUserInput } from "../../session-logic";
import type { PendingUserInputDraftAnswer } from "@t3tools/client-runtime/state/pending-user-input";
import { derivePendingUserInputProgress } from "../../pendingUserInput";
import { CheckboxMark } from "../ui/checkbox";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { ArrowUpIcon, PaperclipIcon, ChevronLeftIcon } from "~/components/appIcons";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Kbd } from "../ui/kbd";
import { cn, isMacPlatform } from "~/lib/utils";
import { isEditableFocused } from "~/lib/editableFocus";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { isInSideChatPane } from "~/lib/sideChatPane";
import { ComposerBanner } from "./ComposerBanner";
import ChatMarkdown from "../ChatMarkdown";
import { ComposerAttachInput } from "./ComposerAttachmentStrip";

interface PendingUserInputPanelProps {
  answerField?:
    | {
        onChange: (questionId: string, value: string) => void;
        onPrevious: () => void;
        /** The question's own files: picked into its draft, previewed here, sent with the answer. */
        files?: { preview: ReactNode; onPick: (files: File[]) => void } | undefined;
      }
    | undefined;
  pillCollapsed?: boolean;
  pendingUserInputs: PendingUserInput[];
  cwd: string | undefined;
  threadRef: ScopedThreadRef;
  disabled?: boolean;
  respondingRequestIds: RuntimeRequestId[];
  answers: Record<string, PendingUserInputDraftAnswer>;
  questionIndex: number;
  /** False when the option could not be taken; the panel then neither selects nor advances. */
  onToggleOption: (questionId: string, optionValue: string) => boolean;
  onAdvance: () => void;
  onDismiss: (requestId: RuntimeRequestId) => void;
}

export const ComposerPendingUserInputPanel = memo(function ComposerPendingUserInputPanel({
  pendingUserInputs,
  cwd,
  threadRef,
  disabled = false,
  respondingRequestIds,
  answers,
  questionIndex,
  onToggleOption,
  onAdvance,
  onDismiss,
  answerField,
  pillCollapsed,
}: PendingUserInputPanelProps) {
  if (pendingUserInputs.length === 0) return null;
  const activePrompt = pendingUserInputs[0];
  if (!activePrompt) return null;

  return (
    <ComposerPendingUserInputCard
      key={activePrompt.requestId}
      prompt={activePrompt}
      answerField={answerField}
      pillCollapsed={pillCollapsed}
      cwd={cwd}
      threadRef={threadRef}
      disabled={disabled}
      isResponding={respondingRequestIds.includes(activePrompt.requestId)}
      answers={answers}
      questionIndex={questionIndex}
      onToggleOption={onToggleOption}
      onAdvance={onAdvance}
      onDismiss={onDismiss}
    />
  );
});

const ComposerPendingUserInputCard = memo(function ComposerPendingUserInputCard({
  prompt,
  cwd,
  threadRef,
  disabled,
  isResponding,
  answers,
  questionIndex,
  onToggleOption,
  onAdvance,
  onDismiss,
  answerField,
  pillCollapsed,
}: {
  answerField?: PendingUserInputPanelProps["answerField"];
  prompt: PendingUserInput;
  pillCollapsed?: boolean | undefined;
  cwd: string | undefined;
  threadRef: ScopedThreadRef;
  disabled: boolean;
  isResponding: boolean;
  answers: Record<string, PendingUserInputDraftAnswer>;
  questionIndex: number;
  onToggleOption: (questionId: string, optionValue: string) => boolean;
  onAdvance: () => void;
  onDismiss: (requestId: RuntimeRequestId) => void;
}) {
  const gt = useGT();
  // Message-mode requests remain answerable after their provider turn ends.
  const canRespond = prompt.responseCapability !== "not_resumable";
  const responseDisabled = disabled || isResponding || !canRespond;
  const autoAdvanceTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  const advance = useStableCallback(onAdvance);
  const [optimisticSingleSelect, setOptimisticSingleSelect] = useState<{
    questionId: string;
    optionValue: string;
  } | null>(null);
  const [collapsedQuestionId, setCollapsedQuestionId] = useState<string | null>(null);
  // Keep question identity stable for its shortcut listener.
  const progress = derivePendingUserInputProgress(prompt.questions, answers, questionIndex);
  const activeQuestion = progress.activeQuestion;
  const customAnswerActive = progress.customAnswer.trim().length > 0;
  // Read before later hooks to preserve the question's compiler cache.
  const draftSelectedOptions = activeQuestion?.options.map(
    (option) =>
      !customAnswerActive && progress.selectedOptionValues.includes(option.value ?? option.label),
  );
  const isCollapsed =
    pillCollapsed ?? (collapsedQuestionId !== null && collapsedQuestionId === activeQuestion?.id);

  if (
    optimisticSingleSelect &&
    activeQuestion &&
    !activeQuestion.multiSelect &&
    (optimisticSingleSelect.questionId !== activeQuestion.id ||
      (!customAnswerActive &&
        progress.selectedOptionValues.includes(optimisticSingleSelect.optionValue)))
  ) {
    setOptimisticSingleSelect(null);
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the auto-advance timer when the question changes, input is disabled, or the panel unmounts
  useEffect(() => {
    const clearAutoAdvance = () => {
      if (autoAdvanceTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceTimerRef.current);
        autoAdvanceTimerRef.current = null;
      }
    };
    if (disabled || activeQuestion?.id === undefined) clearAutoAdvance();
    return clearAutoAdvance;
  }, [activeQuestion?.id, disabled]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- typing replaces the picked option, so it stops that option's auto-advance timer
  useEffect(() => {
    if (progress.customAnswer.length === 0 || autoAdvanceTimerRef.current === null) return;
    window.clearTimeout(autoAdvanceTimerRef.current);
    autoAdvanceTimerRef.current = null;
  }, [progress.customAnswer]);

  // The panel's own window: a thread pop-out has its own keys and focus.
  const ownerDocument = useOwnerWindow().document;

  const handleOptionSelection = (questionId: string, optionValue: string) => {
    if (responseDisabled) return;
    if (activeQuestion?.multiSelect) {
      onToggleOption(questionId, optionValue);
      return;
    }
    if (!onToggleOption(questionId, optionValue)) return;
    setOptimisticSingleSelect({ questionId, optionValue });
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
    }
    autoAdvanceTimerRef.current = window.setTimeout(() => {
      autoAdvanceTimerRef.current = null;
      const hadFocus = optionsRef.current?.contains(ownerDocument.activeElement) ?? false;
      flushSync(advance);
      // The next question's options replace the focused one, so focus would fall to <body>.
      const options = optionsRef.current;
      if (!hadFocus || !options || options.contains(ownerDocument.activeElement)) return;
      (
        options.querySelector<HTMLElement>('[aria-pressed="true"]') ??
        options.querySelector<HTMLElement>("button")
      )?.focus();
    }, 200);
  };

  const selectOptionFromShortcut = useEffectEvent(handleOptionSelection);
  const backgroundThread = use(BackgroundThreadContext);
  const shortcutOptionCount =
    activeQuestion && !responseDisabled && !isCollapsed && !backgroundThread
      ? Math.min(activeQuestion.options.length, 9)
      : 0;
  const answerBoxFocused = useSyncExternalStore(
    (onChange) => subscribeToDocumentFocus(ownerDocument, onChange),
    () => isComposerEditorElement(ownerDocument.activeElement),
  );
  const shortcutBadgePrefix =
    shortcutOptionCount > 0 && answerBoxFocused
      ? isMacPlatform(navigator.platform)
        ? "⌥"
        : "Alt+"
      : "";

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes a document keydown listener for digit shortcuts while a question is answerable
  useEffect(() => {
    if (!activeQuestion || shortcutOptionCount === 0) return;
    const handler = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target;
      if (isInSideChatPane(target)) return;
      // Focus starts in the answer box, where a bare digit types, so a modifier selects there.
      let digit: number;
      if (isComposerEditorElement(target)) {
        if (answerField) return;
        digit = answerBoxShortcutDigit(event);
      } else {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        if (isEditableFocused(target)) return;
        if (
          target instanceof HTMLElement &&
          target.closest(
            '[role="dialog"], [aria-modal="true"], [role="menu"], [role="combobox"], [data-slot$="popup"]',
          )
        ) {
          return;
        }
        digit = Number.parseInt(event.key, 10);
      }
      if (Number.isNaN(digit) || digit < 1 || digit > 9) return;
      const optionIndex = digit - 1;
      if (optionIndex >= activeQuestion.options.length) return;
      const option = activeQuestion.options[optionIndex];
      if (!option) return;
      event.preventDefault();
      if (event.repeat) return;
      selectOptionFromShortcut(activeQuestion.id, option.value ?? option.label);
    };
    ownerDocument.addEventListener("keydown", handler);
    return () => ownerDocument.removeEventListener("keydown", handler);
  }, [activeQuestion, shortcutOptionCount, ownerDocument, answerField]);

  if (!activeQuestion) {
    return null;
  }

  const promptDirection = markdownFieldsDirection(
    prompt.questions.flatMap((question) => [
      question.header,
      question.question,
      ...question.options.flatMap((option) => [option.label, option.description ?? ""]),
    ]),
  );
  // Keep long or formatted questions in the scrollable markdown renderer.
  // In particular, links must never be nested in the collapse button.
  const inlineQuestion =
    activeQuestion.question.length <= 360 &&
    !/[\n\r`*_~<>[\]#]|https?:|www\./i.test(activeQuestion.question);
  const compactOptions =
    pillCollapsed !== undefined &&
    !activeQuestion.multiSelect &&
    activeQuestion.options.length <= 3 &&
    activeQuestion.options.every(
      (option) =>
        option.label.length <= (activeQuestion.options.length === 2 ? 30 : 15) &&
        !option.preview &&
        (!option.description || option.description === option.label),
    );
  const canSubmit =
    !responseDisabled && progress.canAdvance && (!progress.isLastQuestion || progress.isComplete);
  const allowText = activeQuestion.allowCustomAnswer !== false;
  const showMarkdown = !isCollapsed && !inlineQuestion;
  const questionTextAlign = promptDirection === "rtl" ? "text-right" : "text-left";
  const promptClass = cn(
    "min-w-0 flex-1 ps-2 wrap-anywhere text-sm/5 font-medium text-foreground/95",
    questionTextAlign,
  );

  return (
    <Collapsible
      dir={promptDirection}
      open={!isCollapsed}
      data-pending-user-input-options={shortcutOptionCount > 0 ? shortcutOptionCount : undefined}
      onOpenChange={(open) => {
        setCollapsedQuestionId(open ? null : activeQuestion.id);
      }}
    >
      <ComposerBanner.Scroll key={activeQuestion.id}>
        <ComposerBanner.Body className="ps-1 pe-1 sm:ps-1">
          <div className="flex min-w-0 items-start py-1.5 text-muted-foreground">
            {showMarkdown && (
              <ChatMarkdown
                text={activeQuestion.question}
                cwd={cwd}
                threadRef={threadRef}
                lineBreaks
                className={cn(promptClass, "pe-2 pt-0.5 max-sm:pt-1")}
              />
            )}
            {pillCollapsed !== undefined ? (
              <>
                <span className="sr-only">{activeQuestion.header}</span>
                {!showMarkdown && (
                  <span
                    className={promptClass}
                    dir={markdownProseDirection(activeQuestion.question)}
                  >
                    {activeQuestion.question}
                  </span>
                )}
                {prompt.questions.length > 1 && (
                  <ComposerBanner.Count dir="ltr">
                    {questionIndex + 1}/{prompt.questions.length}
                  </ComposerBanner.Count>
                )}
              </>
            ) : (
              <CollapsibleTrigger
                render={
                  <ComposerBanner.Row
                    render={<button type="button" />}
                    className={cn(
                      "flex items-start gap-2",
                      showMarkdown ? "w-auto shrink-0" : "flex-1",
                    )}
                  />
                }
                title={
                  isCollapsed
                    ? gt`Show the question and its options`
                    : gt`Hide the question and its options`
                }
                data-pending-user-input-toggle={isCollapsed ? "collapsed" : "expanded"}
              >
                <span className="sr-only" dir={textDirection(activeQuestion.header)}>
                  {activeQuestion.header}
                </span>
                {!showMarkdown && (
                  <span
                    className={cn(
                      promptClass,
                      "pt-0.5 max-sm:pt-1",
                      isCollapsed && "truncate font-normal text-secondary-label",
                    )}
                    dir={markdownProseDirection(activeQuestion.question)}
                  >
                    {activeQuestion.question}
                  </span>
                )}
                <ComposerBanner.Actions className="flex-none flex-nowrap gap-1">
                  {prompt.questions.length > 1 && (
                    <ComposerBanner.Count dir="ltr">
                      {questionIndex + 1}/{prompt.questions.length}
                    </ComposerBanner.Count>
                  )}
                  <ComposerBanner.ToggleIcon expanded={!isCollapsed} />
                </ComposerBanner.Actions>
              </CollapsibleTrigger>
            )}
            {prompt.dismissible && (
              <ComposerBanner.Dismiss
                type="button"
                aria-label={gt`Dismiss question without answering`}
                title={gt`Dismiss question without answering`}
                disabled={isResponding}
                data-pending-user-input-dismiss
                onClick={() => onDismiss(prompt.requestId)}
              />
            )}
          </div>
          <CollapsiblePanel animate={pillCollapsed === undefined}>
            <div
              ref={optionsRef}
              role="group"
              aria-label={activeQuestion.question}
              data-activity={compactOptions ? "choices" : undefined}
              className={compactOptions ? undefined : "grid grid-cols-1 gap-0.5 pb-1 empty:hidden"}
            >
              {activeQuestion.options.map((option, index) => {
                const optionValue = option.value ?? option.label;
                const isOptimisticallySelected =
                  optimisticSingleSelect?.questionId === activeQuestion.id &&
                  optimisticSingleSelect.optionValue === optionValue;
                const isSelected =
                  isOptimisticallySelected || draftSelectedOptions?.[index] === true;
                const className = cn(
                  questionTextAlign,
                  "flex w-full min-w-0 cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 wrap-anywhere outline-none transition-colors duration-150 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:py-2.5",
                  isSelected
                    ? "bg-foreground/[0.065] text-foreground"
                    : "text-foreground/75 enabled:hover:bg-foreground/[0.04] enabled:hover:text-foreground",
                );
                // The h-5 slots match the label's line box, so the indicator and shortcut stay on its first line.
                const content = compactOptions ? (
                  <span dir={textDirection(option.label)}>{option.label}</span>
                ) : (
                  <>
                    <span className="pointer-events-none flex h-5 shrink-0 items-center">
                      {activeQuestion.multiSelect ? (
                        <CheckboxMark checked={isSelected} variant="contrast" />
                      ) : (
                        <OptionRadio checked={isSelected} />
                      )}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-sm/5" dir={textDirection(option.label)}>
                        {option.label}
                      </span>
                      {option.description && option.description !== option.label ? (
                        <span
                          className="text-xs/4 text-secondary-label"
                          dir={textDirection(option.description)}
                        >
                          {option.description}
                        </span>
                      ) : null}
                    </span>
                    {index < shortcutOptionCount ? (
                      <span
                        dir="ltr"
                        className="flex h-5 min-w-7 shrink-0 items-center justify-end tabular-nums @max-[320px]:hidden pointer-coarse:hidden"
                      >
                        <Kbd>{`${shortcutBadgePrefix}${index + 1}`}</Kbd>
                      </span>
                    ) : null}
                  </>
                );
                // The preview sits outside the button: it can hold links, and a click on a single-select option advances.
                return (
                  <div key={`${activeQuestion.id}:${optionValue}`}>
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      disabled={responseDisabled}
                      onClick={() => {
                        handleOptionSelection(activeQuestion.id, optionValue);
                      }}
                      className={className}
                    >
                      {content}
                    </button>
                    {option.preview ? (
                      <ChatMarkdown
                        text={option.preview}
                        cwd={cwd}
                        threadRef={threadRef}
                        lineBreaks
                        className="ps-9 pe-2 pb-1.5 text-xs text-foreground/70 sm:ps-8.5"
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
            {allowText && answerField?.files?.preview}
            {answerField && (allowText || questionIndex > 0 || activeQuestion.multiSelect) && (
              <div className="mt-1 flex min-w-0 items-end gap-1">
                {questionIndex > 0 && (
                  <button
                    type="button"
                    aria-label={gt`Previous question`}
                    disabled={responseDisabled}
                    className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-foreground/10"
                    onClick={answerField.onPrevious}
                  >
                    <ChevronLeftIcon className="size-4 rtl:rotate-180" />
                  </button>
                )}
                {allowText && (
                  <div className="min-w-0 flex-1">
                    <textarea
                      aria-label={gt`Your answer`}
                      rows={1}
                      dir="auto"
                      disabled={responseDisabled}
                      // Surface and focus: the pill's field rule in ComposerActivityPill.css.
                      className="block max-h-24 min-h-8 w-full resize-none px-2.5 py-1.5 text-sm/5 text-foreground outline-none [field-sizing:content] placeholder:text-muted-foreground"
                      placeholder={
                        activeQuestion.options.length ? gt`Or type an answer…` : gt`Type an answer…`
                      }
                      value={progress.customAnswer}
                      onChange={(event) =>
                        answerField.onChange(activeQuestion.id, event.currentTarget.value)
                      }
                      onKeyDown={(event) => {
                        if (
                          event.key !== "Enter" ||
                          event.shiftKey ||
                          event.nativeEvent.isComposing
                        )
                          return;
                        event.preventDefault();
                        event.stopPropagation();
                        if (canSubmit) advance();
                      }}
                    />
                  </div>
                )}
                {allowText && answerField.files && (
                  <>
                    <ComposerAttachInput
                      ref={fileInputRef}
                      onPickFiles={answerField.files.onPick}
                    />
                    <SharedTooltipTrigger
                      label={gt`Attach files`}
                      render={
                        <button
                          type="button"
                          aria-label={gt`Attach files`}
                          disabled={responseDisabled}
                          className="grid size-8 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-foreground/10"
                          onClick={() => fileInputRef.current?.click()}
                        />
                      }
                    >
                      <PaperclipIcon className="size-4" />
                    </SharedTooltipTrigger>
                  </>
                )}
                {(allowText || activeQuestion.multiSelect) && (
                  <button
                    type="button"
                    disabled={!canSubmit}
                    onClick={onAdvance}
                    aria-label={progress.isLastQuestion ? gt`Submit answer` : gt`Next question`}
                    data-activity="submit"
                    className="ms-auto"
                  >
                    {progress.isLastQuestion ? <ArrowUpIcon className="size-4" /> : gt`Next`}
                  </button>
                )}
              </div>
            )}
          </CollapsiblePanel>
        </ComposerBanner.Body>
      </ComposerBanner.Scroll>
    </Collapsible>
  );
});

// Drawn with ui/radio-group's look instead of using its Radio: Radio only checks inside a
// RadioGroup, whose arrow keys select options and would trip the single-select auto-advance.
function OptionRadio({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-4.5 shrink-0 items-center justify-center rounded-full border sm:size-4",
        checked ? "border-current" : "border-foreground/45",
      )}
    >
      {checked ? (
        <span className="size-2 rounded-full bg-current forced-colors:bg-[Highlight]" />
      ) : null}
    </span>
  );
}

function isComposerEditorElement(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    !isInSideChatPane(target) &&
    target.closest('[data-testid="composer-editor"]') !== null
  );
}

function subscribeToDocumentFocus(doc: Document, onChange: () => void) {
  doc.addEventListener("focusin", onChange);
  doc.addEventListener("focusout", onChange);
  return () => {
    doc.removeEventListener("focusin", onChange);
    doc.removeEventListener("focusout", onChange);
  };
}

// Option+digit, plus Control+digit on macOS; the digit comes from event.code. Numpad is excluded
// (Alt+numpad enters character codes on Windows). On macOS, Option+digit that types printable
// ASCII (UK `#`, German `[`) keeps typing; AZERTY Alt+Digit1 reports `&` off macOS and still picks.
function answerBoxShortcutDigit(event: globalThis.KeyboardEvent): number {
  if (event.metaKey || event.shiftKey) return Number.NaN;
  const isMac = isMacPlatform(navigator.platform);
  const optionDigit = event.altKey && !event.ctrlKey;
  const controlDigit = event.ctrlKey && !event.altKey && isMac;
  if (!optionDigit && !controlDigit) return Number.NaN;
  if (optionDigit && isMac && /^[!-/:-~]$/.test(event.key)) return Number.NaN;
  const match = /^Digit([1-9])$/.exec(event.code);
  return match ? Number(match[1]) : Number.NaN;
}

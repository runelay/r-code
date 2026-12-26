import type { VoiceInputState } from "@t3tools/client-runtime/voice-input";
import { useGT, useMessages } from "gt-react";
import type { PointerEvent, ReactNode } from "react";
import { CircleAlertIcon, XIcon } from "~/components/appIcons";
import { textDirection } from "~/textDirection";

import { useVoiceTranscriptionDestination } from "../../speech/useEnvironmentSpeechInput";
import {
  IDLE_VOICE_STATE,
  useRetainedVoiceInputSession,
  useVoiceInputSessionSnapshot,
  useVoiceOwnerPresented,
} from "../../speech/voiceInputSession";
import { InlineButton } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ActivitySpinner, measurePill } from "./ComposerActivityPillParts";
import {
  ComposerDictationLevel,
  resolveSpeechPresentation,
  StopGlyph,
  useQuietNoSpeech,
} from "./ComposerSpeechButton";
import { useVoiceInputErrorPresentation } from "./VoiceInputErrorPill";

const keepFocus = (event: PointerEvent) => event.preventDefault();

/**
 * Keeps the chosen destination's dictation alive across navigation and, while the draft it
 * records into is off screen, names that draft so it can be stopped or returned to. It is the
 * composer voice pill (`ComposerActivityPill.css`), pinned to the top of the window.
 */
export function GlobalVoiceInputIndicator({ hidden = false }: { hidden?: boolean }) {
  const gt = useGT();
  const m = useMessages();
  const { session } = useRetainedVoiceInputSession(useVoiceTranscriptionDestination());
  const { state, target } = useVoiceInputSessionSnapshot(session);
  const presented = useVoiceOwnerPresented(target?.ownerKey ?? null);
  // The draft's own composer shows this note while it is on screen; off screen it shows here.
  const heardNothing = useQuietNoSpeech(
    hidden || presented || !session ? IDLE_VOICE_STATE : state,
    () => session?.cancel(),
  );
  if (hidden || !session || !target || state.phase === "idle" || presented) return null;
  const threadLabel = target.label ?? gt`Untitled thread`;
  const openThread = { disabled: !target.open, onClick: () => target.open?.() };

  if (state.phase === "error" && !heardNothing) {
    return (
      <FailedVoiceIndicator
        state={state}
        threadLabel={threadLabel}
        openThread={openThread}
        onRetry={
          target.attachRecording && state.errorAction === "retry"
            ? null
            : () => void session.start(target)
        }
        onDismiss={() => session.cancel()}
      />
    );
  }

  if (state.phase === "recording") {
    return (
      <VoiceIndicatorPill
        face={
          // The level is the whole face of the pill; the thread it records into is its tooltip.
          <SharedTooltipTrigger
            render={
              <button
                type="button"
                {...openThread}
                data-activity="dictation"
                className="flex min-w-0 items-center"
              />
            }
            label={threadLabel}
          >
            <span className="sr-only">{threadLabel}</span>
            <ComposerDictationLevel size="activity" ownerKey={target.ownerKey} live />
          </SharedTooltipTrigger>
        }
        end={
          <SharedTooltipTrigger
            render={
              <button
                type="button"
                data-activity="arrow"
                aria-label={gt`Stop voice input`}
                onClick={() => void session.stop()}
              />
            }
            label={gt`Stop voice input`}
          >
            <StopGlyph />
          </SharedTooltipTrigger>
        }
      />
    );
  }

  const status = heardNothing
    ? gt`No speech heard`
    : target.attachRecording && state.phase === "transcribing"
      ? gt`Saving…`
      : (resolveSpeechPresentation(state, null, m).status ?? "");
  return (
    <VoiceIndicatorPill
      face={
        <SharedTooltipTrigger
          render={<button type="button" {...openThread} data-activity="main" />}
          label={threadLabel}
        >
          {heardNothing ? null : <ActivitySpinner />}
          <span
            className={
              heardNothing ? "max-w-72 truncate text-muted-foreground" : "max-w-72 truncate"
            }
          >
            {status}
          </span>
          <ThreadName label={threadLabel} />
        </SharedTooltipTrigger>
      }
      controls={
        state.phase === "post-processing" ? (
          <InlineButton onClick={() => session.skipPostProcessing()}>
            {gt({ context: "verb, skips cleaning up the transcript" })`Skip`}
          </InlineButton>
        ) : null
      }
      announcement={status}
    />
  );
}

/** A failed dictation off screen: what went wrong, the way to recover, and Dismiss at the end. */
function FailedVoiceIndicator(props: {
  state: VoiceInputState;
  threadLabel: string;
  openThread: { disabled: boolean; onClick(): void };
  onRetry: (() => void) | null;
  onDismiss(): void;
}) {
  const gt = useGT();
  const { message, label, action } = useVoiceInputErrorPresentation({
    error: props.state.error,
    errorAction: props.onRetry ? props.state.errorAction : null,
    errorCode: props.state.errorCode,
    onRetry: () => props.onRetry?.(),
    onDismiss: props.onDismiss,
  });
  return (
    <VoiceIndicatorPill
      face={
        <SharedTooltipTrigger
          render={<button type="button" {...props.openThread} data-activity="main" />}
          label={message}
        >
          <CircleAlertIcon aria-hidden className="text-destructive" />
          <span className="max-w-72 truncate">{label}</span>
          <ThreadName label={props.threadLabel} />
        </SharedTooltipTrigger>
      }
      controls={
        action ? (
          <InlineButton aria-label={action.label} onPointerDown={keepFocus} onClick={action.run}>
            {action.text}
          </InlineButton>
        ) : null
      }
      announcement={message}
      end={
        <SharedTooltipTrigger
          render={
            <button
              type="button"
              data-activity="arrow"
              aria-label={gt`Dismiss voice input error`}
              onPointerDown={keepFocus}
              onClick={props.onDismiss}
            />
          }
          label={gt`Dismiss`}
        >
          <XIcon aria-hidden />
        </SharedTooltipTrigger>
      }
    />
  );
}

/** The thread the recording belongs to, set beside the status like the pill's elapsed time. */
function ThreadName({ label }: { label: string }) {
  return (
    <span data-voice-thread="" className="truncate text-muted-foreground">
      <span dir={textDirection(label)}>{label}</span>
    </span>
  );
}

/**
 * The composer pill's markup and rules, anchored to the top of the window. The end button keeps
 * its slot when it has nothing to do, as the pill's scroll arrow does.
 */
function VoiceIndicatorPill(props: {
  face: ReactNode;
  controls?: ReactNode;
  announcement?: string;
  end?: ReactNode;
}) {
  return (
    <div data-voice-indicator="">
      <div data-activity="frame" className="[-webkit-app-region:no-drag]">
        <div ref={measurePill} data-activity="inner">
          <div data-activity="summary" data-paired="">
            {props.face}
            {props.controls ? <span data-activity="controls">{props.controls}</span> : null}
            <span role="status" className="sr-only">
              {props.announcement ?? ""}
            </span>
          </div>
        </div>
        {props.end ?? (
          <button type="button" data-activity="arrow" aria-hidden disabled tabIndex={-1} />
        )}
      </div>
    </div>
  );
}

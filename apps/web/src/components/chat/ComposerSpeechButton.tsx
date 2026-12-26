import type { VoiceInputState } from "@t3tools/client-runtime/voice-input";
import { speechModelDownloadPercent } from "@t3tools/shared/speech";
import { mSource, msg, useGT, useMessages } from "gt-react";
import { CircleAlertIcon, MicIcon, XIcon } from "~/components/appIcons";
import { useEffect, useEffectEvent, type PointerEvent, type ReactNode } from "react";

import { ActivitySpinner } from "./ComposerActivityPillParts";
import { useVoiceInputErrorPresentation, VoiceInputErrorPill } from "./VoiceInputErrorPill";
import { VoiceLevelLine } from "./VoiceLevelLine";
import { VoiceInputPill } from "./VoiceInputPill";
import type { MessageResolver } from "~/i18n/messages";
import { cn } from "~/lib/utils";
import { useVoiceTranscriptionDestination } from "~/speech/useEnvironmentSpeechInput";
import {
  IDLE_VOICE_STATE,
  SILENT_LEVEL_HISTORY,
  useRetainedVoiceInputSession,
  useVoiceInputSessionSnapshot,
} from "~/speech/voiceInputSession";
import { Button, InlineButton } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

type DownloadProgress = { downloaded: number; total: number } | null;

const keepFocus = (event: PointerEvent) => event.preventDefault();

/** One short status line per phase; also mirrored into the preview annotation editor. */
export function resolveSpeechPresentation(
  state: VoiceInputState,
  progress: DownloadProgress,
  resolve: MessageResolver = mSource,
): { status: string | null; active: boolean } {
  switch (state.phase) {
    case "idle":
      return { status: null, active: false };
    case "error":
      return { status: state.error ?? resolve(msg("Voice input failed")), active: false };
    case "preparing":
      return {
        status: progress
          ? resolve(
              msg`Downloading model ${{
                percent: speechModelDownloadPercent(
                  progress.downloaded,
                  Math.max(1, progress.total),
                ),
              }}%`,
            )
          : resolve(msg("Starting…")),
        active: true,
      };
    case "recording":
      return {
        status: resolve(msg({ context: "voice input status" })`Recording`),
        active: true,
      };
    case "transcribing":
      return { status: resolve(msg("Transcribing…")), active: true };
    case "post-processing":
      return { status: resolve(msg("Cleaning up…")), active: true };
  }
}

/** The recording-stop square, the same shape as the composer's Interrupt glyph. */
export function StopGlyph() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="currentColor"
      aria-hidden="true"
      className="size-3 text-destructive"
    >
      <rect x="2" y="2" width="8" height="8" rx="1.5" />
    </svg>
  );
}

type SpeechControlsProps = {
  state: VoiceInputState;
  rawAudio?: boolean | undefined;
  shortcutLabel?: string | null | undefined;
  disabled?: boolean | undefined;
  /** Compact matches the `xs` buttons beside text-field editors. */
  size?: "default" | "compact" | undefined;
  /**
   * Errors, a model download and transcript cleanup report in the composer's activity pill
   * (`ComposerVoiceStepFace`), so the control keeps one size in every state.
   */
  floatingStatus?: boolean | undefined;
  /** A first-use model download in progress: the mic waits as a spinner until it ends. */
  download?: DownloadProgress | undefined;
  onStart(): void;
  onStop(): void;
  /** Called when the pointer or focus reaches the idle mic, so the model loads before a press. */
  onPrewarm?: (() => void) | undefined;
};

/**
 * The one dictation control: a mic that becomes Stop while it records and a spinner while
 * dictation starts or the transcript is on its way. It never moves or grows.
 */
function ComposerSpeechButton(props: SpeechControlsProps) {
  const gt = useGT();
  const m = useMessages();
  const { phase } = props.state;
  if (phase === "error" && !props.floatingStatus) return null;
  const download = props.rawAudio ? null : (props.download ?? null);
  const recording = phase === "recording";
  // With its notice floating, a failed dictation leaves the mic ready to record again.
  const idle = (phase === "idle" || phase === "error") && download === null;
  // A failed transcription keeps its audio, so the next press retries it instead of recording.
  const retries =
    !props.rawAudio && phase === "error" && props.state.errorCode === "transcription-failed";
  const label = idle
    ? retries
      ? gt`Retry transcription`
      : props.rawAudio
        ? gt`Record audio`
        : gt`Start voice input`
    : recording
      ? gt`Stop voice input`
      : phase === "transcribing" && props.rawAudio
        ? gt`Saving…`
        : (resolveSpeechPresentation(
            download ? { ...props.state, phase: "preparing" } : props.state,
            download,
            m,
          ).status ?? "");
  const showsShortcut = (idle || recording) && props.shortcutLabel;
  const onClick = () => {
    if (recording) props.onStop();
    else if (idle && !props.disabled) props.onStart();
  };

  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          size={props.size === "compact" ? "icon-xs" : "icon-sm"}
          variant="ghost"
          aria-label={label}
          aria-busy={!idle && !recording ? true : undefined}
          aria-disabled={!idle && !recording ? true : undefined}
          disabled={idle && props.disabled}
          onPointerDown={keepFocus}
          onPointerEnter={idle ? props.onPrewarm : undefined}
          onFocus={idle ? props.onPrewarm : undefined}
          onClick={onClick}
          className="shrink-0"
        />
      }
      label={
        <>
          <div>
            {label}
            {showsShortcut ? ` (${props.shortcutLabel})` : ""}
          </div>
          {recording ? <div>{gt`Esc discards the recording`}</div> : null}
        </>
      }
    >
      {idle ? <MicIcon /> : recording ? <StopGlyph /> : <Spinner aria-hidden size="sm" />}
    </SharedTooltipTrigger>
  );
}

/** Every dictation state for one editor: the mic, its error, and Skip while a transcript is cleaned up. */
export function ComposerSpeechControls(
  props: SpeechControlsProps & { onCancel(): void; onSkipPostProcessing(): void },
) {
  const gt = useGT();
  // With a floating status, the activity pill shows the note and the composer clears it.
  const heardNothing = useQuietNoSpeech(
    props.floatingStatus ? IDLE_VOICE_STATE : props.state,
    props.onCancel,
  );
  if (props.floatingStatus) return <ComposerSpeechButton {...props} />;
  if (heardNothing) {
    return (
      <VoiceInputPill size={props.size}>
        <span role="status" className="px-3 text-muted-foreground">
          {gt`No speech heard`}
        </span>
      </VoiceInputPill>
    );
  }
  if (props.state.phase === "error") {
    return (
      <VoiceInputErrorPill
        size={props.size}
        error={props.state.error}
        errorAction={props.state.errorAction}
        errorCode={props.state.errorCode}
        disabled={props.disabled ?? false}
        cancelShortcutLabel="Esc"
        onRetry={props.onStart}
        onDismiss={props.onCancel}
      />
    );
  }
  return (
    <>
      {props.state.phase !== "post-processing" ? null : (
        <Button
          type="button"
          size={props.size === "compact" ? "xs-pill" : "sm-pill"}
          variant="ghost"
          onPointerDown={keepFocus}
          onClick={props.onSkipPostProcessing}
          className="shrink-0"
        >
          {gt({ context: "verb, skips cleaning up the transcript" })`Skip`}
        </Button>
      )}
      <ComposerSpeechButton {...props} />
    </>
  );
}

/** Subscribe here so microphone levels never re-render the editor. */
export function ComposerDictationLevel(props: {
  ownerKey: string;
  live: boolean;
  /**
   * `row` fills an empty draft; `compact` shares the controls row; `activity` is the voice
   * pill's face.
   */
  size?: "row" | "compact" | "activity";
}) {
  const { session } = useRetainedVoiceInputSession(useVoiceTranscriptionDestination());
  const { target } = useVoiceInputSessionSnapshot(session);
  const owns = session !== null && target?.ownerKey === props.ownerKey;
  // After Stop the bars hold their last shape, dimmed, until the transcript takes their place.
  return (
    <VoiceLevelLine
      subscribe={owns ? session.subscribeLevel : undefined}
      history={session?.getLevelHistory() ?? SILENT_LEVEL_HISTORY}
      fadeEdges={props.size === "activity" ? "symmetric" : true}
      className={cn(
        "text-foreground",
        props.size === "activity"
          ? "h-[22px] w-[192px]"
          : props.size === "compact"
            ? "h-5 min-w-6 flex-1"
            : "h-8 w-full",
        !props.live && "opacity-50",
      )}
    />
  );
}

export function ComposerDictationLevelPill(props: { ownerKey: string; live: boolean }) {
  return (
    <div data-voice-pill-float="">
      <VoiceInputPill>
        <span data-activity="dictation" className="flex items-center">
          <ComposerDictationLevel size="activity" ownerKey={props.ownerKey} live={props.live} />
        </span>
      </VoiceInputPill>
    </div>
  );
}

/**
 * Silence is not a failure: its note is quiet and clears itself. True while `state` is that note,
 * which `onDismiss` ends after a moment.
 */
export function useQuietNoSpeech(state: VoiceInputState, onDismiss: () => void): boolean {
  const heardNothing = state.phase === "error" && state.errorCode === "no-speech";
  const dismiss = useEffectEvent(onDismiss);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a timer clears the "no speech" note
  useEffect(() => {
    if (!heardNothing) return;
    const timer = window.setTimeout(dismiss, 2_500);
    return () => window.clearTimeout(timer);
  }, [heardNothing]);
  return heardNothing;
}

/** The composer's dictation as the activity pill sees it: one step at a time, with its actions. */
export interface ComposerVoiceStep {
  ownerKey: string;
  state: VoiceInputState;
  /** A first-use model download; only reported while dictation is otherwise idle. */
  download: DownloadProgress;
  rawAudio: boolean;
  /** Disables Retry and Record again; Settings and Dismiss stay available. */
  disabled: boolean;
  onStart(): void;
  onCancel(): void;
  onCancelDownload(): void;
  onSkipPostProcessing(): void;
}

/** True while dictation has something to show, from Starting until its last note clears. */
export function composerVoiceStepShown(step: Pick<ComposerVoiceStep, "state" | "download">) {
  return step.state.phase !== "idle" || step.download !== null;
}

/**
 * The activity pill's face while dictation holds it: the level while recording, then each later
 * step in turn, with Skip, Cancel, Retry or Settings beside it. `working` keeps the thread's
 * spinner beside the level so a busy thread stays visible while she talks.
 */
export function ComposerVoiceStepFace({
  step,
  working,
}: {
  step: ComposerVoiceStep;
  working: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const { state } = step;
  const error = useVoiceInputErrorPresentation({
    error: state.error,
    errorAction: state.errorAction,
    errorCode: state.errorCode,
    onRetry: step.onStart,
    onDismiss: step.onCancel,
  });
  const download = state.phase === "idle" ? step.download : null;
  const status =
    state.phase === "error"
      ? null
      : state.phase === "transcribing" && step.rawAudio
        ? gt`Saving…`
        : resolveSpeechPresentation(
            download ? { ...state, phase: "preparing" } : state,
            download,
            m,
          ).status;
  let face: ReactNode;
  let controls: ReactNode = null;
  if (state.phase === "recording") {
    face = (
      <span data-activity="dictation" className="flex min-w-0 items-center">
        {working && <ActivitySpinner />}
        <ComposerDictationLevel size="activity" ownerKey={step.ownerKey} live />
      </span>
    );
  } else if (state.phase === "error" && state.errorCode === "no-speech") {
    face = (
      <span data-activity="main" role="status" className="text-muted-foreground">
        <span className="max-w-72 truncate">{gt`No speech heard`}</span>
      </span>
    );
  } else if (state.phase === "error") {
    face = (
      <SharedTooltipTrigger
        render={<span data-activity="main" tabIndex={0} role="status" aria-label={error.message} />}
        label={error.message}
      >
        <CircleAlertIcon aria-hidden className="text-destructive" />
        <span className="max-w-72 truncate">{error.label}</span>
      </SharedTooltipTrigger>
    );
    controls = (
      <>
        {error.action ? (
          <InlineButton
            aria-label={error.action.label}
            disabled={step.disabled && state.errorAction !== "settings"}
            onPointerDown={keepFocus}
            onClick={error.action.run}
          >
            {error.action.text}
          </InlineButton>
        ) : null}
        <SharedTooltipTrigger
          render={
            <InlineButton
              aria-label={gt`Dismiss voice input error`}
              onPointerDown={keepFocus}
              onClick={step.onCancel}
            />
          }
          label={gt`Dismiss (${{ shortcut: "Esc" }})`}
        >
          <XIcon aria-hidden />
        </SharedTooltipTrigger>
      </>
    );
  } else {
    face = (
      <span data-activity="main">
        <ActivitySpinner />
        <span className="max-w-72 truncate">{status}</span>
      </span>
    );
    if (download) {
      controls = (
        <InlineButton
          aria-label={gt`Cancel download`}
          onPointerDown={keepFocus}
          onClick={step.onCancelDownload}
        >
          {gt`Cancel`}
        </InlineButton>
      );
    } else if (state.phase === "post-processing") {
      controls = (
        <InlineButton onPointerDown={keepFocus} onClick={step.onSkipPostProcessing}>
          {gt({ context: "verb, skips cleaning up the transcript" })`Skip`}
        </InlineButton>
      );
    }
  }
  return (
    <>
      {face}
      {controls ? <span data-activity="controls">{controls}</span> : null}
      {/* Mounted for the whole session, so each later step is announced as it arrives. */}
      <span role="status" className="sr-only">
        {state.phase === "recording" || state.phase === "error" ? "" : status}
      </span>
    </>
  );
}

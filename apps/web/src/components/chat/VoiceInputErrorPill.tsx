import { msg, useGT, useMessages } from "gt-react";
import type { VoiceInputErrorCode } from "@t3tools/client-runtime/voice-input";
import { useNavigate } from "@tanstack/react-router";
import { CircleAlertIcon, XIcon } from "~/components/appIcons";

import { Button } from "../ui/button";
import { VoiceInputPill } from "./VoiceInputPill";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const VOICE_ERROR_LABELS: Readonly<Record<VoiceInputErrorCode, string>> = {
  "microphone-blocked": msg("Mic blocked"),
  "microphone-missing": msg("No mic found"),
  "draft-unavailable": msg("Draft unavailable"),
  "already-recording": msg("Already recording"),
  unavailable: msg("Voice input unavailable"),
  "still-transcribing": msg("Still transcribing"),
  "language-unsupported": msg("Language unsupported"),
  "start-failed": msg("Couldn’t start"),
  interrupted: msg("Recording interrupted"),
  "finish-failed": msg("Couldn’t finish"),
  "transcription-failed": msg("Transcription failed"),
  "draft-changed": msg("Draft changed"),
  "no-speech": msg("No speech heard"),
  "microphone-failed": msg("Mic failed"),
  "microphone-disconnected": msg("Mic disconnected"),
};

type VoiceErrorInput = {
  error: string | null;
  errorAction: "retry" | "settings" | null;
  errorCode?: VoiceInputErrorCode | undefined;
  onRetry(): void;
  onDismiss(): void;
};

/** A failed dictation's short label, its full message, and the one way to recover, if any. */
export function useVoiceInputErrorPresentation(props: VoiceErrorInput) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const openSettings = props.errorAction === "settings";
  const errorLabel = props.errorCode ? VOICE_ERROR_LABELS[props.errorCode] : undefined;
  const action = openSettings
    ? { label: gt`Open voice settings`, text: gt`Settings` }
    : props.errorCode === "transcription-failed"
      ? {
          label: gt`Retry transcription`,
          text: gt({ context: "verb, retries transcription" })`Retry`,
        }
      : { label: gt`Record again`, text: gt`Record again` };
  return {
    message: props.error ?? gt`Voice input failed`,
    label: errorLabel ? m(errorLabel) : gt`Voice input failed`,
    action: props.errorAction
      ? {
          ...action,
          run: () => {
            if (openSettings) {
              props.onDismiss();
              void navigate({ to: "/settings/voice" });
            } else {
              props.onRetry();
            }
          },
        }
      : null,
  };
}

export function VoiceInputErrorPill(
  props: VoiceErrorInput & {
    disabled?: boolean;
    cancelShortcutLabel?: string | null;
    size?: "default" | "compact" | undefined;
  },
) {
  const gt = useGT();
  const { message, label, action } = useVoiceInputErrorPresentation(props);
  const compact = props.size === "compact";
  return (
    <VoiceInputPill tone="error" size={props.size}>
      <SharedTooltipTrigger
        render={
          <Button
            type="button"
            size={compact ? "icon-xs-pill" : "icon-sm-pill"}
            variant="ghost"
            aria-label={gt`Dismiss voice input error`}
            onPointerDown={(event) => event.preventDefault()}
            onClick={props.onDismiss}
            className="shrink-0"
          >
            <XIcon />
          </Button>
        }
        label={
          props.cancelShortcutLabel
            ? gt`Dismiss (${{ shortcut: props.cancelShortcutLabel }})`
            : gt`Dismiss`
        }
      />
      <SharedTooltipTrigger
        render={
          <span
            tabIndex={0}
            role="status"
            aria-label={message}
            className="flex min-w-0 items-center gap-1.5 rounded-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          />
        }
        label={message}
      >
        <CircleAlertIcon aria-hidden className="size-3.5 shrink-0 text-destructive" />
        <span className="truncate">{label}</span>
      </SharedTooltipTrigger>
      {action ? (
        <Button
          type="button"
          size={compact ? "xs-pill" : "sm-pill"}
          variant="outline"
          aria-label={action.label}
          data-voice-pill-action=""
          disabled={props.disabled}
          onPointerDown={(event) => event.preventDefault()}
          onClick={action.run}
          className="ms-auto shrink-0"
        >
          {action.text}
        </Button>
      ) : (
        <span aria-hidden className="w-1.5 shrink-0" />
      )}
    </VoiceInputPill>
  );
}

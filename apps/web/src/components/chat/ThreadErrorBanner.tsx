import type { OrchestrationV2ProviderFailureClass } from "@t3tools/contracts/orchestrationV2";
import {
  CHATGPT_USAGE_LIMIT_CODE,
  CHATGPT_WORKSPACE_ADMIN_REQUEST,
  CHATGPT_WORKSPACE_USAGE_LIMIT_CODE,
} from "@t3tools/shared/usageLimits";
import { getMessages, msg, T } from "gt-react";
import type { MessageResolver } from "~/i18n/messages";
import { writeTextToClipboard } from "../../hooks/useCopyToClipboard";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { CircleAlertIcon } from "~/components/appIcons";
import { OpenAI } from "../Icons";
import { ChatGptUsageButton } from "../settings/ChatGptUsageButton";
import { ExpandableText } from "../settings/ExpandableText";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";

export function copyAdminRequest() {
  void writeTextToClipboard(CHATGPT_WORKSPACE_ADMIN_REQUEST, {
    target: "admin request",
    unavailableMessage: msg("Clipboard API is unavailable while copying admin request."),
    failureMessage: msg("Failed to copy admin request to the clipboard."),
  }).then(
    async () => {
      const m = await getMessages();
      toastManager.add({
        type: "success",
        title: m(msg("Request copied")),
        description: m(msg("Send it to your workspace admin.")),
      });
    },
    async () =>
      toastManager.add({
        type: "error",
        title: (await getMessages())(msg("Could not copy the request")),
      }),
  );
}

/** A ChatGPT limit comes with actions of its own, so its notice shows wherever else it is said. */
export function isChatGptLimitCode(code: string | null): boolean {
  return code === CHATGPT_WORKSPACE_USAGE_LIMIT_CODE || code === CHATGPT_USAGE_LIMIT_CODE;
}

export function getThreadErrorBannerMessage(error: string): string {
  let payload: unknown;
  try {
    payload = JSON.parse(error);
  } catch {
    return error;
  }
  if (typeof payload !== "object" || payload === null || !("error" in payload)) {
    return error;
  }
  const nestedError = payload.error;
  if (typeof nestedError !== "object" || nestedError === null || !("message" in nestedError)) {
    return error;
  }
  return typeof nestedError.message === "string" && nestedError.message.trim().length > 0
    ? nestedError.message
    : error;
}

export function getThreadErrorBannerKey(
  threadKey: string,
  error: string | null,
  source: string | null = null,
): string | null {
  return error === null ? null : `${threadKey}\u0000${source ?? ""}\u0000${error}`;
}

export function shouldShowThreadErrorBanner(
  threadKey: string,
  error: string | null,
  isDismissed: boolean,
): boolean {
  return getThreadErrorBannerKey(threadKey, error) !== null && !isDismissed;
}

const sessionDismissedThreadErrorBannerKeys = new Set<string>();

export function dismissThreadErrorBannerForSession(bannerKey: string | null): void {
  if (bannerKey !== null) {
    sessionDismissedThreadErrorBannerKeys.add(bannerKey);
  }
}

export function isThreadErrorBannerDismissedForSession(bannerKey: string | null): boolean {
  return bannerKey !== null && sessionDismissedThreadErrorBannerKeys.has(bannerKey);
}

/** The thread error for the composer's pill, with what can be done about it. */
export function threadErrorBannerItem(
  input: {
    readonly id: string;
    readonly error: string;
    /** The provider's own failure, as opposed to something this app could not do. */
    readonly fromProvider: boolean;
    readonly errorClass: OrchestrationV2ProviderFailureClass | null;
    readonly errorCode: string | null;
    readonly onDismiss: () => void;
  },
  resolve: MessageResolver,
): ComposerBannerStackItem {
  const { error, errorCode } = input;
  const workspaceLimit = errorCode === CHATGPT_WORKSPACE_USAGE_LIMIT_CODE;
  const chatGptLimit = isChatGptLimitCode(errorCode);
  const shared = {
    id: input.id,
    // Kept beside a drawer over the composer, which hides every other group.
    group: "environment",
    dismissLabel: resolve(msg("Dismiss error")),
    onDismiss: input.onDismiss,
  } as const;
  if (chatGptLimit) {
    return {
      ...shared,
      variant: "warning",
      icon: <OpenAI aria-hidden="true" />,
      title: resolve(msg("ChatGPT usage limit reached")),
      description: workspaceLimit
        ? resolve(
            msg(
              "You've reached your workspace's limit for using your ChatGPT plan in other apps. Copy a request to ask your workspace admin for increased usage limits.",
            ),
          )
        : undefined,
      actions: workspaceLimit ? (
        <Button size="xs" variant="ghost" onClick={copyAdminRequest}>
          <T>Copy request for admin</T>
        </Button>
      ) : (
        <ChatGptUsageButton size="xs" variant="ghost" />
      ),
    };
  }
  const message = getThreadErrorBannerMessage(error);
  return {
    ...shared,
    variant: input.errorClass === "usage_limit" ? "warning" : "error",
    icon: <CircleAlertIcon />,
    title: input.fromProvider ? resolve(msg("Provider error")) : resolve(msg("Error")),
    description: message,
    // The pill's panel shows the readable message; the raw payload stays one click behind it.
    children: message === error ? undefined : <ExpandableText text={error} collapsedText="" />,
  };
}

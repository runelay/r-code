import { useAtomValue } from "@effect/atom-react";
import {
  handoffRequestDisplay,
  type HandoffRequestItem,
} from "@t3tools/client-runtime/handoff-request";
import {
  linkRequestDisplay,
  type LinkRequestItem,
  linkRequestTargetName,
} from "@t3tools/client-runtime/link-request";
import type { ThreadStructureTurnItem } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { mSource, msg, type M } from "gt-react";
import {
  secretRequestDisplay,
  type SecretRequestItem,
} from "@t3tools/client-runtime/secret-request";
import { PendingSecretRequestForm } from "./SecretRequestCard";
import { KeyRoundIcon, LinkIcon, MonitorUpIcon } from "~/components/appIcons";

import { peerLinkEnvironment } from "~/state/peerLinks";
import { serverEnvironment } from "~/state/server";
import { canMoveThreadsAtom } from "~/state/threadHandoff";
import { HandoffRequestCard } from "./HandoffRequestCard";
import { LinkRequestCard } from "./LinkRequestCard";

export type ComposerThreadRequest =
  | { readonly kind: "secret"; readonly key: string; readonly item: SecretRequestItem }
  | { readonly kind: "handoff"; readonly key: string; readonly item: HandoffRequestItem }
  | { readonly kind: "link"; readonly key: string; readonly item: LinkRequestItem };

/** A projected row from the timeline or `ComposerActivity.items`. */
export interface ComposerThreadRequestSource {
  readonly visibility: OrchestrationV2ProjectedTurnItem["visibility"];
  readonly item: OrchestrationV2TurnItem | ThreadStructureTurnItem;
}

/**
 * The request a row holds when this thread can answer it now. Answered requests and ones a
 * fork inherited (only the asking thread can answer) return null, using the cards' own rules.
 */
export function composerThreadRequest(
  source: ComposerThreadRequestSource,
): ComposerThreadRequest | null {
  const { item, visibility } = source;
  switch (item.type) {
    case "secret_request":
      return secretRequestDisplay(item, visibility).kind === "pending"
        ? { kind: "secret", key: "secret:" + item.id, item }
        : null;
    case "handoff_request":
      return handoffRequestDisplay(item, visibility).kind === "pending"
        ? { kind: "handoff", key: `handoff:${item.id}`, item }
        : null;
    case "link_request":
      return linkRequestDisplay(item, visibility, String).kind === "pending"
        ? { kind: "link", key: `link:${item.id}`, item }
        : null;
    default:
      return null;
  }
}

/** The pill's one-line summary for a request, like "Question waiting". */
export function composerThreadRequestLabel(
  request: ComposerThreadRequest,
  resolve: M = mSource,
): string {
  switch (request.kind) {
    case "secret":
      return resolve(msg("Secret waiting"));
    case "handoff":
      return request.item.label === undefined
        ? resolve(msg("Move this thread?"))
        : resolve(msg`Move this thread to ${{ machine: request.item.label }}?`);
    case "link":
      return request.item.url === undefined
        ? resolve(msg("Link a machine?"))
        : resolve(msg`Link ${{ target: linkRequestTargetName(request.item, resolve) }}?`);
  }
}

export function useComposerThreadRequestAnswerable(
  environmentId: EnvironmentId,
): (request: ComposerThreadRequest) => boolean {
  const secret = useAtomValue(serverEnvironment.answerSecretRequest.permissionAtom(environmentId));
  const handoff = useAtomValue(canMoveThreadsAtom(environmentId));
  const link = useAtomValue(peerLinkEnvironment.answerRequest.permissionAtom(environmentId));
  return (request) =>
    request.kind === "secret" ? secret : request.kind === "handoff" ? handoff : link;
}

/** The pill's summary icon, the one each card's header shows. */
export function ComposerThreadRequestIcon({
  request,
  className,
}: {
  readonly request: ComposerThreadRequest;
  readonly className?: string;
}) {
  const Icon =
    request.kind === "secret"
      ? KeyRoundIcon
      : request.kind === "handoff"
        ? MonitorUpIcon
        : LinkIcon;
  return <Icon aria-hidden className={className} />;
}

/**
 * The request's own pending card in its pill form, which sits inside the pill's
 * `[data-activity="question"]` slot like the approval card. Pass the thread's environment.
 */
export function ComposerThreadRequestView({
  request,
  environmentId,
}: {
  readonly request: ComposerThreadRequest;
  readonly environmentId: EnvironmentId;
}) {
  switch (request.kind) {
    case "secret":
      return <PendingSecretRequestForm inPill environmentId={environmentId} item={request.item} />;
    case "handoff":
      return (
        <HandoffRequestCard
          inPill
          environmentId={environmentId}
          item={request.item}
          visibility="local"
        />
      );
    case "link":
      return (
        <LinkRequestCard
          inPill
          environmentId={environmentId}
          item={request.item}
          visibility="local"
        />
      );
  }
}

import {
  type EnvironmentId,
  RUNELAY_MCP_SERVER_NAME,
  type RunelayStatus,
  runelayWorkspaceOrigin,
} from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { readLocalApi } from "~/localApi";
import { formatEnvironmentQueryError } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { RunelayLogo } from "../RunelayMark";
import { SecretInput } from "../settings/SecretInput";
import { Button, InlineButton } from "../ui/button";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";

const RUNELAY_SIGN_UP_URL =
  "https://runelay.cloud/start?utm_source=rcode&utm_medium=app&utm_campaign=connect";
const POLL_INTERVAL_MS = 2_000;
const MAX_POLLS = 200;

interface SignIn {
  readonly code: string;
  readonly verificationUrl: string;
}

const openInBrowser = (url: string) =>
  readLocalApi()
    ?.shell.openExternal(url)
    .catch(() => undefined);

function ConnectIntro({ status }: { readonly status: Exclude<RunelayStatus, "connected"> }) {
  return (
    <div className="text-center text-balance">
      <h1 className="text-xl font-semibold">
        <T>Connect runelay</T>
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {status === "unauthorized" ? (
          <T>Your access expired or was removed. Sign in again to renew it.</T>
        ) : status === "unreachable" ? (
          <T>Enter the workspace to replace the saved connection.</T>
        ) : status === "disabled" ? (
          <T>runelay is turned off. Connect it again to turn it on.</T>
        ) : (
          <T>Every agent gets your memories, skills and connected accounts.</T>
        )}
      </p>
    </div>
  );
}

function WaitingForApproval({
  signIn,
  onCancel,
}: {
  readonly signIn: SignIn;
  readonly onCancel: () => void;
}) {
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  return (
    <div className="flex w-full max-w-sm flex-col items-center gap-5">
      <RunelayLogo className="size-14" />
      <div className="text-center text-balance">
        <h1 className="text-xl font-semibold">
          <T>Approve in your browser</T>
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          <T>Enter this code on the page that opened. It is already copied.</T>
        </p>
      </div>
      <button
        type="button"
        aria-label={gt`Copy code`}
        onClick={() => copyToClipboard(signIn.code)}
        className="flex w-full cursor-pointer items-center justify-center gap-3 rounded-xl bg-foreground/5 py-4 font-mono text-2xl font-semibold tracking-widest tabular-nums outline-hidden transition-[background-color,scale] hover:bg-foreground/10 active:scale-[0.98] focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-foreground/25"
      >
        {signIn.code}
        {isCopied ? (
          <CheckIcon className="size-4 text-muted-foreground" />
        ) : (
          <CopyIcon className="size-4 text-muted-foreground" />
        )}
      </button>
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner className="size-4" />
        <T>Waiting for your approval</T>
      </p>
      <div className="flex w-full flex-col gap-2">
        <Button
          variant="secondary"
          className="w-full"
          onClick={() => void openInBrowser(signIn.verificationUrl)}
        >
          <T>Open the page again</T>
        </Button>
        <Button variant="ghost" className="w-full" onClick={onCancel}>
          <T>Cancel</T>
        </Button>
      </div>
    </div>
  );
}

export function RunelayConnect({
  environmentId,
  status,
  savedWorkspaceUrl,
  intro,
  onSkip,
  onConnected,
}: {
  readonly environmentId: EnvironmentId;
  readonly status: Exclude<RunelayStatus, "connected">;
  readonly savedWorkspaceUrl?: string | undefined;
  readonly intro?: ReactNode;
  readonly onSkip?: (() => void) | undefined;
  readonly onConnected: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const save = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  const startSignIn = useAtomCommand(serverEnvironment.runelaySignInStart, {
    reportFailure: false,
  });
  const pollSignIn = useAtomCommand(serverEnvironment.runelaySignInPoll, { reportFailure: false });
  const { copyToClipboard } = useCopyToClipboard();
  const [workspace, setWorkspace] = useState(savedWorkspaceUrl?.replace(/^https:\/\//, "") ?? "");
  const [apiKey, setApiKey] = useState("");
  const [usingKey, setUsingKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [signIn, setSignIn] = useState<SignIn | null>(null);
  const attempt = useRef(0);
  const origin = runelayWorkspaceOrigin(workspace);

  const fail = (description: string) =>
    toastManager.add({ type: "error", title: gt`Couldn't connect runelay`, description });
  const finish = () => {
    toastManager.add({ type: "success", title: gt`runelay connected` });
    onConnected();
  };

  const connectWithKey = async () => {
    if (origin === null || apiKey.trim() === "") return;
    setBusy(true);
    const result = await save({
      environmentId,
      input: {
        patch: {
          mcpServers: {
            [RUNELAY_MCP_SERVER_NAME]: {
              enabled: true,
              transport: {
                type: "http",
                url: `${origin}/v1/mcp`,
                headers: [
                  {
                    name: "Authorization",
                    value: `Bearer ${apiKey.trim().replace(/^Bearer\s+/i, "")}`,
                    sensitive: true,
                  },
                ],
              },
            },
          },
        },
      },
    });
    setBusy(false);
    if (result._tag === "Failure") {
      fail(formatEnvironmentQueryError(result.cause, m));
      return;
    }
    setApiKey("");
    onConnected();
  };

  const connectInBrowser = async () => {
    if (origin === null) return;
    const current = ++attempt.current;
    setBusy(true);
    const started = await startSignIn({ environmentId, input: { workspace: origin } });
    if (current !== attempt.current) return;
    setBusy(false);
    if (started._tag === "Failure") {
      fail(formatEnvironmentQueryError(started.cause, m));
      return;
    }
    if (started.value.outcome !== "started") {
      fail(
        started.value.outcome === "unknown-workspace"
          ? gt`No workspace answers at ${{ address: origin }}. Check the name.`
          : started.value.outcome === "busy"
            ? gt`Too many attempts. Wait a minute and try again.`
            : gt`runelay didn't answer. Try again in a moment.`,
      );
      return;
    }
    const { code, verificationUrl } = started.value;
    setSignIn({ code, verificationUrl });
    copyToClipboard(code);
    void openInBrowser(verificationUrl);
    for (let poll = 0; poll < MAX_POLLS; poll += 1) {
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
      if (current !== attempt.current) return;
      const polled = await pollSignIn({ environmentId, input: { code } });
      if (current !== attempt.current) return;
      if (polled._tag === "Failure" || polled.value.outcome === "pending") continue;
      setSignIn(null);
      if (polled.value.outcome === "connected") finish();
      else if (polled.value.outcome === "expired") fail(gt`The code expired. Try again.`);
      else fail(gt`r/code couldn't save the connection. Try again.`);
      return;
    }
    setSignIn(null);
  };

  const cancelSignIn = () => {
    attempt.current += 1;
    setSignIn(null);
  };

  return (
    <div className="flex min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both p-6">
      <div className="m-auto flex w-full max-w-sm flex-col items-center gap-5">
        {signIn === null ? (
          <form
            className="flex w-full flex-col items-center gap-5"
            onSubmit={(event) => {
              event.preventDefault();
              void (usingKey ? connectWithKey() : connectInBrowser());
            }}
          >
            <RunelayLogo className="size-14" />
            {intro ?? <ConnectIntro status={status} />}
            <label className="flex w-full flex-col gap-1.5 text-sm font-medium">
              <T>Workspace</T>
              <Input
                value={workspace}
                placeholder="acme.runelay.cloud"
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setWorkspace(event.currentTarget.value)}
              />
            </label>
            {usingKey ? (
              <label className="flex w-full flex-col gap-1.5 text-sm font-medium">
                <T>API key</T>
                <SecretInput
                  value={apiKey}
                  placeholder={gt`Paste the key`}
                  onChange={(event) => setApiKey(event.currentTarget.value)}
                />
              </label>
            ) : null}
            <div className="flex w-full flex-col gap-2">
              <Button
                type="submit"
                className="w-full"
                disabled={busy || origin === null || (usingKey && apiKey.trim() === "")}
              >
                {usingKey ? <T>Connect</T> : <T>Sign in with the browser</T>}
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="w-full"
                onClick={() => void openInBrowser(RUNELAY_SIGN_UP_URL)}
              >
                <T>Create a runelay account</T>
              </Button>
            </div>
            <div className="flex w-full items-center justify-center gap-6 text-xs">
              <InlineButton type="button" tone="muted" onClick={() => setUsingKey(!usingKey)}>
                {usingKey ? <T>Sign in with the browser</T> : <T>Use an API key</T>}
              </InlineButton>
              {status === "unreachable" ? (
                <InlineButton type="button" tone="muted" onClick={onConnected}>
                  <T>Try again</T>
                </InlineButton>
              ) : null}
              {onSkip === undefined ? null : (
                <InlineButton type="button" tone="muted" onClick={onSkip}>
                  <T>Skip for now</T>
                </InlineButton>
              )}
            </div>
          </form>
        ) : (
          <WaitingForApproval signIn={signIn} onCancel={cancelSignIn} />
        )}
      </div>
    </div>
  );
}

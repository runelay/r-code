import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { RunelaySignInProvider, RunelayStatus } from "@t3tools/contracts/runelay";
import { T, useGT, useMessages } from "gt-react";
import { MailIcon } from "~/components/appIcons";
import { type ReactNode, useRef, useState } from "react";

import { readLocalApi } from "~/localApi";
import { formatEnvironmentQueryError } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { GitHubIcon, GoogleIcon } from "../Icons";
import { RunelayLogo } from "../RunelayMark";
import { Button, InlineButton } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";

const POLL_INTERVAL_MS = 2_000;
const MAX_POLLS = 330;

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
        <T>Sign in to runelay</T>
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {status === "unauthorized" ? (
          <T>Your access expired or was removed. Sign in again to renew it.</T>
        ) : status === "unreachable" ? (
          <T>Sign in again to replace the saved connection.</T>
        ) : status === "disabled" ? (
          <T>runelay is turned off. Sign in again to turn it on.</T>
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
  return (
    <div className="flex w-full flex-col items-center gap-5">
      <RunelayLogo className="size-14" />
      <div className="text-center text-balance">
        <h1 className="text-xl font-semibold">
          <T>Finish in your browser</T>
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          <T>Sign in and connect if the page shows this same code.</T>
        </p>
      </div>
      <p className="w-full rounded-xl bg-foreground/5 py-4 text-center font-mono text-2xl font-semibold tracking-widest tabular-nums select-text">
        {signIn.code}
      </p>
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner className="size-4" />
        <T>Waiting for you to connect</T>
      </p>
      <div className="flex w-full flex-col gap-2">
        <Button
          variant="soft"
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
  intro,
  onSkip,
  onConnected,
}: {
  readonly environmentId: EnvironmentId;
  readonly status: Exclude<RunelayStatus, "connected">;
  readonly intro?: ReactNode;
  readonly onSkip?: (() => void) | undefined;
  readonly onConnected: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const startSignIn = useAtomCommand(serverEnvironment.runelaySignInStart, {
    reportFailure: false,
  });
  const pollSignIn = useAtomCommand(serverEnvironment.runelaySignInPoll, { reportFailure: false });
  const [starting, setStarting] = useState<RunelaySignInProvider | null>(null);
  const [signIn, setSignIn] = useState<SignIn | null>(null);
  const attempt = useRef(0);

  const fail = (description: string) =>
    toastManager.add({ type: "error", title: gt`Couldn't connect runelay`, description });

  const connect = async (provider: RunelaySignInProvider) => {
    const current = ++attempt.current;
    setStarting(provider);
    const started = await startSignIn({ environmentId, input: { provider } });
    if (current !== attempt.current) return;
    setStarting(null);
    if (started._tag === "Failure") {
      fail(formatEnvironmentQueryError(started.cause, m));
      return;
    }
    if (started.value.outcome !== "started") {
      fail(
        started.value.outcome === "busy"
          ? gt`Too many attempts. Wait a minute and try again.`
          : gt`runelay didn't answer. Try again in a moment.`,
      );
      return;
    }
    const { code, verificationUrl } = started.value;
    setSignIn({ code, verificationUrl });
    void openInBrowser(verificationUrl);
    for (let poll = 0; poll < MAX_POLLS; poll += 1) {
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
      if (current !== attempt.current) return;
      const polled = await pollSignIn({ environmentId, input: { code } });
      if (current !== attempt.current) return;
      if (polled._tag === "Failure" || polled.value.outcome === "pending") continue;
      setSignIn(null);
      if (polled.value.outcome === "connected") {
        toastManager.add({ type: "success", title: gt`runelay connected` });
        onConnected();
      } else if (polled.value.outcome === "expired") {
        fail(gt`The sign-in expired. Try again.`);
      } else {
        fail(gt`r/code couldn't save the connection. Try again.`);
      }
      return;
    }
    setSignIn(null);
  };

  const cancelSignIn = () => {
    attempt.current += 1;
    setSignIn(null);
  };

  const markOf = (provider: RunelaySignInProvider, mark: ReactNode) =>
    starting === provider ? <Spinner className="size-4" /> : mark;

  return (
    <div className="flex min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both p-6">
      <div className="m-auto flex w-full max-w-sm flex-col items-center gap-5">
        {signIn === null ? (
          <>
            <RunelayLogo className="size-14" />
            {intro ?? <ConnectIntro status={status} />}
            <div className="flex w-full flex-col gap-2">
              <Button
                variant="soft"
                size="xl"
                className="w-full"
                disabled={starting !== null}
                onClick={() => void connect("google")}
              >
                {markOf("google", <GoogleIcon className="size-4" />)}
                <T>Continue with Google</T>
              </Button>
              <Button
                variant="soft"
                size="xl"
                className="w-full"
                disabled={starting !== null}
                onClick={() => void connect("github")}
              >
                {markOf("github", <GitHubIcon className="size-4" />)}
                <T>Continue with GitHub</T>
              </Button>
              <Button
                variant="soft"
                size="xl"
                className="w-full"
                disabled={starting !== null}
                onClick={() => void connect("email")}
              >
                {markOf("email", <MailIcon className="size-4" />)}
                <T>Continue with email</T>
              </Button>
            </div>
            {status === "unreachable" || onSkip !== undefined ? (
              <div className="flex w-full items-center justify-center gap-6 text-xs">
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
            ) : null}
          </>
        ) : (
          <WaitingForApproval signIn={signIn} onCancel={cancelSignIn} />
        )}
      </div>
    </div>
  );
}

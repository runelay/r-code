import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type {
  EnvironmentId,
  SandboxProjectSendFailure,
  ScopedProjectRef,
} from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { useRef, useState } from "react";
import { create } from "zustand";

import { useOpenProjectCopy } from "../hooks/useOpenProjectCopy";
import { formatBytes } from "../lib/formatBytes";
import { newProjectId } from "../lib/utils";
import { useSandboxCopyStore } from "../sandboxCopyStore";
import { readProject, useProject } from "../state/entities";
import { projectEnvironment } from "../state/projects";
import { serverEnvironment } from "../state/server";
import { readPreparedConnection } from "../state/session";
import { useAtomCommand } from "../state/use-atom-command";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "./ui/dialog";

interface SendProjectRequest {
  readonly projectRef: ScopedProjectRef;
  readonly sandboxId: EnvironmentId;
  readonly sandboxLabel: string;
}

const useRequest = create<{ request: SendProjectRequest | null; session: number }>(() => ({
  request: null,
  session: 0,
}));

export function openSendProjectToSandbox(request: SendProjectRequest) {
  if (readProject(request.projectRef) === null) return;
  useRequest.setState((state) => ({ request, session: state.session + 1 }));
}

const close = () => useRequest.setState({ request: null });

export function SendProjectToSandboxDialogHost() {
  const request = useRequest((state) => state.request);
  const session = useRequest((state) => state.session);
  return request ? <SendProjectToSandboxDialog key={session} request={request} /> : null;
}

function SendProjectToSandboxDialog({ request }: { readonly request: SendProjectRequest }) {
  const gt = useGT();
  const m = useMessages();
  const { projectRef, sandboxId, sandboxLabel } = request;
  const project = useProject(projectRef);
  const openProjectCopy = useOpenProjectCopy();
  const receive = useAtomCommand(serverEnvironment.sandboxProjectReceive, {
    reportFailure: false,
  });
  const send = useAtomCommand(serverEnvironment.sandboxProjectSend, { reportFailure: false });
  const createProject = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const transfer = useRef<AbortController | null>(null);
  const [includeEnvFiles, setIncludeEnvFiles] = useState(false);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState<{ sent: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reasonText = (reason: SandboxProjectSendFailure) => {
    if (reason === "insecure")
      return gt`The sandbox needs an HTTPS address to receive the project.`;
    if (reason === "worktree")
      return gt`This folder is a linked git worktree. Open the main folder of the repository instead.`;
    if (reason === "too-large") return gt`This folder is too large to copy.`;
    if (reason === "unreadable")
      return gt`A file changed or could not be read during the copy. Try again.`;
    return gt`The sandbox stopped answering. Check that it is connected and has free space.`;
  };

  const run = async (signal: AbortSignal): Promise<string | null> => {
    if (project === null) return gt`This project is no longer here.`;
    const failed = gt`Could not send the project.`;
    const slot = await receive(
      { environmentId: sandboxId, input: { name: project.title } },
      { signal },
    );
    const url = readPreparedConnection(sandboxId)?.httpBaseUrl;
    if (slot._tag === "Failure" || slot.value.token === null || url === undefined) return failed;
    const sent = await send(
      {
        environmentId: project.environmentId,
        input: {
          url,
          token: slot.value.token,
          cwd: project.workspaceRoot,
          includeEnvFiles,
          onProgress: (sentBytes, totalBytes) =>
            setProgress({ sent: sentBytes, total: totalBytes }),
        },
      },
      { signal },
    );
    if (sent._tag === "Failure") {
      if (isAtomCommandInterrupted(sent)) return null;
      return thrownErrorMessage(squashAtomCommandFailure(sent), m) ?? failed;
    }
    if (sent.value?.type === "failed") return reasonText(sent.value.reason);
    if (sent.value?.type !== "done") return failed;
    const projectId = newProjectId();
    const { folder } = sent.value;
    const created = await createProject({
      environmentId: sandboxId,
      input: {
        projectId,
        title: project.title,
        workspaceRoot: folder === "" ? slot.value.path : `${slot.value.path}/${folder}`,
        defaultModelSelection: null,
      },
    });
    if (created._tag === "Failure") {
      return thrownErrorMessage(squashAtomCommandFailure(created), m) ?? failed;
    }
    const copy = scopeProjectRef(sandboxId, projectId);
    useSandboxCopyStore.getState().remember(copy, projectRef);
    if (!signal.aborted && useRequest.getState().request === request) {
      close();
      openProjectCopy(projectRef, copy);
    }
    return null;
  };

  const submit = async () => {
    if (sending) return;
    const controller = new AbortController();
    transfer.current = controller;
    setSending(true);
    setError(null);
    setProgress(null);
    const failure = await run(controller.signal);
    if (failure !== null) setError(failure);
    setSending(false);
  };

  const cancel = () => {
    transfer.current?.abort();
    close();
  };

  const ratio = progress && progress.total > 0 ? progress.sent / progress.total : 0;

  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        if (sending && details.reason === "outside-press") details.cancel();
        else cancel();
      }}
    >
      <DialogPopup className="sm:max-w-md">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{gt`Send to ${{ sandbox: sandboxLabel }}`}</DialogTitle>
            <DialogDescription>
              {gt`Copies ${{ project: project?.title ?? "" }} from this computer, with its git history and uncommitted changes. Your folder here stays as it is.`}
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <p className="text-muted-foreground text-sm">
              <T>
                Repositories linked inside the folder go along. node_modules and the other files git
                ignores stay out.
              </T>
            </p>
            <label className="flex cursor-pointer items-start gap-2.5 text-sm has-disabled:cursor-not-allowed">
              <Checkbox
                className="mt-0.5"
                checked={includeEnvFiles}
                disabled={sending}
                onCheckedChange={setIncludeEnvFiles}
              />
              <span className="flex flex-col">
                <T>Send the .env files too</T>
                <span className="text-muted-foreground text-xs">
                  <T>Agents in the sandbox can read the keys in them.</T>
                </span>
              </span>
            </label>
            {sending ? (
              <div className="flex flex-col gap-1.5">
                <div
                  role="progressbar"
                  aria-label={gt`Sending the project`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(ratio * 100)}
                  className="h-1.5 overflow-hidden rounded-full bg-muted"
                >
                  <div
                    className="h-full origin-left rounded-full bg-primary transition-transform duration-500 ease-out rtl:origin-right"
                    style={{ transform: `scaleX(${ratio})` }}
                  />
                </div>
                <span className="text-muted-foreground text-xs tabular-nums">
                  {progress === null
                    ? gt`Gathering the files…`
                    : ratio >= 1
                      ? gt`Finishing in the sandbox…`
                      : gt`${{ sent: formatBytes(progress.sent) }} of ${{ total: formatBytes(progress.total) }}`}
                </span>
              </div>
            ) : null}
            {error ? <p className="text-destructive-foreground text-sm">{error}</p> : null}
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={cancel}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" disabled={project === null || sending}>
              {sending ? gt`Sending…` : gt`Send project`}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

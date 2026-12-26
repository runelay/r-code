import type { AgentMcpServer } from "@t3tools/contracts/agentTools";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { isRunelayPortable, runelayConnectorName } from "@t3tools/contracts/runelay";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { ArrowUpRightIcon, CheckIcon } from "~/components/appIcons";
import { useState } from "react";

import { formatEnvironmentQueryError, useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { RunelayLogo } from "../RunelayMark";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";

export type RunelayServerState = "local" | "ready" | "sending" | "in-runelay";

function endpointOf(url: string): string {
  if (!URL.canParse(url)) return url;
  const { host, pathname } = new URL(url);
  return `${host}${pathname.replace(/\/+$/, "")}`.toLowerCase();
}

function openConnector(workspaceUrl: string | undefined, path: string) {
  if (workspaceUrl) window.open(`${workspaceUrl}${path}`, "_blank", "noopener,noreferrer");
}

export function useRunelayTransfer(environmentId: EnvironmentId, enabled: boolean) {
  const gt = useGT();
  const m = useMessages();
  const connectors = useEnvironmentQuery(
    enabled
      ? serverEnvironment.runelayList({ environmentId, input: { collection: "connectors" } })
      : null,
  );
  const add = useAtomCommand(serverEnvironment.runelayAddConnector, { reportFailure: false });
  const [sending, setSending] = useState<ReadonlySet<string>>(new Set());
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const status = connectors.data?.status;
  const items = connectors.data?.items ?? [];
  const names = new Set(items.map((item) => item.id));
  const endpoints = new Set(
    items.flatMap((item) => (item.url === undefined ? [] : [endpointOf(item.url)])),
  );

  const stateOf = (server: AgentMcpServer): RunelayServerState => {
    if (status !== "connected" || server.transport?.type !== "http") return "local";
    const { url } = server.transport;
    if (!isRunelayPortable(url) || new URL(url).origin === connectors.data?.workspaceUrl) {
      return "local";
    }
    const name = runelayConnectorName(server.name);
    if (names.has(name) || sent.has(name) || endpoints.has(endpointOf(url))) {
      return "in-runelay";
    }
    return sending.has(name) ? "sending" : "ready";
  };

  const send = async (servers: ReadonlyArray<AgentMcpServer>) => {
    const queue = new Map(
      servers.flatMap((server) =>
        server.transport?.type === "http" && stateOf(server) === "ready"
          ? [[runelayConnectorName(server.name), server.transport.url] as const]
          : [],
      ),
    );
    if (queue.size === 0 || sending.size > 0) return;
    setSending(new Set(queue.keys()));
    const done: string[] = [];
    const signIn: string[] = [];
    const failed: string[] = [];
    let reason = "";
    let workspaceUrl = connectors.data?.workspaceUrl;
    for (const [name, url] of queue) {
      const result = await add({ environmentId, input: { name, url } });
      if (result._tag === "Failure") {
        failed.push(name);
        reason = formatEnvironmentQueryError(result.cause, m);
      } else {
        const { outcome, message } = result.value;
        workspaceUrl = result.value.workspaceUrl ?? workspaceUrl;
        if (outcome === "failed") {
          failed.push(name);
          reason = message ?? "";
        } else {
          (outcome === "needs-sign-in" ? signIn : done).push(name);
          setSent((current) => new Set([...current, name]));
        }
      }
      setSending((current) => new Set([...current].filter((other) => other !== name)));
    }
    connectors.refresh();
    if (failed.length > 0) {
      toastManager.add({
        type: "error",
        title: gt`Couldn't bring ${{ servers: failed.join(", ") }} to runelay`,
        ...(reason === "" ? {} : { description: reason }),
      });
    }
    const [firstSignIn] = signIn;
    if (firstSignIn !== undefined) {
      const path =
        signIn.length === 1
          ? `/connectors/${encodeURIComponent(firstSignIn)}`
          : "/connectors/reconnect";
      const id = toastManager.add({
        type: "info",
        title: gt`${{ servers: signIn.join(", ") }} now in runelay`,
        description: gt`Sign in there once to finish.`,
        actionProps: {
          children: gt({ context: "verb, opens the sign-in page" })`Sign in`,
          onClick: () => {
            toastManager.close(id);
            openConnector(workspaceUrl, path);
          },
        },
      });
    } else if (done.length > 0) {
      toastManager.add({
        type: "success",
        title: gt`${{ servers: done.join(", ") }} now in runelay`,
      });
    }
  };

  return { status, busy: sending.size > 0, stateOf, send };
}

export type RunelayTransfer = ReturnType<typeof useRunelayTransfer>;

export function RunelayServerAction({
  server,
  state,
  busy,
  onSend,
}: {
  readonly server: AgentMcpServer;
  readonly state: Exclude<RunelayServerState, "local">;
  readonly busy: boolean;
  readonly onSend: () => void;
}) {
  const gt = useGT();
  if (state === "in-runelay") {
    return (
      <span className="inline-flex items-center gap-1 text-xs leading-5 text-muted-foreground">
        <CheckIcon aria-hidden className="size-3.5 shrink-0" />
        <T>In runelay</T>
      </span>
    );
  }
  return (
    <Button
      size="sm"
      variant="outline"
      aria-label={gt`Bring ${{ server: server.name }} to runelay`}
      disabled={busy}
      onClick={onSend}
    >
      {state === "sending" ? <Spinner size="sm" /> : <RunelayLogo className="size-4" />}
      <T>Bring to runelay</T>
    </Button>
  );
}

export function RunelayToolsCallout({
  environmentId,
  transfer,
}: {
  readonly environmentId: EnvironmentId;
  readonly transfer: RunelayTransfer;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const query = useEnvironmentQuery(
    serverEnvironment.agentMcpServers({ environmentId, input: {} }),
    useMessages(),
  );
  const { status, busy, stateOf, send } = transfer;
  if (status === undefined || query.data === null) return null;
  const connected = status === "connected";
  const waiting = query.data.servers.filter((server) => stateOf(server) === "ready");
  const count = new Set(waiting.map((server) => runelayConnectorName(server.name))).size;
  const bringing = connected && (count > 0 || busy);
  return (
    <section className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl bg-(--composer-input-surface) p-4">
      <RunelayLogo className="size-10" />
      <div className="min-w-0 flex-1 basis-64">
        <h2 className="text-sm font-semibold text-foreground">
          {!connected
            ? gt`Connect runelay to share your tools`
            : bringing
              ? gt`Bring your tools to runelay`
              : gt`Your tools are in runelay`}
        </h2>
        <p className="mt-0.5 text-xs text-pretty text-muted-foreground">
          {bringing
            ? gt`Sign in once and every agent, on any device, uses the same account.`
            : connected
              ? gt`Every agent, on any device, uses the same accounts.`
              : gt`Memories, skills and accounts in one place, for every agent.`}
        </p>
      </div>
      {bringing ? (
        <Button size="sm" disabled={busy} onClick={() => void send(waiting)}>
          {busy ? <Spinner size="sm" /> : null}
          {busy ? gt`Bringing…` : gt`Bring all (${{ count }})`}
        </Button>
      ) : (
        <Button
          size="sm"
          variant={connected ? "outline" : "default"}
          onClick={() => void navigate({ to: "/runelay" })}
        >
          {connected ? gt`Open runelay` : gt`Connect runelay`}
          {connected ? <ArrowUpRightIcon aria-hidden /> : null}
        </Button>
      )}
    </section>
  );
}

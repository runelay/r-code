import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  DesktopGuaraVm,
  DesktopGuaraVmAction,
  DesktopGuaraVmSize,
  DesktopSshEnvironmentTarget,
} from "@t3tools/contracts/ipc";
import {
  CheckIcon,
  CloudIcon,
  CopyIcon,
  PlayIcon,
  PlusIcon,
  SquareIcon,
  Trash2Icon,
  XIcon,
} from "../appIcons";
import { msg, T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { requestConfirmDialog } from "~/confirmDialog";
import { environmentCatalog } from "~/connection/catalog";
import type { EnvironmentPresentation } from "~/state/environments";
import {
  copyProviderAccountsToGuaraVm,
  guaraApiKeySavedAtom,
  guaraErrorMessage,
  guaraVmAtom,
  guaraVmPortOf,
  nameGuaraEnvironment,
  waitForGuaraEnvironmentConnected,
  providerAccountsToCopy,
  type GuaraAccountProgress,
} from "~/state/guaraVm";
import { useEnvironmentQuery } from "~/state/query";
import { cn } from "~/lib/utils";
import { useAtomCommand } from "../../state/use-atom-command";
import { Spinner } from "../ui/spinner";
import { Alert, AlertDescription } from "../ui/alert";
import { Button, InlineButton } from "../ui/button";
import { Input } from "../ui/input";
import { MenuItem, MenuSeparator } from "../ui/menu";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { stackedThreadToast, toastManager } from "../ui/toast";

const GUARA_API_KEYS_URL = "https://app.guara.run/api-keys";

const SIZE_OPTIONS: ReadonlyArray<{ readonly size: DesktopGuaraVmSize; readonly detail: string }> =
  [
    { size: "small", detail: msg("2 vCPU · 4 GiB · R$0.054/h") },
    { size: "default", detail: msg("4 vCPU · 8 GiB · R$0.108/h") },
    { size: "large", detail: msg("8 vCPU · 16 GiB · R$0.216/h") },
  ];

const SIZE_LABELS: Record<DesktopGuaraVmSize, string> = {
  small: msg("Small"),
  default: msg("Default"),
  large: msg("Large"),
};

const AUTO_STOP_OPTIONS: ReadonlyArray<{ readonly value: string; readonly label: string }> = [
  { value: "never", label: msg("Never") },
  { value: "60", label: msg("After 1 hour idle") },
  { value: "240", label: msg("After 4 hours idle") },
  { value: "1440", label: msg("After 24 hours idle") },
];

const VM_STATUS_LABELS: Record<string, string> = {
  provisioning: msg("VM provisioning"),
  running: msg("VM running"),
  stopping: msg("VM stopping"),
  stopped: msg("VM stopped"),
  starting: msg("VM starting"),
  deleting: msg("VM deleting"),
  deleted: msg("VM deleted"),
  failed: msg("VM failed"),
};

type GuaraStep = "create" | "boot" | "trust" | "connect" | "accounts";

const GUARA_STEPS: ReadonlyArray<GuaraStep> = ["create", "boot", "trust", "connect", "accounts"];
const GUARA_POLL_INTERVAL_MS = 3000;
const GUARA_SETTLE_MAX_POLLS = 100;
const GUARA_STABLE_STATUSES = new Set(["running", "stopped", "failed", "deleted"]);

interface GuaraRun {
  readonly step: GuaraStep;
  readonly vm: DesktopGuaraVm | null;
  readonly target: DesktopSshEnvironmentTarget | null;
  readonly environmentId: EnvironmentId | null;
  readonly accountProgress: GuaraAccountProgress | null;
  readonly startedAt: number;
  readonly elapsedSeconds: number;
  readonly failed: boolean;
  readonly error: string | null;
}

const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, milliseconds);
  });

export function guaraVmPort(environment: EnvironmentPresentation): number | null {
  return guaraVmPortOf(environment.entry);
}

export function GuaraVmForm({
  busy,
  error,
  onBusyChange,
  onErrorChange,
  onConnect,
  onReady,
}: {
  readonly busy: boolean;
  readonly error: string | null;
  readonly onBusyChange: (busy: boolean) => void;
  readonly onErrorChange: (error: string | null) => void;
  readonly onConnect: (target: DesktopSshEnvironmentTarget) => Promise<EnvironmentId | null>;
  readonly onReady: (environmentId: EnvironmentId) => void;
}) {
  const m = useMessages();
  const gt = useGT();
  const apiKeyQuery = useEnvironmentQuery(guaraApiKeySavedAtom, m);
  const [editingApiKey, setEditingApiKey] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [size, setSize] = useState<DesktopGuaraVmSize>("default");
  const [name, setName] = useState("");
  const [autoStop, setAutoStop] = useState("240");
  const [run, setRun] = useState<GuaraRun | null>(null);
  const showApiKeyField = apiKeyQuery.data === false || editingApiKey;

  const execute = async (from: GuaraRun) => {
    const bridge = window.desktopBridge;
    if (!bridge) return;
    let current: GuaraRun = { ...from, failed: false, error: null };
    const advance = (patch: Partial<GuaraRun>) => {
      current = { ...current, ...patch };
      setRun(current);
    };
    const fail = (message: string | null) => {
      advance({ failed: true, error: message });
      onBusyChange(false);
      if (message !== null) {
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Could not set up the guara.run VM`,
            description: message,
          }),
        );
      }
    };
    advance({});
    onErrorChange(null);
    onBusyChange(true);
    try {
      if (current.step === "create") {
        if (showApiKeyField) {
          await bridge.setGuaraApiKey(apiKey.trim());
          setApiKey("");
          setEditingApiKey(false);
          apiKeyQuery.refresh();
        }
        const vm = await bridge.createGuaraVm({
          size,
          name: name.trim().length === 0 ? null : name.trim(),
          autoStopMinutes: autoStop === "never" ? null : Number(autoStop),
        });
        advance({ step: "boot", vm });
      }
      while (current.step === "boot" && current.vm !== null) {
        const vm = current.vm;
        if (vm.status === "running") {
          advance({ step: "trust" });
          break;
        }
        if (vm.status !== "provisioning" && vm.status !== "starting") {
          fail(vm.failureReason ?? gt`The VM is ${{ status: vm.status }}.`);
          return;
        }
        await wait(GUARA_POLL_INTERVAL_MS);
        advance({
          vm: await bridge.getGuaraVmById(vm.id),
          elapsedSeconds: Math.round((Date.now() - current.startedAt) / 1000),
        });
      }
      if (current.step === "trust" && current.vm !== null) {
        advance({ step: "connect", target: await bridge.prepareGuaraVm(current.vm.id) });
      }
    } catch (cause) {
      fail(guaraErrorMessage(cause));
      return;
    }
    if (current.step === "connect" && current.target !== null) {
      const environmentId = await onConnect(current.target);
      if (environmentId === null) {
        fail(null);
        return;
      }
      advance({ step: "accounts", environmentId });
    }
    if (current.step !== "accounts" || current.environmentId === null) return;
    try {
      await waitForGuaraEnvironmentConnected(current.environmentId);
      if (current.vm !== null) await nameGuaraEnvironment(current.environmentId, current.vm.name);
      await copyProviderAccountsToGuaraVm(current.environmentId, (accountProgress) =>
        advance({ accountProgress }),
      );
    } catch (cause) {
      fail(guaraErrorMessage(cause));
      return;
    }
    onBusyChange(false);
    setRun(null);
    onReady(current.environmentId);
  };

  const handleCreate = () => {
    onErrorChange(null);
    if (showApiKeyField && apiKey.trim().length === 0) {
      onErrorChange(gt`Enter your guara.run API key.`);
      return;
    }
    void execute({
      step: "create",
      vm: null,
      target: null,
      environmentId: null,
      accountProgress: null,
      startedAt: Date.now(),
      elapsedSeconds: 0,
      failed: false,
      error: null,
    });
  };

  const deleteFailedVm = async (vmId: string) => {
    try {
      await window.desktopBridge?.runGuaraVmAction({ id: vmId }, "delete");
    } catch (cause) {
      onErrorChange(guaraErrorMessage(cause));
      return;
    }
    setRun(null);
  };

  if (run !== null) {
    const activeIndex = GUARA_STEPS.indexOf(run.step);
    const statusLabel = run.vm ? VM_STATUS_LABELS[run.vm.status] : undefined;
    const stepTitles: Record<GuaraStep, string> = {
      create: run.vm
        ? gt`Creating VM ${{ name: run.vm.name }} on guara.run`
        : gt`Creating VM on guara.run`,
      boot: gt`Waiting for the VM to boot`,
      trust: gt`Trusting the SSH host key`,
      connect: gt`Installing r/code on the VM and connecting`,
      accounts: gt`Copying your accounts (${{ count: providerAccountsToCopy().length }})`,
    };
    const stepDetails: Record<GuaraStep, string | null> = {
      create: null,
      boot:
        run.vm && activeIndex >= 1
          ? gt`${{ status: statusLabel ? m(statusLabel) : run.vm.status }} · ${{ seconds: run.elapsedSeconds }} s`
          : null,
      trust: null,
      connect:
        activeIndex === 3 && !run.failed
          ? gt`The first install can take a couple of minutes.`
          : null,
      accounts:
        activeIndex === 4 && !run.failed && run.accountProgress !== null
          ? {
              installClaude: gt`Installing Claude…`,
              installCodex: gt`Installing Codex…`,
              copy: gt`Copying logins…`,
            }[run.accountProgress]
          : null,
    };
    const failedVmId = run.failed && run.environmentId === null ? (run.vm?.id ?? null) : null;
    const connectedEnvironmentId = run.environmentId;
    const failureMessage = run.error ?? error;
    return (
      <div className="space-y-3">
        <ol className="space-y-2.5">
          {GUARA_STEPS.map((step, index) => {
            const state =
              index < activeIndex
                ? "done"
                : index > activeIndex
                  ? "pending"
                  : run.failed
                    ? "failed"
                    : "active";
            const detail = stepDetails[step];
            return (
              <li key={step} className="flex items-start gap-2.5">
                <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
                  {state === "done" ? (
                    <CheckIcon aria-hidden className="size-3.5 text-success-foreground" />
                  ) : state === "active" ? (
                    <Spinner size="sm" tone="muted" />
                  ) : state === "failed" ? (
                    <XIcon aria-hidden className="size-3.5 text-destructive-foreground" />
                  ) : (
                    <span aria-hidden className="size-1.5 rounded-full bg-muted-foreground/40" />
                  )}
                </span>
                <span className="min-w-0">
                  <span
                    className={cn(
                      "block text-sm",
                      state === "pending" ? "text-muted-foreground" : "text-foreground",
                    )}
                  >
                    {stepTitles[step]}
                  </span>
                  {detail ? (
                    <span className="block text-xs text-muted-foreground tabular-nums">
                      {detail}
                    </span>
                  ) : null}
                  {state === "failed" && failureMessage ? (
                    <span className="block text-xs text-destructive-foreground">
                      {failureMessage}
                    </span>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ol>
        {run.failed ? (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => void execute(run)}>
              <T>Retry</T>
            </Button>
            {connectedEnvironmentId !== null ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  onBusyChange(false);
                  setRun(null);
                  onReady(connectedEnvironmentId);
                }}
              >
                <T>Skip</T>
              </Button>
            ) : failedVmId !== null ? (
              <Button size="sm" variant="ghost" onClick={() => void deleteFailedVm(failedVmId)}>
                <T>Delete VM</T>
              </Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setRun(null)}>
                <T>Back</T>
              </Button>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            <T>Closing doesn't cancel: the VM stays in Settings → Connections.</T>
          </p>
        )}
      </div>
    );
  }

  const selectedSize = SIZE_OPTIONS.find((option) => option.size === size) ?? SIZE_OPTIONS[1]!;
  const selectedAutoStop =
    AUTO_STOP_OPTIONS.find((option) => option.value === autoStop) ?? AUTO_STOP_OPTIONS[2]!;

  return (
    <div className="space-y-3">
      {showApiKeyField ? (
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-foreground">
            <T>guara.run API key</T>
          </span>
          <Input
            type="password"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder="gk_live_…"
            disabled={busy}
            spellCheck={false}
            autoComplete="off"
          />
          <span className="mt-1 block text-2xs text-muted-foreground">
            <T>
              Create one at{" "}
              <InlineButton
                type="button"
                onClick={() => void window.desktopBridge?.openExternal(GUARA_API_KEYS_URL)}
              >
                app.guara.run/api-keys
              </InlineButton>
            </T>
          </span>
        </label>
      ) : apiKeyQuery.data === true ? (
        <p className="text-xs text-muted-foreground">
          <T>Using your saved guara.run API key.</T>{" "}
          <InlineButton type="button" disabled={busy} onClick={() => setEditingApiKey(true)}>
            <T>Change key</T>
          </InlineButton>
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-foreground">
            <T>Size</T>
          </span>
          <Select
            value={size}
            disabled={busy}
            onValueChange={(value) => {
              if (value !== null) setSize(value);
            }}
          >
            <SelectTrigger aria-label={gt`VM size`} className="w-full">
              <SelectValue>
                {m(SIZE_LABELS[selectedSize.size])} · {m(selectedSize.detail)}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {SIZE_OPTIONS.map((option) => (
                <SelectItem
                  key={option.size}
                  value={option.size}
                  label={`${m(SIZE_LABELS[option.size])} · ${m(option.detail)}`}
                >
                  {m(SIZE_LABELS[option.size])} · {m(option.detail)}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-foreground">
            <T>Auto-stop</T>
          </span>
          <Select
            value={autoStop}
            disabled={busy}
            onValueChange={(value) => {
              if (value !== null) setAutoStop(value);
            }}
          >
            <SelectTrigger aria-label={gt`Auto-stop`} className="w-full">
              <SelectValue>{m(selectedAutoStop.label)}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {AUTO_STOP_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value} label={m(option.label)}>
                  {m(option.label)}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </label>
      </div>
      <label className="block">
        <span className="mb-1.5 block text-xs font-medium text-foreground">
          <T>Name (optional)</T>
        </span>
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="my-devbox"
          disabled={busy}
          spellCheck={false}
        />
      </label>
      {error ? (
        <Alert variant="error">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <Button variant="outline" className="w-full" disabled={busy} onClick={handleCreate}>
        <PlusIcon className="size-3.5" />
        <T>Create VM</T>
      </Button>
    </div>
  );
}

export function GuaraVmStatus({ port }: { readonly port: number }) {
  const m = useMessages();
  const vm = useEnvironmentQuery(guaraVmAtom(port), m).data;
  if (!vm) return null;
  const label = VM_STATUS_LABELS[vm.status];
  return (
    <>
      <span aria-hidden className="shrink-0">
        ·
      </span>
      <span className="shrink-0">{label ? m(label) : vm.status}</span>
    </>
  );
}

export function GuaraVmMenuItems({
  port,
  environment,
  onSetEnabled,
}: {
  readonly port: number;
  readonly environment: EnvironmentPresentation;
  readonly onSetEnabled: (environmentId: EnvironmentId, enabled: boolean) => void;
}) {
  const m = useMessages();
  const gt = useGT();
  const vmQuery = useEnvironmentQuery(guaraVmAtom(port), m);
  const removeEnvironment = useAtomCommand(environmentCatalog.remove);
  const vm = vmQuery.data;

  const run = async (action: DesktopGuaraVmAction) => {
    const bridge = window.desktopBridge;
    if (!bridge) return;
    if (action === "delete") {
      const confirmed = await requestConfirmDialog(
        gt`Delete the guara.run VM behind ${{ environment: environment.label }}?
Its disk and everything on it are destroyed, and the environment is removed from this device.`,
        { variant: "destructive" },
      );
      if (confirmed !== true) return;
    }
    if (action === "stop") onSetEnabled(environment.environmentId, false);
    try {
      await bridge.runGuaraVmAction({ port }, action);
    } catch (cause) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`guara.run VM action failed`,
          description: guaraErrorMessage(cause),
        }),
      );
      return;
    }
    if (action === "start") onSetEnabled(environment.environmentId, true);
    if (action === "delete") {
      await removeEnvironment(environment.environmentId);
      return;
    }
    vmQuery.refresh();
    for (let poll = 0; poll < GUARA_SETTLE_MAX_POLLS; poll++) {
      await wait(GUARA_POLL_INTERVAL_MS);
      const current = await bridge.getGuaraVm(port).catch(() => undefined);
      vmQuery.refresh();
      if (
        current === null ||
        (current !== undefined && GUARA_STABLE_STATUSES.has(current.status))
      ) {
        return;
      }
    }
  };

  const copyAccounts = async () => {
    try {
      const count = await copyProviderAccountsToGuaraVm(environment.environmentId);
      toastManager.add({
        type: "success",
        title: gt`Copied ${{ count }} accounts to ${{ environment: environment.label }}`,
      });
    } catch (cause) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not copy your accounts`,
          description: guaraErrorMessage(cause),
        }),
      );
    }
  };

  const canStart = vm?.status === "stopped";
  const canStop =
    vm?.status === "running" || vm?.status === "starting" || vm?.status === "provisioning";

  return (
    <>
      <MenuSeparator />
      {vmQuery.error ? (
        <MenuItem disabled>
          <CloudIcon />
          {vmQuery.error}
        </MenuItem>
      ) : null}
      {canStart ? (
        <MenuItem onClick={() => void run("start")}>
          <PlayIcon />
          <T>Start VM</T>
        </MenuItem>
      ) : null}
      {canStop ? (
        <MenuItem onClick={() => void run("stop")}>
          <SquareIcon />
          <T>Stop VM</T>
        </MenuItem>
      ) : null}
      {vm?.status === "running" ? (
        <MenuItem onClick={() => void copyAccounts()}>
          <CopyIcon />
          <T>Copy accounts from this Mac</T>
        </MenuItem>
      ) : null}
      <MenuItem variant="destructive" onClick={() => void run("delete")}>
        <Trash2Icon />
        <T>Delete VM…</T>
      </MenuItem>
    </>
  );
}

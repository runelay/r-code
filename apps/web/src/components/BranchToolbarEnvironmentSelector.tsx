import { ComposerSelectControl } from "./chat/ComposerControl";
import { ComposerContextLabel } from "./ComposerContextLabel";
import { useAtomValue } from "@effect/atom-react";
import { isMacPlatform } from "~/lib/utils";
import { shortcutLabelForCommand } from "../keybindings";
import { primaryServerKeybindingsAtom } from "../state/server";
import type { EnvironmentId } from "@t3tools/contracts";
import { BoxIcon, PlusIcon, ScaleIcon } from "lucide-react";
import { Fragment, memo, useState } from "react";
import { T, useGT, useMessages } from "gt-react";

import {
  handleHighlightedPinKeyDown,
  isPinnedSectionBoundary,
  useSetEnvironmentPinned,
} from "../hooks/useEnvironmentPin";
import { useOrderWhileOpen } from "../hooks/useOrderWhileOpen";
import { ADD_TO_MACHINE_LABEL_CLASS, type EnvironmentOption } from "./BranchToolbar.logic";
import { ENVIRONMENT_MACHINE_KIND_LABELS, EnvironmentMachineIcon } from "./EnvironmentMachineIcon";
import type { AddProjectTarget } from "../hooks/useAddProjectTargets";
import { ProjectPinButton } from "./ProjectPinButton";
import { useComposerMenuProps } from "./chat/composerEventScope";
import {
  Select,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectPopup,
  SelectSeparator,
  SelectValue,
} from "./ui/select";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { textDirection } from "~/textDirection";

interface BranchToolbarEnvironmentSelectorProps {
  autoEnvironmentLabel?: string | undefined;
  onAutoEnvironment?: (() => void) | undefined;
  envLocked: boolean;
  environmentId: EnvironmentId;
  availableEnvironments: readonly EnvironmentOption[];
  onEnvironmentChange?: (environmentId: EnvironmentId) => void;
  sandboxTargets?: readonly AddProjectTarget[];
  offersOtherMachines?: boolean;
  onAddToMachine?: ((environmentId: EnvironmentId | null) => void) | undefined;
  onConnectSandbox?: (() => void) | undefined;
}

// Action values cannot collide with server-minted environment IDs.
const AUTO_VALUE = "action:auto";
const ADD_MACHINE_VALUE = "action:add-machine";
const CONNECT_SANDBOX_VALUE = "action:connect-sandbox";
const SANDBOX_TARGET_PREFIX = "action:sandbox:";
const EMPTY_SANDBOX_TARGETS: readonly AddProjectTarget[] = [];
const environmentValue = (id: EnvironmentId) => `env:${id}`;

export const BranchToolbarEnvironmentSelector = memo(function BranchToolbarEnvironmentSelector({
  autoEnvironmentLabel,
  onAutoEnvironment,
  envLocked,
  environmentId,
  availableEnvironments,
  onEnvironmentChange,
  sandboxTargets = EMPTY_SANDBOX_TARGETS,
  offersOtherMachines = true,
  onAddToMachine,
  onConnectSandbox,
}: BranchToolbarEnvironmentSelectorProps) {
  const gt = useGT();
  const m = useMessages();
  const [open, setOpen] = useState(false);
  const setEnvironmentPinned = useSetEnvironmentPinned();
  const composerFloatingLayerProps = useComposerMenuProps();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const shortcutLabel = shortcutLabelForCommand(keybindings, "composer.host");
  const pinShortcutLabel = shortcutLabelForCommand(keybindings, "thread.pin");
  const orderedEnvironments = useOrderWhileOpen(
    availableEnvironments,
    (env) => env.environmentId,
    open,
  );
  const activeEnvironment =
    availableEnvironments.find((env) => env.environmentId === environmentId) ?? null;

  const shortLabel = (env: EnvironmentOption) => {
    if (env.machine === "sandbox") return gt`Sandbox · ${{ machine: env.label }}`;
    if (!env.isPrimary || window.desktopBridge === undefined) return env.label;
    return isMacPlatform(navigator.platform) ? gt`On this Mac` : gt`On this computer`;
  };
  const activeLabel = activeEnvironment === null ? undefined : shortLabel(activeEnvironment);

  const environmentItems = [
    ...(onAutoEnvironment
      ? [{ value: AUTO_VALUE, label: autoEnvironmentLabel ?? gt`Auto balance` }]
      : []),
    ...orderedEnvironments.map((env) => ({
      value: environmentValue(env.environmentId),
      label: shortLabel(env),
    })),
    ...sandboxTargets.map((target) => ({
      value: `${SANDBOX_TARGET_PREFIX}${target.environmentId}`,
      label: target.label,
    })),
    ...(onConnectSandbox ? [{ value: CONNECT_SANDBOX_VALUE, label: gt`Connect a sandbox` }] : []),
    ...(onAddToMachine && offersOtherMachines
      ? [{ value: ADD_MACHINE_VALUE, label: gt`Add to another machine` }]
      : []),
  ];

  // Match the xs control's height and padding: the composer strip has no min-height,
  // and its glass seam assumes that height even when this label is the only control.
  if (
    envLocked ||
    (onEnvironmentChange === undefined &&
      onAddToMachine === undefined &&
      onConnectSandbox === undefined)
  ) {
    const lockedRow = (
      <span
        className="inline-flex h-7 min-w-0 max-w-full items-center gap-1.5 border border-transparent px-1.75 font-normal text-muted-foreground/70 text-sm sm:h-6 sm:text-xs"
        data-composer-context-control
      >
        <EnvironmentMachineIcon
          kind={activeEnvironment?.machine ?? "server"}
          className="size-3 shrink-0"
        />
        <ComposerContextLabel>
          <span dir={activeLabel ? textDirection(activeLabel) : undefined}>
            {activeLabel ?? gt`Run on`}
          </span>
        </ComposerContextLabel>
      </span>
    );
    return (
      <SharedTooltipTrigger render={lockedRow} label={activeEnvironment?.label ?? gt`Run on`} />
    );
  }

  const triggerLabel = autoEnvironmentLabel ?? activeLabel;
  return (
    <Select
      modal={false}
      open={open}
      onOpenChange={setOpen}
      value={autoEnvironmentLabel ? AUTO_VALUE : environmentValue(environmentId)}
      onValueChange={(value) => {
        if (value === ADD_MACHINE_VALUE) {
          onAddToMachine?.(null);
        } else if (value === CONNECT_SANDBOX_VALUE) {
          onConnectSandbox?.();
        } else if (value?.startsWith(SANDBOX_TARGET_PREFIX)) {
          onAddToMachine?.(value.slice(SANDBOX_TARGET_PREFIX.length) as EnvironmentId);
        } else if (value === AUTO_VALUE) {
          onAutoEnvironment?.();
        } else if (value?.startsWith("env:")) {
          onEnvironmentChange?.(value.slice(4) as EnvironmentId);
        }
      }}
      items={environmentItems}
    >
      <SharedTooltipTrigger
        render={
          <ComposerSelectControl
            size="xs"
            className="min-w-0 max-w-full"
            aria-label={gt`Run on`}
            data-composer-shortcut="composer.host"
            data-composer-context-control
          />
        }
        label={
          <>
            {autoEnvironmentLabel ?? activeEnvironment?.label ?? gt`Run on`}
            {shortcutLabel ? ` · ${shortcutLabel}` : null}
          </>
        }
      >
        {autoEnvironmentLabel ? (
          <ScaleIcon className="size-3 shrink-0" aria-hidden="true" />
        ) : (
          <EnvironmentMachineIcon
            kind={activeEnvironment?.machine ?? "server"}
            className="size-3 shrink-0"
          />
        )}
        <ComposerContextLabel>
          <span dir={triggerLabel ? textDirection(triggerLabel) : undefined}>
            <SelectValue />
          </span>
        </ComposerContextLabel>
      </SharedTooltipTrigger>
      <SelectPopup
        alignItemWithTrigger={false}
        onKeyDown={(event) =>
          handleHighlightedPinKeyDown(
            event,
            keybindings,
            orderedEnvironments,
            (env) => env.environmentId,
            (env) => setEnvironmentPinned(env.environmentId, !env.pinned),
          )
        }
        {...composerFloatingLayerProps}
      >
        <SelectGroup>
          <SelectGroupLabel>
            <T>Run on</T>
          </SelectGroupLabel>
          {onAutoEnvironment && (
            <SelectItem
              value={AUTO_VALUE}
              onClick={() => {
                if (autoEnvironmentLabel) onAutoEnvironment?.();
              }}
            >
              <span className="inline-flex items-center gap-1.5">
                <ScaleIcon className="size-3" aria-hidden="true" />
                {autoEnvironmentLabel ?? gt`Auto balance`}
              </span>
            </SelectItem>
          )}
          {orderedEnvironments.map((env, index) => {
            const showPinnedBreak = isPinnedSectionBoundary(
              orderedEnvironments,
              index,
              (candidate) => candidate.pinned === true,
            );
            return (
              <Fragment key={env.environmentId}>
                {showPinnedBreak ? <SelectSeparator /> : null}
                <SelectItem
                  value={environmentValue(env.environmentId)}
                  data-pin-item-id={env.environmentId}
                  disabled={
                    onEnvironmentChange === undefined && env.environmentId !== environmentId
                  }
                >
                  <span className="flex w-full min-w-0 items-center gap-2.5 py-0.5">
                    <EnvironmentMachineIcon kind={env.machine} className="size-4 shrink-0" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate" dir={textDirection(env.label)}>
                        {env.label}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">
                        {env.machine === "sandbox"
                          ? gt`Isolated sandbox`
                          : env.isPrimary
                            ? gt`Runs directly on this computer`
                            : m(ENVIRONMENT_MACHINE_KIND_LABELS[env.machine])}
                      </span>
                    </span>
                    <ProjectPinButton
                      name={env.label}
                      pinned={env.pinned === true}
                      shortcutLabel={pinShortcutLabel}
                      onToggle={() => setEnvironmentPinned(env.environmentId, !env.pinned)}
                    />
                  </span>
                </SelectItem>
              </Fragment>
            );
          })}
          {sandboxTargets.map((target) => (
            <SelectItem
              key={target.environmentId}
              value={`${SANDBOX_TARGET_PREFIX}${target.environmentId}`}
            >
              <span className="flex min-w-0 items-center gap-2.5 py-0.5">
                <BoxIcon aria-hidden="true" className="size-4 shrink-0" />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate" dir={textDirection(target.label)}>
                    {target.label}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    <T>Add this project to the sandbox</T>
                  </span>
                </span>
              </span>
            </SelectItem>
          ))}
          {onConnectSandbox ? (
            <SelectItem value={CONNECT_SANDBOX_VALUE}>
              <span className="flex min-w-0 items-center gap-2.5 py-0.5">
                <BoxIcon aria-hidden="true" className="size-4 shrink-0" />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate">
                    <T>Connect a sandbox</T>
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    <T>Run agents isolated, on a machine of yours</T>
                  </span>
                </span>
              </span>
            </SelectItem>
          ) : null}
          {onAddToMachine && offersOtherMachines ? (
            <SelectItem value={ADD_MACHINE_VALUE}>
              <span className={ADD_TO_MACHINE_LABEL_CLASS}>
                <PlusIcon aria-hidden="true" className="size-3" />
                <T>Add to another machine</T>
              </span>
            </SelectItem>
          ) : null}
        </SelectGroup>
      </SelectPopup>
    </Select>
  );
});

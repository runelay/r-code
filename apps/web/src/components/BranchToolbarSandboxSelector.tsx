import type { EnvironmentId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { BoxIcon, CheckIcon, PlusIcon } from "lucide-react";
import { memo } from "react";

import type { SandboxOption } from "../hooks/useSandboxOptions";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { ComposerSelectControl } from "./chat/ComposerControl";
import { useComposerMenuProps } from "./chat/composerEventScope";
import { ComposerContextLabel } from "./ComposerContextLabel";
import { ADD_TO_MACHINE_LABEL_CLASS } from "./BranchToolbar.logic";
import {
  Select,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectPopup,
  SelectValue,
} from "./ui/select";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

const OFF_VALUE = "action:off";
const CREATE_VALUE = "action:create";
const sandboxValue = (id: EnvironmentId) => `sandbox:${id}`;

interface BranchToolbarSandboxSelectorProps {
  readonly environmentId: EnvironmentId;
  readonly locked: boolean;
  readonly options: readonly SandboxOption[];
  readonly onTurnOff: () => void;
  readonly onSelect: (option: SandboxOption) => void;
  readonly onCreate: () => void;
}

export const BranchToolbarSandboxSelector = memo(function BranchToolbarSandboxSelector({
  environmentId,
  locked,
  options,
  onTurnOff,
  onSelect,
  onCreate,
}: BranchToolbarSandboxSelectorProps) {
  const gt = useGT();
  const composerFloatingLayerProps = useComposerMenuProps();
  const active = options.find((option) => option.environmentId === environmentId);

  const sizeText = ({ size }: SandboxOption) =>
    size === null ? null : gt`${{ cpus: size.cpus }} vCPU · ${{ memory: size.memoryMb / 1024 }} GB`;
  const detail = (option: SandboxOption) => {
    const size = sizeText(option);
    const note =
      option.state === "offline"
        ? gt`Not connected`
        : option.state === "needs-copy" || option.state === "needs-clone"
          ? gt`Sends this project there first`
          : option.state === "unavailable"
            ? gt`Cannot receive this project`
            : size === null
              ? gt`Isolated sandbox`
              : null;
    return [size, note].filter((text) => text !== null).join(" · ");
  };
  const triggerText = active
    ? [active.label, sizeText(active)].filter((text) => text !== null).join(" · ")
    : gt`Sandbox off`;

  if (locked) {
    return active ? (
      <SharedTooltipTrigger
        render={
          <span
            className="inline-flex h-7 min-w-0 max-w-full items-center gap-1.5 border border-transparent px-1.75 font-normal text-muted-foreground/70 text-sm sm:h-6 sm:text-xs"
            data-composer-context-control
          >
            <BoxIcon aria-hidden="true" className="size-3 shrink-0" />
            <ComposerContextLabel>
              <span dir={textDirection(triggerText)}>{triggerText}</span>
            </ComposerContextLabel>
          </span>
        }
        label={gt`Runs isolated in this sandbox`}
      />
    ) : null;
  }

  return (
    <Select
      modal={false}
      value={active ? sandboxValue(active.environmentId) : OFF_VALUE}
      onValueChange={(value) => {
        if (value === CREATE_VALUE) onCreate();
        else if (value === OFF_VALUE) onTurnOff();
        else {
          const option = options.find((entry) => sandboxValue(entry.environmentId) === value);
          if (option) onSelect(option);
        }
      }}
      items={[
        { value: OFF_VALUE, label: gt`Sandbox off` },
        ...options.map((option) => ({
          value: sandboxValue(option.environmentId),
          label: triggerText,
        })),
        { value: CREATE_VALUE, label: gt`Create a sandbox` },
      ]}
    >
      <SharedTooltipTrigger
        render={
          <ComposerSelectControl
            size="xs"
            className="min-w-0 max-w-full"
            aria-label={gt`Sandbox`}
            data-composer-context-control
          />
        }
        label={active ? gt`Runs isolated in this sandbox` : gt`Choose a sandbox to run in`}
      >
        <BoxIcon aria-hidden="true" className="size-3 shrink-0" />
        <ComposerContextLabel>
          <span dir={textDirection(triggerText)}>
            <SelectValue />
          </span>
        </ComposerContextLabel>
      </SharedTooltipTrigger>
      <SelectPopup alignItemWithTrigger={false} {...composerFloatingLayerProps}>
        <SelectGroup>
          <SelectGroupLabel>
            <T>Sandbox</T>
          </SelectGroupLabel>
          <SelectItem value={OFF_VALUE}>
            <SandboxRow
              title={gt`Off`}
              detail={gt`Runs directly on the chosen machine`}
              selected={active === undefined}
            />
          </SelectItem>
          {options.map((option) => (
            <SelectItem
              key={option.environmentId}
              value={sandboxValue(option.environmentId)}
              disabled={option.state === "offline" || option.state === "unavailable"}
            >
              <SandboxRow
                title={option.label}
                detail={detail(option)}
                selected={option === active}
              />
            </SelectItem>
          ))}
          <SelectItem value={CREATE_VALUE}>
            <span className={ADD_TO_MACHINE_LABEL_CLASS}>
              <PlusIcon aria-hidden="true" className="size-3" />
              <T>Create a sandbox</T>
            </span>
          </SelectItem>
        </SelectGroup>
      </SelectPopup>
    </Select>
  );
});

function SandboxRow({
  title,
  detail,
  selected,
}: {
  readonly title: string;
  readonly detail: string;
  readonly selected: boolean;
}) {
  return (
    <span className="flex w-full min-w-0 items-center gap-2.5 py-0.5">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate" dir={textDirection(title)}>
          {title}
        </span>
        <span className="truncate text-xs text-muted-foreground tabular-nums">{detail}</span>
      </span>
      <CheckIcon aria-hidden="true" className={cn("size-4 shrink-0", !selected && "invisible")} />
    </span>
  );
}

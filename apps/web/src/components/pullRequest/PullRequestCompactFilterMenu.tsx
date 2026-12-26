import { useGT } from "gt-react";
import { ChevronDownIcon } from "~/components/appIcons";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../ui/menu";
import {
  PullRequestFilterOptionIcon,
  type PullRequestFilterOption,
} from "./PullRequestListFilters";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export function PullRequestCompactFilterMenu<Value extends string>({
  label,
  triggerIcon,
  triggerLabel,
  outlined = false,
  iconOnly = false,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  triggerIcon?: ReactNode;
  triggerLabel?: string;
  outlined?: boolean;
  /** Shows `triggerIcon`, or the chosen option's icon, and names it in a tooltip. */
  iconOnly?: boolean;
  value: Value;
  options: ReadonlyArray<PullRequestFilterOption<Value>>;
  onChange: (value: Value) => void;
  className?: string;
}) {
  const gt = useGT();
  const current = options.find((option) => option.value === value) ?? options[0];
  if (!current) return null;
  const described = gt`${{ label }}: ${{ value: current.label }}`;
  return (
    <Menu>
      <SharedTooltipTrigger
        disabled={!iconOnly}
        label={described}
        render={
          <MenuTrigger
            aria-label={triggerLabel || iconOnly ? described : label}
            render={
              outlined ? (
                <Button variant="outline" size="xs" />
              ) : (
                <Button variant="ghost-muted" size={iconOnly ? "icon-sm" : "sm"} />
              )
            }
            className={cn("min-w-0", className)}
          />
        }
      >
        {iconOnly ? (
          (triggerIcon ?? <current.Icon aria-hidden className="size-4" />)
        ) : triggerLabel ? (
          <>
            {triggerIcon}
            <span>{triggerLabel}</span>
          </>
        ) : (
          <>
            <span className="truncate">{current.label}</span>
            <ChevronDownIcon aria-hidden className="size-3 shrink-0 text-muted-foreground/70" />
          </>
        )}
      </SharedTooltipTrigger>
      <MenuPopup align="start" side="bottom">
        <MenuRadioGroup value={value} onValueChange={(next) => onChange(next as Value)}>
          {options.map((option) => {
            const item = (
              <MenuRadioItem
                key={option.value}
                value={option.value}
                disabled={option.unavailable !== undefined}
                className="data-disabled:pointer-events-auto"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <PullRequestFilterOptionIcon option={option} />
                  {option.label}
                </span>
              </MenuRadioItem>
            );
            return option.unavailable === undefined ? (
              item
            ) : (
              <SharedTooltipTrigger
                key={option.value}
                render={item}
                label={option.unavailable}
                side="right"
                disabled={false}
              />
            );
          })}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

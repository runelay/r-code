import type { ReactNode } from "react";

import { Toggle, ToggleGroup } from "../ui/toggle-group";
import type { PullRequestFilterOption } from "./PullRequestListFilters";

/** The row above a pull request or issue list: whose rows to show, then search and list controls. */
export function PullRequestListToolbar<Value extends string>({
  label,
  value,
  options,
  onChange,
  search,
  children,
}: {
  label: string;
  value: Value;
  options: ReadonlyArray<Pick<PullRequestFilterOption<Value>, "value" | "label">>;
  onChange: (value: Value) => void;
  search: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="@container/list-toolbar">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <ToggleGroup
          aria-label={label}
          className="mr-auto flex-wrap"
          value={[value]}
          onValueChange={(next) => {
            const chosen = options.find((option) => option.value === next[0]);
            if (chosen) onChange(chosen.value);
          }}
        >
          {options.map((option) => (
            <Toggle key={option.value} value={option.value}>
              {option.label}
            </Toggle>
          ))}
        </ToggleGroup>
        <div className="flex min-w-0 basis-full items-center gap-2 @2xl/list-toolbar:max-w-96 @2xl/list-toolbar:flex-1 @2xl/list-toolbar:basis-0">
          <div className="min-w-0 flex-1">{search}</div>
          <div className="flex shrink-0 items-center gap-0.5">{children}</div>
        </div>
      </div>
    </div>
  );
}

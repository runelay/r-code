import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import { msg, type Msg } from "gt-react";
import {
  CloudIcon,
  LaptopIcon,
  MonitorIcon,
  ServerIcon,
  type AppIconProps,
} from "~/components/appIcons";
import type { FunctionComponent, SVGProps } from "react";
import guaraRunLogoUrl from "../assets/guara-run.png";
import { cn } from "../lib/utils";
import { useIsGuaraVmEnvironment } from "../state/guaraVm";
import { LinuxIcon } from "./Icons";

function LucideLike(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    />
  );
}

function MacMiniIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <LucideLike {...props}>
      <rect width="18" height="12" x="3" y="6" rx="2.5" />
      <circle cx="7.5" cy="12" r="1" fill="currentColor" stroke="none" />
    </LucideLike>
  );
}

function MacStudioIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <LucideLike {...props}>
      <rect width="18" height="14" x="3" y="5" rx="2" />
      <path d="M7 15h.01M11 15h.01M15 15h.01" />
    </LucideLike>
  );
}

const ICON_BY_KIND: Record<EnvironmentMachineKind, FunctionComponent<AppIconProps>> = {
  server: ServerIcon,
  cloud: CloudIcon,
  linux: LinuxIcon,
  desktop: MonitorIcon,
  laptop: LaptopIcon,
  "mac-mini": MacMiniIcon,
  "mac-studio": MacStudioIcon,
};

export const ENVIRONMENT_MACHINE_KIND_LABELS: Record<EnvironmentMachineKind, string | Msg> = {
  server: msg("Server"),
  cloud: msg("Cloud VM"),
  linux: msg("Linux/WSL"),
  desktop: msg({ context: "machine type" })`Desktop`,
  laptop: msg("Laptop"),
  "mac-mini": msg("Mini PC"),
  "mac-studio": msg("Workstation"),
};

export function environmentMachineIcon(
  kind: EnvironmentMachineKind,
): FunctionComponent<AppIconProps> {
  return ICON_BY_KIND[kind];
}

export function GuaraRunLogo({ className }: { readonly className?: string | undefined }) {
  return (
    <img
      src={guaraRunLogoUrl}
      alt=""
      aria-hidden
      className={cn("shrink-0 rounded-xs object-contain", className)}
    />
  );
}

export function EnvironmentMachineIcon({
  kind,
  environmentId,
  ...props
}: AppIconProps & {
  readonly kind: EnvironmentMachineKind;
  readonly environmentId?: EnvironmentId | null | undefined;
}) {
  const isGuaraVm = useIsGuaraVmEnvironment(environmentId);
  if (isGuaraVm) return <GuaraRunLogo className={props.className} />;
  const Icon = ICON_BY_KIND[kind];
  return <Icon {...props} />;
}

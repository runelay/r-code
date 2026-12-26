import { SYSTEM_LANGUAGE } from "@t3tools/client-runtime/locales";
import { GlobeIcon } from "~/components/appIcons";

const REGIONAL_INDICATOR_OFFSET = 0x1f1e6 - 65;

function flagOf(locale: string): string {
  const region = new Intl.Locale(locale).maximize().region ?? "";
  return String.fromCodePoint(
    ...Array.from(region, (letter) => letter.charCodeAt(0) + REGIONAL_INDICATOR_OFFSET),
  );
}

export function LanguageLabel({
  locale,
  name,
}: {
  readonly locale: string;
  readonly name: string;
}) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span
        aria-hidden
        className="flex w-5 shrink-0 items-center justify-center text-base leading-none"
      >
        {locale === SYSTEM_LANGUAGE ? <GlobeIcon className="size-4" /> : flagOf(locale)}
      </span>
      <span className="truncate">{name}</span>
    </span>
  );
}

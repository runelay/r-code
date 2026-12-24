import { textDirection } from "~/textDirection";
import { splitConventionalTitle } from "./pullRequestList.logic";

/** A title whose `feat(web):` or `[Bug]:` prefix recedes, so a list scans by what changed. */
export function ConventionalTitle({ title }: { title: string }) {
  const { prefix, rest } = splitConventionalTitle(title);
  if (prefix === null) return title;
  return (
    <>
      <span className="text-muted-foreground">{prefix}</span>
      <span dir={textDirection(rest)}>{rest}</span>
    </>
  );
}

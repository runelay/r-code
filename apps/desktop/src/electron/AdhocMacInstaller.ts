// oxlint-disable effecttsgo/node-builtin-import -- Drives macOS command line tools for electron-updater's promise API.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";

const execFile = NodeUtil.promisify(NodeChildProcess.execFile);

// Reopens the app even when the swap fails, so a failed update never leaves the user without it.
const SWAP_AND_REOPEN = `
pid=$1 app=$2 staged=$3 work=$4
i=0
while kill -0 "$pid" 2>/dev/null && [ "$i" -lt 600 ]; do sleep 0.1; i=$((i + 1)); done
kill -0 "$pid" 2>/dev/null && { rm -rf "$work"; exit 1; }
if mv "$app" "$work/previous.app"; then
  mv "$staged" "$app" || mv "$work/previous.app" "$app"
fi
[ -d "$app" ] && rm -rf "$work"
open "$app"
`;

export interface StagedMacUpdate {
  readonly bundle: string;
  readonly staged: string;
  readonly work: string;
}

export const bundleOfExecutable = (executable: string): string =>
  NodePath.resolve(executable, "../../..");

/** Squirrel.Mac only accepts an update signed by the same developer, which an ad-hoc signature never is. */
export const isAdhocSigned = (bundle: string): Promise<boolean> =>
  execFile("/usr/bin/codesign", ["-dv", bundle]).then(
    ({ stderr }) => stderr.includes("Signature=adhoc"),
    () => false,
  );

const bundleIdentifier = async (bundle: string): Promise<string> => {
  const plist = NodePath.join(bundle, "Contents/Info.plist");
  const { stdout } = await execFile("/usr/bin/plutil", [
    "-extract",
    "CFBundleIdentifier",
    "raw",
    plist,
  ]);
  return stdout.trim();
};

/** Unpacks next to the installed app, so the swap is a rename on the same volume. */
export const stageMacUpdate = async (zip: string, bundle: string): Promise<StagedMacUpdate> => {
  const work = NodePath.join(NodePath.dirname(bundle), `.${NodePath.basename(bundle)}.update`);
  try {
    await NodeFSP.rm(work, { recursive: true, force: true });
    await NodeFSP.mkdir(work);
  } catch (cause) {
    throw new Error("Move r/code to the Applications folder, then try again.", { cause });
  }
  try {
    const unpacked = NodePath.join(work, "unpacked");
    await execFile("/usr/bin/ditto", ["-x", "-k", zip, unpacked]);
    const name = (await NodeFSP.readdir(unpacked)).find((entry) => entry.endsWith(".app"));
    if (name === undefined) throw new Error("The downloaded update has no app in it.");
    const staged = NodePath.join(unpacked, name);
    await execFile("/usr/bin/codesign", ["--verify", "--deep", "--strict", staged]);
    if ((await bundleIdentifier(staged)) !== (await bundleIdentifier(bundle))) {
      throw new Error("The downloaded update is a different app.");
    }
    return { bundle, staged, work };
  } catch (error) {
    await NodeFSP.rm(work, { recursive: true, force: true });
    throw error;
  }
};

/** Waits for `pid` to exit in a process that outlives it, then swaps the app and opens it. */
export const swapMacUpdateAfterExit = (update: StagedMacUpdate, pid: number): Promise<void> =>
  new Promise((resolve, reject) => {
    const child = NodeChildProcess.spawn(
      "/bin/sh",
      ["-c", SWAP_AND_REOPEN, "sh", String(pid), update.bundle, update.staged, update.work],
      { cwd: "/", detached: true, stdio: "ignore" },
    );
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });

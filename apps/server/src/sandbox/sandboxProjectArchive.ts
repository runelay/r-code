// oxlint-disable effecttsgo/node-builtin-import -- the archive is made of Node streams and a child process fed by one, so the whole path stays on Node's file system and stream APIs.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeStream from "node:stream";
import * as NodeStreamPromises from "node:stream/promises";
import * as NodeZlib from "node:zlib";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import * as Tar from "tar";

const MAX_ENTRIES = 400_000;
const MAX_BYTES = 8 * 1024 ** 3;
const ENV_FILE = /^(?:\.env(?:\..+)?|\.envrc|\.dev\.vars(?:\..+)?)$/u;
const SKIPPED_FOLDERS = new Set(["node_modules", ".venv", "venv", "__pycache__"]);
const SKIPPED_FILES = new Set([".DS_Store"]);
const SKIPPED_GIT_ENTRY = /^(?:worktrees|config\.worktree|gc\.pid|fsmonitor--daemon.*|.*\.lock)$/u;
const LOCAL_GIT_SECTION = /^\s*\[\s*credential\b/iu;
const LOCAL_GIT_SETTING =
  /^\s*(?:extraheader|cookiefile|sslkey|sslcert|proxy|ignorecase|precomposeunicode|fsmonitor)\s*=/iu;

export type RunGit = (cwd: string, args: ReadonlyArray<string>) => Promise<string>;

export interface SandboxProjectContents {
  /** The archive's paths start here, at the folder that holds the project. */
  readonly base: string;
  /** Where the project lands below the folder the sandbox extracts into. */
  readonly folder: string;
  readonly paths: ReadonlyArray<string>;
  readonly gitConfigs: ReadonlyArray<{ readonly path: string; readonly text: string }>;
  readonly bytes: number;
}

export class SandboxProjectRefused extends Schema.TaggedError<SandboxProjectRefused>()(
  "SandboxProjectRefused",
  { reason: Schema.Literals(["worktree", "too-large"]) },
) {}

/** Drops what only works or only belongs on this computer: logins and macOS file system flags. */
export function portableGitConfig(text: string): string {
  let skipping = false;
  return text
    .split("\n")
    .filter((line) => {
      if (/^\s*\[/u.test(line)) skipping = LOCAL_GIT_SECTION.test(line);
      return !skipping && !LOCAL_GIT_SETTING.test(line);
    })
    .map((line) =>
      line.replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^/@\s"]+@/giu, (match, scheme) =>
        scheme.toLowerCase() === "ssh://" ? match : scheme,
      ),
    )
    .join("\n");
}

export async function collectSandboxProject(input: {
  readonly root: string;
  readonly includeEnvFiles: boolean;
  readonly git: RunGit;
}): Promise<SandboxProjectContents> {
  const { includeEnvFiles, git } = input;
  const root = NodePath.dirname(input.root);
  const project = NodePath.basename(input.root);
  const links = new Set<string>();
  const paths = new Set<string>();
  const gitConfigs: Array<{ path: string; text: string }> = [];
  let bytes = 0;

  const add = (relative: string, size: number) => {
    if (paths.has(relative)) return;
    paths.add(relative);
    bytes += size;
    if (paths.size > MAX_ENTRIES || bytes > MAX_BYTES)
      throw new SandboxProjectRefused({ reason: "too-large" });
  };
  const stat = (relative: string) =>
    NodeFSP.lstat(NodePath.join(root, relative)).catch(() => undefined);
  const join = (folder: string, name: string) => (folder === "" ? name : `${folder}/${name}`);

  const addFiles = async (files: ReadonlyArray<string>) => {
    for (let index = 0; index < files.length; index += 256) {
      const batch = files.slice(index, index + 256);
      const stats = await Promise.all(batch.map(stat));
      for (const [offset, info] of stats.entries()) {
        if (info?.isFile() || info?.isSymbolicLink()) add(batch[offset]!, info.size);
        if (info?.isSymbolicLink()) links.add(batch[offset]!);
      }
    }
  };

  const addGitFolder = async (folder: string): Promise<void> => {
    add(folder, 0);
    const files: Array<string> = [];
    for (const entry of await NodeFSP.readdir(NodePath.join(root, folder), {
      withFileTypes: true,
    })) {
      if (SKIPPED_GIT_ENTRY.test(entry.name) && !folder.includes(".git/refs")) continue;
      const relative = join(folder, entry.name);
      if (entry.isDirectory()) await addGitFolder(relative);
      else if (entry.name === "config" && entry.isFile() && !/\.git\/(?:refs|logs)/u.test(folder)) {
        const text = await NodeFSP.readFile(NodePath.join(root, relative), "utf8");
        gitConfigs.push({ path: relative, text: portableGitConfig(text) });
      } else files.push(relative);
    }
    await addFiles(files);
  };

  const gitKind = async (folder: string) => {
    const dotGit = join(folder, ".git");
    const info = await stat(dotGit);
    if (info?.isDirectory()) return "folder";
    if (!info?.isFile()) return "none";
    const target = /^gitdir:\s*(.+)$/mu.exec(
      await NodeFSP.readFile(NodePath.join(root, dotGit), "utf8"),
    )?.[1];
    if (target === undefined || /^\/|^[a-z]:|\/worktrees\//iu.test(target.trim())) return "outside";
    const resolved = NodePath.relative(root, NodePath.resolve(root, folder, target.trim()));
    return resolved.startsWith("..") ? "outside" : "submodule";
  };

  const addRepository = async (folder: string, kind: "folder" | "submodule"): Promise<void> => {
    const cwd = NodePath.join(root, folder);
    if (kind === "folder") await addGitFolder(join(folder, ".git"));
    else await addFiles([join(folder, ".git")]);
    const list = async (...args: ReadonlyArray<string>) =>
      (await git(cwd, ["ls-files", "-z", ...args])).split("\0").filter((name) => name !== "");
    const [staged, untracked, ignored] = await Promise.all([
      list("--stage"),
      list("--others", "--exclude-standard"),
      list("--others", "--ignored", "--exclude-standard", "--directory"),
    ]);
    const tracked = staged.map((line) => {
      const tab = line.indexOf("\t");
      return { link: line.startsWith("160000 "), name: line.slice(tab + 1) };
    });
    await addFiles([
      ...tracked.flatMap(({ link, name }) => (link ? [] : [join(folder, name)])),
      ...untracked.flatMap((name) => (name.endsWith("/") ? [] : [join(folder, name)])),
      ...(includeEnvFiles
        ? ignored.flatMap((name) =>
            ENV_FILE.test(name.split("/").at(-1) ?? "") ? [join(folder, name)] : [],
          )
        : []),
    ]);
    const nested = [
      ...tracked.flatMap(({ link, name }) => (link ? [name] : [])),
      ...untracked.flatMap((name) => (name.endsWith("/") ? [name.slice(0, -1)] : [])),
      ...ignored.flatMap((name) =>
        name.endsWith("/") && !SKIPPED_FOLDERS.has(name.slice(0, -1).split("/").at(-1) ?? "")
          ? [name.slice(0, -1)]
          : [],
      ),
    ];
    for (const name of nested) {
      const child = join(folder, name);
      const childKind = await gitKind(child);
      if (childKind === "folder" || childKind === "submodule") {
        await addRepository(child, childKind);
      }
    }
  };

  const addPlainFolder = async (folder: string): Promise<void> => {
    const files: Array<string> = [];
    for (const entry of await NodeFSP.readdir(NodePath.join(root, folder), {
      withFileTypes: true,
    })) {
      const relative = join(folder, entry.name);
      if (entry.isDirectory()) {
        if (SKIPPED_FOLDERS.has(entry.name)) continue;
        const kind = await gitKind(relative);
        if (kind === "folder") await addRepository(relative, kind);
        else if (kind === "none") await addPlainFolder(relative);
      } else if (
        !SKIPPED_FILES.has(entry.name) &&
        (includeEnvFiles || !ENV_FILE.test(entry.name))
      ) {
        files.push(relative);
      }
    }
    await addFiles(files);
  };

  // Projects that gather repositories through links, like `api -> ../api`, bring those along.
  const addLinkedRepositories = async () => {
    const added = new Set<string>();
    const direct = Array.from(links);
    for (const link of direct) {
      const target = await NodeFSP.readlink(NodePath.join(root, link)).catch(() => "/");
      if (NodePath.isAbsolute(target)) continue;
      const folder = NodePath.posix.normalize(NodePath.posix.join(NodePath.dirname(link), target));
      const isOutsideProject = folder !== project && !folder.startsWith(`${project}/`);
      if (folder === "." || folder.startsWith("..") || !isOutsideProject || added.has(folder)) {
        continue;
      }
      if ((await gitKind(folder)) !== "folder") continue;
      added.add(folder);
      await addRepository(folder, "folder");
    }
    return added.size > 0;
  };

  const kind = await gitKind(project);
  if (kind === "outside" || kind === "submodule")
    throw new SandboxProjectRefused({ reason: "worktree" });
  if (kind === "folder") await addRepository(project, kind);
  else {
    add(project, 0);
    await addPlainFolder(project);
  }
  const bringsLinked = await addLinkedRepositories();
  return {
    base: root,
    folder: bringsLinked ? project : "",
    paths: [...paths],
    gitConfigs,
    bytes,
  };
}

function textEntry(path: string, text: string): Tar.ReadEntry {
  const content = Buffer.from(text, "utf8");
  const entry = new Tar.ReadEntry(
    new Tar.Header({
      path,
      mode: 0o644,
      size: content.byteLength,
      type: "File",
      mtime: DateTime.toDateUtc(DateTime.nowUnsafe()),
    }),
  );
  entry.end(Buffer.concat([content, Buffer.alloc((512 - (content.byteLength % 512)) % 512)]));
  return entry;
}

/** A gzipped tar of the project. `onBytes` counts what was read, before compression. */
export function packSandboxProject(
  contents: SandboxProjectContents,
  onBytes: (count: number) => void,
): NodeStream.Readable {
  const pack = new Tar.Pack({ cwd: contents.base, noDirRecurse: true, portable: true });
  const counter = new NodeStream.Transform({
    transform(chunk: Buffer, _encoding, done) {
      onBytes(chunk.byteLength);
      done(null, chunk);
    },
  });
  const gzip = NodeZlib.createGzip({ level: 4 });
  void NodeStreamPromises.pipeline(pack as unknown as NodeJS.ReadableStream, counter, gzip).catch(
    () => {},
  );
  pack.on("error", (error: unknown) => {
    gzip.destroy(error instanceof Error ? error : new Error("Could not read the project."));
  });
  for (const config of contents.gitConfigs) pack.add(textEntry(config.path, config.text));
  for (const path of contents.paths) pack.add(`./${path}`);
  pack.end();
  return gzip;
}

// The system tar, not the `tar` package: on a one-CPU sandbox the package needs over six minutes for a project this unpacks in thirty seconds, and it holds the server's event loop meanwhile.
async function extractArchive(body: NodeStream.Readable, folder: string): Promise<void> {
  const tar = NodeChildProcess.spawn("tar", ["-xzf", "-", "--no-same-owner"], {
    cwd: folder,
    stdio: ["pipe", "ignore", "pipe"],
  });
  let problem = "";
  tar.stderr.on("data", (chunk: Buffer) => {
    problem = (problem + chunk.toString()).slice(-500);
  });
  const finished = new Promise<void>((resolve, reject) => {
    tar.once("error", reject);
    tar.once("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`tar could not unpack the project: ${problem}`)),
    );
  });
  const [sent, unpacked] = await Promise.allSettled([
    NodeStreamPromises.pipeline(body, tar.stdin).catch((error: unknown) => {
      tar.kill();
      throw error;
    }),
    finished,
  ]);
  if (unpacked.status === "rejected") throw unpacked.reason;
  if (sent.status === "rejected") throw sent.reason;
}

/** One folder becomes the destination; a project with linked repositories keeps them side by side in it. Extracts beside the destination and renames, so a broken transfer leaves no half project. */
export async function unpackSandboxProject(
  body: NodeStream.Readable,
  destination: string,
): Promise<void> {
  const staging = `${destination}.receiving`;
  await NodeFSP.rm(staging, { recursive: true, force: true });
  await NodeFSP.mkdir(staging, { recursive: true });
  try {
    await extractArchive(body, staging);
    const [only, ...others] = await NodeFSP.readdir(staging);
    if (only === undefined) throw new Error("The project arrived empty.");
    await NodeFSP.rename(others.length === 0 ? NodePath.join(staging, only) : staging, destination);
    await NodeFSP.rm(staging, { recursive: true, force: true });
  } catch (error) {
    await NodeFSP.rm(staging, { recursive: true, force: true });
    throw error;
  }
}

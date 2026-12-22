const FILES = {};
for (const [name, type] of [
  ["r-code-arm64.dmg", "application/x-apple-diskimage"],
  ["r-code-x64.exe", "application/vnd.microsoft.portable-executable"],
  ["r-code-x64.deb", "application/vnd.debian.binary-package"],
  ["r-code-x64.AppImage", "application/vnd.appimage"],
]) {
  FILES[name] = type;
  FILES[`${name}.sha256`] = "text/plain; charset=utf-8";
}
const GITHUB = "https://github.com/runelay/r-code/releases/latest/download";

async function isOnGitHub(name) {
  try {
    const response = await fetch(`${GITHUB}/${name}`, {
      method: "HEAD",
      headers: { "user-agent": "rcode-download" },
      cf: { cacheTtlByStatus: { "200-299": 300, "400-499": 60, "500-599": 0 } },
    });
    const type = response.headers.get("content-type") ?? "";
    return response.ok && !type.startsWith("text/html");
  } catch {
    return false;
  }
}

async function download(request, env, name) {
  if (await isOnGitHub(name)) return Response.redirect(`${GITHUB}/${name}`, 302);
  const key = `latest/${name}`;
  const object =
    request.method === "HEAD"
      ? await env.RELEASES.head(key)
      : await env.RELEASES.get(key, { onlyIf: request.headers, range: request.headers });
  if (object === null) return new Response("Not found\n", { status: 404 });
  const headers = new Headers({
    "content-type": FILES[name],
    "content-disposition": `attachment; filename="${name}"`,
    "cache-control": "no-cache",
    "accept-ranges": "bytes",
    etag: object.httpEtag,
  });
  if (request.method === "HEAD") {
    headers.set("content-length", String(object.size));
    return new Response(null, { headers });
  }
  if (!("body" in object)) return new Response(null, { status: 304, headers });
  if (request.headers.has("range") && object.range !== undefined) {
    const offset = object.range.offset ?? object.size - (object.range.suffix ?? object.size);
    const length = object.range.length ?? object.size - offset;
    headers.set("content-range", `bytes ${offset}-${offset + length - 1}/${object.size}`);
    return new Response(object.body, { status: 206, headers });
  }
  return new Response(object.body, { headers });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const name = pathname.startsWith("/download/") ? pathname.slice("/download/".length) : "";
    if (!Object.hasOwn(FILES, name)) return env.ASSETS.fetch(request);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed\n", { status: 405, headers: { allow: "GET, HEAD" } });
    }
    return download(request, env, name);
  },
};

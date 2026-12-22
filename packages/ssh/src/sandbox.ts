import type { SandboxSize } from "@t3tools/contracts";
import { redactConfiguredUrl } from "@t3tools/shared/httpObservability";

import { shellSingleQuote } from "./command.ts";

const SANDBOX_PORT = 3773;
const SANDBOX_NETWORK = "rcode-sandbox";
const SANDBOX_LOGINS_VOLUME = "rcode-sandbox-logins";
const SANDBOX_READY_SECONDS = 90;

// Providers keep their sign-ins here. Every sandbox of one machine shares them; projects stay apart.
const LOGIN_DIRECTORIES = [
  ".claude",
  ".codex",
  ".config",
  ".cursor",
  ".gemini",
  ".grok",
  ".kiro",
  ".pi",
  ".local/share/kiro-cli",
  ".local/share/opencode",
];

const containerName = (stateKey: string) => `rcode-sandbox-${stateKey}`;

const SANDBOX_DOCKERFILE = String.raw`FROM node:24-bookworm
RUN apt-get update \
  && apt-get install -y --no-install-recommends curl ca-certificates gh git git-lfs iptables jq less nano openssh-client procps ripgrep unzip zip \
  && rm -rf /var/lib/apt/lists/*
ENV NPM_CONFIG_PREFIX=/opt/agents/.local \
  NPM_CONFIG_UPDATE_NOTIFIER=false \
  PATH=/root/.local/bin:/root/.opencode/bin:/opt/agents/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
  IS_SANDBOX=1 \
  T3CODE_HOME=/var/lib/r-code \
  T3CODE_NO_BROWSER=1 \
  T3CODE_ENVIRONMENT_MACHINE_KIND=sandbox
RUN npm install -g @anthropic-ai/claude-code @openai/codex opencode-ai && npm cache clean --force
RUN curl -fsSL https://cursor.com/install | HOME=/opt/agents bash >/dev/null 2>&1 || echo "Cursor can be installed later from r/code."
RUN git config --system credential.https://github.com.helper '!gh auth git-credential' \
  && git config --system init.defaultBranch main
ARG RELEASE_VERSION
ARG RELEASE_BASE_URL
RUN set -eu; \
  case "$(uname -m)" in \
    x86_64) platform=linux-x64 ;; \
    aarch64) platform=linux-arm64 ;; \
    *) echo "r/code has no release for $(uname -m)." >&2; exit 1 ;; \
  esac; \
  archive="t3-$RELEASE_VERSION-$platform.tar.gz"; \
  mkdir -p /opt/r-code /tmp/release && cd /tmp/release; \
  curl -fsSL --retry 3 --connect-timeout 20 --max-time 600 "$RELEASE_BASE_URL/v$RELEASE_VERSION/SHA256SUMS" -o SHA256SUMS; \
  curl -fsSL --retry 3 --connect-timeout 20 --max-time 600 "$RELEASE_BASE_URL/v$RELEASE_VERSION/$archive" -o "$archive"; \
  grep " \*\{0,1\}$archive\$" SHA256SUMS | sha256sum -c -; \
  tar -xzf "$archive" -C /opt/r-code --strip-components=1; \
  cd / && rm -rf /tmp/release; \
  ln -s /opt/r-code/t3 /usr/local/bin/t3; \
  t3 --version
RUN cd /root && rm -rf .local ${LOGIN_DIRECTORIES.join(" ")}
WORKDIR /root
EXPOSE ${SANDBOX_PORT}
CMD set -eu; \
  for directory in ${LOGIN_DIRECTORIES.join(" ")}; do \
    mkdir -p "/var/lib/r-code-logins/$directory" "$(dirname "/root/$directory")"; \
    [ -e "/root/$directory" ] || ln -s "/var/lib/r-code-logins/$directory" "/root/$directory"; \
  done; \
  exec t3 serve --host 0.0.0.0 --port ${SANDBOX_PORT}
`;

// Runs in the sandbox's own network namespace, where the agents have no NET_ADMIN to undo it.
const SANDBOX_FIREWALL_SCRIPT = `set -eu
iptables -C OUTPUT -j RCODE 2>/dev/null && exit 0
iptables -N RCODE 2>/dev/null || iptables -F RCODE
iptables -A RCODE -o lo -j RETURN
iptables -A RCODE -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
iptables -A RCODE -p udp --dport 53 -j RETURN
iptables -A RCODE -p tcp --dport 53 -j RETURN
for range in 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 100.64.0.0/10 169.254.0.0/16; do
  iptables -A RCODE -d "$range" -j REJECT
done
iptables -I OUTPUT -j RCODE
`;

const REQUIRE_DOCKER_SCRIPT = `PATH="$PATH:/usr/local/bin:/opt/homebrew/bin"
if ! command -v docker >/dev/null 2>&1; then
  echo "This machine needs Docker to run a sandbox. Install it and try again." >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "This account cannot use Docker here. Start Docker, or add the account to the docker group, and try again." >&2
  exit 1
fi
`;

export function buildSandboxLaunchScript(input: {
  readonly stateKey: string;
  readonly size: SandboxSize;
  readonly hostLabel: string;
  readonly archiveVersion: string;
  readonly releaseBaseUrl: string;
  readonly launcherId: string | null;
}): string {
  const hostname = input.hostLabel
    .toLowerCase()
    .replace(/[^a-z0-9-]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 63);
  return `set -eu
${REQUIRE_DOCKER_SCRIPT}
NAME=${containerName(input.stateKey)}
CPUS=${input.size.cpus}
MEMORY_MB=${input.size.memoryMb}
VERSION=${shellSingleQuote(input.archiveVersion)}
DOCKERFILE="$(cat <<'RCODE_DOCKERFILE'
${SANDBOX_DOCKERFILE}
RCODE_DOCKERFILE
)"
HOST_CPUS="$(docker info --format '{{.NCPU}}')"
HOST_MEMORY_MB="$(($(docker info --format '{{.MemTotal}}') / 1048576))"
if [ "$CPUS" -gt "$HOST_CPUS" ] || [ "$((MEMORY_MB * 85 / 100))" -gt "$HOST_MEMORY_MB" ]; then
  echo "This machine has $HOST_CPUS CPUs and $((HOST_MEMORY_MB / 1024)) GB of memory, less than this sandbox size needs." >&2
  exit 1
fi
IMAGE="rcode-sandbox:$VERSION-$(printf '%s' "$DOCKERFILE" | cksum | cut -d' ' -f1)"
if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  BUILD_LOG="$(mktemp)"
  trap 'rm -f "$BUILD_LOG"' EXIT
  if ! printf '%s' "$DOCKERFILE" | docker build -t "$IMAGE" --build-arg "RELEASE_VERSION=$VERSION" --build-arg RELEASE_BASE_URL=${shellSingleQuote(input.releaseBaseUrl)} - >"$BUILD_LOG" 2>&1; then
    tail -n 15 "$BUILD_LOG" >&2
    echo "Could not prepare the sandbox with r/code $VERSION from "${shellSingleQuote(redactConfiguredUrl(input.releaseBaseUrl))}"." >&2
    exit 1
  fi
fi
docker network inspect ${SANDBOX_NETWORK} >/dev/null 2>&1 ||
  docker network create -o com.docker.network.bridge.enable_icc=false ${SANDBOX_NETWORK} >/dev/null ||
  docker network inspect ${SANDBOX_NETWORK} >/dev/null
CURRENT_IMAGE="$(docker inspect --format '{{.Config.Image}}' "$NAME" 2>/dev/null || true)"
if [ -n "$CURRENT_IMAGE" ] && [ "$CURRENT_IMAGE" != "$IMAGE" ]; then
  docker rm -f "$NAME" >/dev/null
  docker image rm "$CURRENT_IMAGE" >/dev/null 2>&1 || true
  CURRENT_IMAGE=
fi
if [ -z "$CURRENT_IMAGE" ]; then
  docker create --name "$NAME" --hostname ${hostname || "sandbox"} --init \\
    --label rcode.sandbox=1 \\
    --cpus "$CPUS" --memory "\${MEMORY_MB}m" --pids-limit 2048 \\
    --security-opt no-new-privileges --cap-drop ALL \\
    --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add FOWNER --cap-add SETUID --cap-add SETGID --cap-add KILL \\
    --network ${SANDBOX_NETWORK} --sysctl net.ipv6.conf.all.disable_ipv6=1 \\
    -p 127.0.0.1::${SANDBOX_PORT} \\
    -v "$NAME-home:/root" -v "$NAME-state:/var/lib/r-code" -v ${SANDBOX_LOGINS_VOLUME}:/var/lib/r-code-logins \\
    "$IMAGE" >/dev/null
fi
docker start "$NAME" >/dev/null
if ! docker run --rm --network "container:$NAME" --cap-drop ALL --cap-add NET_ADMIN --cap-add NET_RAW \\
  "$IMAGE" sh -c ${shellSingleQuote(SANDBOX_FIREWALL_SCRIPT)} >&2; then
  docker stop -t 2 "$NAME" >/dev/null 2>&1 || true
  echo "Could not isolate the sandbox from this machine's network, so it was stopped." >&2
  exit 1
fi
docker exec "$NAME" sh -c 'printf %s "$1" >/var/lib/r-code/.launcher' sh ${shellSingleQuote(input.launcherId ?? "")}
WAITED=0
until docker exec "$NAME" curl -fsS -o /dev/null --max-time 3 http://127.0.0.1:${SANDBOX_PORT}/.well-known/t3/environment 2>/dev/null; do
  WAITED=$((WAITED + 1))
  if [ "$WAITED" -ge ${SANDBOX_READY_SECONDS} ] || [ "$(docker inspect --format '{{.State.Running}}' "$NAME")" != true ]; then
    docker logs --tail 20 "$NAME" >&2 2>&1 || true
    echo "The sandbox started, but r/code in it did not answer." >&2
    exit 1
  fi
  sleep 1
done
PORT="$(docker port "$NAME" ${SANDBOX_PORT}/tcp | head -n 1 | sed 's/.*://')"
printf '{"remotePort":%s,"serverKind":"managed"}\\n' "$PORT"
`;
}

export const buildSandboxPairingScript = (stateKey: string) => `set -eu
${REQUIRE_DOCKER_SCRIPT}
docker exec ${containerName(stateKey)} t3 auth pairing create --json
`;

export const buildSandboxStopScript = (stateKey: string, launcherId: string | null) => `set -eu
${REQUIRE_DOCKER_SCRIPT}
NAME=${containerName(stateKey)}
if [ "$(docker inspect --format '{{.State.Running}}' "$NAME" 2>/dev/null || true)" = true ]; then
  OWNER="$(docker exec "$NAME" cat /var/lib/r-code/.launcher 2>/dev/null || true)"
  if [ -z "$OWNER" ] || [ "$OWNER" = ${shellSingleQuote(launcherId ?? "")} ]; then
    docker stop -t 10 "$NAME" >/dev/null
  fi
fi
printf '{"stopped":true}\\n'
`;

export const buildSandboxLogTailScript = (stateKey: string) => `${REQUIRE_DOCKER_SCRIPT}
docker logs --tail 80 ${containerName(stateKey)} 2>&1 || true
`;

// The accounts lent to a sandbox are renewed at this address, so it has to survive app restarts.
export const sandboxLocalPort = (stateKey: string) =>
  41_000 + (Number.parseInt(stateKey.slice(0, 8), 16) % 8_000);

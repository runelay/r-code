import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type {
  ServerProviderUsageLimits,
  UsageLimitSourceSnapshot,
} from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { UsageLimitSourceId } from "@t3tools/contracts/usageLimitSourceId";
import { describe, expect, it } from "vite-plus/test";

import {
  poolSources,
  readThreadUsage,
  resolveThreadDetailsLimits,
  sessionSummary,
  threadUsageSelections,
} from "./ThreadDetailsUsage.logic";

const now = Date.parse("2026-10-30T12:00:00.000Z");
const checkedAt = "2026-10-30T11:59:00.000Z";
const claude = ProviderDriverKind.make("claudeAgent");
const codex = ProviderDriverKind.make("codex");
const instanceId = ProviderInstanceId.make("claudeAgent");

function limitsAt(usedPercent: number): ServerProviderUsageLimits {
  return {
    checkedAt,
    windows: [
      {
        id: "five_hour",
        kind: "session",
        label: "Session",
        usedPercent,
        windowDurationMins: 300,
        resetsAt: "2026-10-30T13:17:00.000Z",
      },
    ],
  };
}

const unsupported: ServerProviderUsageLimits = {
  checkedAt,
  windows: [],
  unavailable: { reason: "unsupported" },
};

function claudeInstance(usageLimits: ServerProviderUsageLimits): ServerProvider {
  return {
    instanceId,
    driver: claude,
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: {
      status: "authenticated",
      type: "customEndpoint",
      label: "Custom API endpoint",
      endpoint: "http://127.0.0.1:8317",
    },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits,
  };
}

interface HubAccountInput {
  readonly id: string;
  readonly driver?: ProviderDriverKind;
  readonly models?: readonly string[];
  readonly limits: ServerProviderUsageLimits;
}

function hub(
  label: string,
  accounts: readonly HubAccountInput[],
  origin = "http://127.0.0.1:8317",
): UsageLimitSourceSnapshot {
  return {
    id: UsageLimitSourceId.make(label),
    kind: "cliproxy",
    label,
    origin,
    checkedAt,
    accounts: accounts.map((account) => ({
      id: account.id,
      driver: account.driver ?? claude,
      ...(account.models ? { models: account.models } : {}),
      usageLimits: account.limits,
    })),
  };
}

function shown(
  own: ServerProviderUsageLimits,
  sources: readonly UsageLimitSourceSnapshot[],
  model: string | null,
) {
  const resolved = resolveThreadDetailsLimits(
    instanceId,
    model,
    [claudeInstance(own)],
    sources,
    now,
  );
  if (resolved?.kind !== "pool") return resolved;
  return {
    kind: resolved.kind,
    rows: resolved.windows.map((window) => ({
      label: window.label,
      left: window.remainingPercent,
      accounts: window.members.length,
      from: poolSources(window),
    })),
  };
}

describe("resolveThreadDetailsLimits", () => {
  it("pools only the accounts the hub routes the model to, even of another driver", () => {
    const sources = [
      hub("Hub", [
        { id: "a.json", models: ["claude-opus-5-5"], limits: limitsAt(10) },
        { id: "c.json", driver: codex, models: ["gpt-5.6-sol"], limits: limitsAt(30) },
      ]),
    ];
    expect(shown(unsupported, sources, "gpt-5.6-sol[1m]")).toEqual({
      kind: "pool",
      rows: [{ label: "Session", left: 70, accounts: 1, from: { hubs: ["Hub"], signedIn: false } }],
    });
  });
});

describe("readThreadUsage", () => {
  it("summarizes the tightest limit among the models at work, and lists every model's limits", () => {
    const codexId = ProviderInstanceId.make("codex");
    const providers = [
      claudeInstance(limitsAt(95)),
      { ...claudeInstance(limitsAt(30)), instanceId: codexId, driver: codex },
    ];
    const claudeRun = (status: "running" | "completed") => ({
      status,
      modelSelection: { instanceId, model: "claude-opus-5-6" },
    });
    const read = (status: "running" | "completed") =>
      readThreadUsage(
        threadUsageSelections({ instanceId: codexId, model: "gpt" }, [claudeRun(status)], []),
        providers,
        [],
        now,
        false,
      );
    expect(read("running").tightest).toMatchObject({ instanceId, reading: { left: 5 } });
    expect(read("completed").tightest).toMatchObject({
      instanceId: codexId,
      reading: { left: 70 },
    });
    expect(read("completed").rows.map((row) => row.instanceId)).toEqual([codexId, instanceId]);
  });

  it("averages the session limit of every account in the thread, toned by the worst one", () => {
    const work = ProviderInstanceId.make("claude-work");
    const providers = [
      claudeInstance(limitsAt(95)),
      { ...claudeInstance(limitsAt(25)), instanceId: work },
    ];
    const selections = threadUsageSelections(
      { instanceId: work, model: "claude-opus-5-6" },
      [{ status: "completed", modelSelection: { instanceId, model: "claude-opus-5-6" } }],
      [],
    );
    expect(
      sessionSummary(readThreadUsage(selections, providers, [], now, false), false),
    ).toMatchObject({
      label: "Session",
      displayed: 40,
      tone: "error",
      instanceIds: [work, instanceId],
    });
  });
});

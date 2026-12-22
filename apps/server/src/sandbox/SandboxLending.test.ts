import { expect, it } from "vite-plus/test";

import { claudeKeychainService, sandboxSignInsUrl } from "./SandboxLending.ts";

it("only lends over an encrypted or local connection", () => {
  expect(sandboxSignInsUrl("https://box.example:8443/pair")).toBe(
    "https://box.example:8443/api/rbox/sign-ins",
  );
  expect(sandboxSignInsUrl("http://127.0.0.1:3774")).toBe(
    "http://127.0.0.1:3774/api/rbox/sign-ins",
  );
  expect(sandboxSignInsUrl("http://192.168.0.9:3774")).toBeUndefined();
  expect(sandboxSignInsUrl("http://127.0.0.1.example.com")).toBeUndefined();
  expect(sandboxSignInsUrl("box.example")).toBeUndefined();
});

it("names the Keychain entry as Claude Code does", () => {
  expect(claudeKeychainService(undefined)).toBe("Claude Code-credentials");
  expect(claudeKeychainService("/tmp/a")).toMatch(/^Claude Code-credentials-[0-9a-f]{8}$/);
});

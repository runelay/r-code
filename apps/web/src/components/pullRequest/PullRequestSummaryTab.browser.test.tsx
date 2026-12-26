import type { ComponentProps } from "react";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { PullRequestDetailView } from "@t3tools/contracts/pullRequest";
import { DEFAULT_CLIENT_SETTINGS, type ClientSettings } from "@t3tools/contracts/settings";
import { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

const state = vi.hoisted(() => ({
  update: vi.fn(),
  canUpdate: true,
  timestampFormat: "locale" as "locale" | "12-hour" | "24-hour",
  openLink: vi.fn(async () => {}),
}));

vi.mock(import("~/browser/useOpenLink"), () => ({ useOpenLink: () => state.openLink }));

vi.mock(import("~/state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => state.update) as never,
}));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  readEnvironmentScope: () => true,
  useEnvironmentScope: () => true,
}));
vi.mock(import("~/hooks/useSettings"), async (original) => ({
  ...(await original()),
  useClientSettings: ((select?: (settings: ClientSettings) => unknown) => {
    const settings = { ...DEFAULT_CLIENT_SETTINGS, timestampFormat: state.timestampFormat };
    return select ? select(settings) : settings;
  }) as never,
}));
vi.mock(import("~/state/pullRequests"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const allowed = Atom.make(true);
  const denied = Atom.make(false);
  return {
    ...actual,
    pullRequestEnvironment: {
      ...actual.pullRequestEnvironment,
      update: {
        ...actual.pullRequestEnvironment.update,
        permissionAtom: () => (state.canUpdate ? allowed : denied),
      },
    },
  };
});

function setup() {
  state.update.mockReset();
  state.update.mockResolvedValue({ _tag: "Success", value: undefined });
  state.canUpdate = true;
  state.timestampFormat = "locale";
  state.openLink.mockClear();
}

import "~/index.css";
import { act, render as renderUi } from "../../../test/render";
import { PullRequestSummaryTab } from "./PullRequestSummaryTab";

const detail: PullRequestDetailView = {
  provider: SourceControlProviderKind.make("github"),
  projectId: ProjectId.make("project"),
  projectTitle: "Project",
  workspaceRoot: "/workspace",
  repository: "owner/repo",
  number: 1,
  title: "Test pull request",
  body: "Original description",
  url: "https://github.com/owner/repo/pull/1",
  author: { login: "author", name: null, avatarUrl: null },
  viewer: "author",
  state: "open",
  isDraft: false,
  mergeability: "mergeable",
  additions: 1,
  deletions: 0,
  changedFiles: 1,
  headBranch: "feature",
  baseBranch: "main",
  createdAt: "2026-09-01T00:00:00Z",
  updatedAt: "2026-09-01T00:00:00Z",
  mergedAt: null,
  closedAt: null,
  reviewers: [],
  labels: [],
  checks: [{ name: "Unit tests", status: "success", description: null, url: null }],
  comments: [],
  commentCount: 0,
  commentsTruncated: false,
  reviewThreads: [],
  commits: [],
  mergeCapabilities: { merge: false, squash: false, rebase: false },
  capabilities: {
    diff: true,
    comment: true,
    search: true,
    actions: [],
    mergeMethods: [],
    review: { inlineComment: false, reply: false, resolve: false, verdicts: [] },
    reviewers: { request: false, listCandidates: false },
    edit: { changeRequest: true, comment: true },
  },
  viewerPermissions: {
    actions: [],
    comment: true,
    resolve: false,
    verdicts: [],
    requestReviewers: false,
  },
};

// The comment filter persists to localStorage, so tests that touch it start and end empty.

const tab = (
  value = detail,
  revealUrl?: string,
  activityPending = false,
  props: Partial<ComponentProps<typeof PullRequestSummaryTab>> = {},
) => (
  <PullRequestSummaryTab
    scrollerRef={() => {}}
    revealUrl={revealUrl}
    environmentId={EnvironmentId.make("environment")}
    threadRef={null}
    reference={value}
    detail={value}
    observedAt={value.observedAt}
    activityPending={activityPending}
    activityError={null}
    onRefresh={() => {}}
    {...props}
  />
);

async function render(value = detail) {
  const screen = await renderUi(tab(value));
  const { container } = screen;
  const heading = (title: string) => {
    const section = container.querySelector(`section[aria-label="${title}"]`);
    expect(section, `section ${title}`).not.toBeNull();
    return [...section!.querySelectorAll("button")].find(
      (button) => button.querySelector("span")?.textContent === title,
    )!;
  };
  return Object.assign(screen, {
    click: (title: string) => act(async () => heading(title).click()),
    expanded: (title: string) => heading(title).getAttribute("aria-expanded"),
    visibleText: () => container.innerText,
  });
}

it("keeps an unsaved description when collapsed and reopened, and after a failed save", async () => {
  setup();
  state.update.mockResolvedValue({ _tag: "Failure", cause: new Error("offline") });
  await using screen = await render();
  await act(async () =>
    screen.container.querySelector<HTMLButtonElement>('[aria-label="Edit description"]')!.click(),
  );
  const textarea = screen.container.querySelector("textarea")!;
  await userEvent.clear(textarea);
  await userEvent.type(textarea, "Unsaved description");
  await screen.click("Description");
  expect(screen.expanded("Description")).toBe("false");
  await screen.click("Description");
  expect(screen.container.querySelector("textarea")!.value).toBe("Unsaved description");

  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(state.update).toHaveBeenCalledTimes(1);
  await expect.element(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  expect(screen.container.querySelector("textarea")!.value).toBe("Unsaved description");
});

it("ticks a description checkbox placed after an attachment and edits from the ticked body", async () => {
  setup();
  let finishSave = (_result: unknown) => {};
  state.update.mockReturnValueOnce(new Promise((resolve) => (finishSave = resolve)));
  const body = "Intro\n\nhttps://example.com/shot.png\n\n## Test plan\n- [ ] First\n- [ ] Second";
  const ticked = body.replace("- [ ] Second", "- [x] Second");
  await using screen = await render({ ...detail, body, observedAt: 1 });
  const boxes = () => screen.container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
  expect([...boxes()].map((box) => box.disabled)).toEqual([false, false]);

  await userEvent.click(boxes()[1]!);
  expect(state.update).toHaveBeenCalledWith({
    environmentId: "environment",
    input: expect.objectContaining({ number: 1, body: ticked }),
  });
  expect([...boxes()].map((box) => box.checked)).toEqual([false, true]);
  await act(async () => finishSave({ _tag: "Success", value: undefined }));

  // The host has not been read since the save, so the editor starts from the ticked body.
  await act(async () =>
    screen.container.querySelector<HTMLButtonElement>('[aria-label="Edit description"]')!.click(),
  );
  expect(screen.container.querySelector("textarea")!.value).toBe(ticked);
});

it("shows placeholders, not zero reviewers and comments, until activity loads", async () => {
  setup();
  await using screen = await renderUi(tab(detail, undefined, true));
  expect(screen.container.innerText).toContain("Activity");
  expect(screen.container.innerText).not.toContain("opened this pull request");
  expect(screen.container.innerText).not.toContain("None");

  await screen.rerender(tab(detail));
  expect(screen.container.innerText).toContain("author opened this pull request");
  expect(screen.container.innerText).toContain("None");
});

it("keeps the side panel in view while the conversation scrolls", async () => {
  setup();
  const { container } = await renderUi(
    <div style={{ width: 900, height: 400 }}>
      {tab({ ...detail, body: "A long paragraph.\n\n".repeat(60) })}
    </div>,
  );
  const scroller = container.querySelector<HTMLElement>("[data-pull-request-summary-scroll]")!;
  const status = [...scroller.querySelectorAll("span")].find(
    (node) => node.innerText === "Status",
  )!;
  const top = status.getBoundingClientRect().top;
  scroller.scrollTop = 600;
  await vi.waitFor(() => expect(scroller.scrollTop).toBe(600));
  expect(status.getBoundingClientRect().top).toBe(top);
});

it("lists failing checks in the side panel, or in their own section without room for it", async () => {
  setup();
  const url = "https://github.com/owner/repo/actions/runs/1";
  const value: PullRequestDetailView = {
    ...detail,
    checks: [
      ...detail.checks,
      { name: "Browser tests", status: "failure", description: null, url },
    ],
  };
  const { container, rerender } = await renderUi(
    <div style={{ width: 900, height: 400 }}>{tab(value)}</div>,
  );
  const section = container.querySelector<HTMLElement>('section[aria-label="Checks"]')!;
  const failing = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Browser tests",
  )!;
  expect(section.checkVisibility()).toBe(false);
  expect(failing.checkVisibility()).toBe(true);
  await userEvent.click(failing);
  expect(state.openLink).toHaveBeenCalledWith(url);

  await rerender(<div style={{ width: 500, height: 400 }}>{tab(value)}</div>);
  expect(section.checkVisibility()).toBe(true);
  expect(failing.checkVisibility()).toBe(false);
});

it("posts from a comment box that stays at the bottom, then scrolls to the new comment", async () => {
  setup();
  // Its own URL: the tab remembers where each pull request was scrolled to.
  const value = {
    ...detail,
    url: "https://github.com/owner/repo/pull/2",
    body: "A long paragraph.\n\n".repeat(60),
  };
  const onRefresh = vi.fn();
  const panel = (shown: PullRequestDetailView) => (
    <div style={{ width: 900, height: 400 }}>
      {tab(shown, undefined, false, {
        onRefresh,
        onCommentAction: async () => ({ commentPosted: false }),
      })}
    </div>
  );
  await using screen = await renderUi(panel(value));
  const scroller = screen.container.querySelector<HTMLElement>(
    "[data-pull-request-summary-scroll]",
  )!;
  const box = screen.getByPlaceholder("Leave a comment");
  const gap = () =>
    scroller.getBoundingClientRect().bottom - box.element().getBoundingClientRect().bottom;
  expect(gap()).toBeGreaterThan(0);
  expect(gap()).toBeLessThan(60);

  await userEvent.type(box, "Looks good");
  await screen.getByRole("button", { name: "Comment", exact: true }).click();
  expect(state.update).toHaveBeenCalledWith({
    environmentId: "environment",
    input: expect.objectContaining({ number: 1, body: "Looks good" }),
  });
  await vi.waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
  await expect.element(box).toHaveValue("");
  expect(scroller.scrollTop).toBe(0);

  await screen.rerender(
    panel({
      ...value,
      commentCount: 1,
      comments: [
        {
          id: "posted",
          kind: "issue-comment",
          author: value.author,
          body: "Looks good",
          createdAt: "2026-09-02T00:00:00Z",
          url: null,
          path: null,
          reviewState: null,
        },
      ],
    }),
  );
  await expect.element(screen.getByText("Looks good")).toBeInViewport();
});

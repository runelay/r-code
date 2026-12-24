import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../test/render";
import { startMainAppLocationTracking } from "../components/sidebar/mainAppLocation";
import { SidebarInset, SidebarProvider } from "../components/ui/sidebar";
import { Route as SettingsRoute } from "./_chat.settings";

function createSettingsRouter() {
  const root = createRootRoute({
    component: () => (
      <SidebarProvider defaultOpen>
        <SidebarInset className="relative h-dvh">
          <Outlet />
        </SidebarInset>
      </SidebarProvider>
    ),
  });
  const chat = createRoute({ getParentRoute: () => root, id: "_chat" });
  const thread = createRoute({
    getParentRoute: () => chat,
    path: "/thread",
    component: () => <p>Thread</p>,
  });
  const settings = SettingsRoute.update({
    id: "/settings",
    path: "/settings",
    getParentRoute: () => chat,
  } as never);
  const pages = ["general", "appearance", "keybindings"].map((path) =>
    createRoute({
      getParentRoute: () => settings,
      path,
      component: () => <p>{`${path} page`}</p>,
    }),
  );
  return createRouter({
    routeTree: root.addChildren([
      chat.addChildren([thread, settings.addChildren(pages as never) as never]),
    ]),
    history: createMemoryHistory({ initialEntries: ["/thread"] }),
    disableGlobalCatchBoundary: true,
  });
}

it.each([{ width: 390 }, { width: 900 }])(
  "steps list → page → list → thread with Esc at $width px",
  async ({ width }) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 800);
    await using _viewport = {
      [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
    };
    const router = createSettingsRouter();
    await using _screen = await render(<RouterProvider router={router as never} />, {
      router: false,
    });
    await vi.waitFor(() => expect(router.state.status).toBe("idle"));
    using _tracking = { [Symbol.dispose]: startMainAppLocationTracking(router as never) };

    await router.navigate({ to: "/settings" } as never);
    const pane = page.getByRole("region", { name: "Settings", exact: true });
    await expect.element(pane).toBeVisible();
    await expect.element(page.getByRole("textbox", { name: "Search settings" })).toBeVisible();
    await expect.element(pane.getByRole("button", { name: /Voice/ })).toBeVisible();

    await pane.getByRole("button", { name: /^Keybindings/ }).click();
    await expect.element(page.getByText("keybindings page")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/settings"));

    await page.getByRole("textbox", { name: "Search settings" }).fill("shortcut");
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("textbox", { name: "Search settings" })).toHaveValue("");
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/thread"));
  },
);

it("returns to the thread from a deep link's close button", async () => {
  const router = createSettingsRouter();
  await using _screen = await render(<RouterProvider router={router as never} />, {
    router: false,
  });
  await vi.waitFor(() => expect(router.state.status).toBe("idle"));
  using _tracking = { [Symbol.dispose]: startMainAppLocationTracking(router as never) };
  await router.navigate({ to: "/settings/appearance" } as never);
  await expect.element(page.getByText("appearance page")).toBeVisible();
  await page.getByRole("button", { name: "Close settings" }).click();
  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/thread"));
});

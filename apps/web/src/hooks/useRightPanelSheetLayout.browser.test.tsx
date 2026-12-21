import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { act, render } from "../../test/render";
import { RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY } from "../rightPanelLayout";
import { useRightPanelSheetLayout } from "./useRightPanelSheetLayout";

function Layout({ workspace }: { workspace?: HTMLElement }) {
  return <output>{useRightPanelSheetLayout(workspace) ? "sheet" : "inline"}</output>;
}

it("keeps the sheet layout while an element is fullscreen and the viewport grows", async () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(900, 700);
  await using _viewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  let fullscreenElement: Element | null = null;
  Object.defineProperty(document, "fullscreenElement", {
    configurable: true,
    get: () => fullscreenElement,
  });
  using _fullscreen = {
    [Symbol.dispose]: () => {
      Reflect.deleteProperty(document, "fullscreenElement");
    },
  };
  await using screen = await render(<Layout />);
  const output = screen.getByRole("status");
  await expect.element(output).toHaveTextContent("sheet");

  await act(() => {
    fullscreenElement = document.body;
    document.dispatchEvent(new Event("fullscreenchange"));
  });
  const query = window.matchMedia(RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY);
  const queryChanged = new Promise((resolve) =>
    query.addEventListener("change", resolve, { once: true }),
  );
  await page.viewport(1400, 900);
  await act(() => queryChanged);
  expect(output.element().textContent).toBe("sheet");

  await act(() => {
    fullscreenElement = null;
    document.dispatchEvent(new Event("fullscreenchange"));
  });
  await expect.element(output).toHaveTextContent("inline");
});

it("switches layout when the workspace resizes without a window resize", async () => {
  const workspace = document.createElement("div");
  workspace.style.width = "1120px";
  document.body.append(workspace);
  using _workspace = { [Symbol.dispose]: () => workspace.remove() };
  await using screen = await render(<Layout workspace={workspace} />);
  const output = screen.getByRole("status");
  await expect.element(output).toHaveTextContent("inline");
  workspace.style.width = "920px";
  await expect.element(output).toHaveTextContent("sheet");
  workspace.style.width = "1120px";
  await expect.element(output).toHaveTextContent("inline");
});

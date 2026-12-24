import { expect, it } from "vite-plus/test";

import { VoicePreviewDomController } from "./voiceLivePreview";

it("streams words into one node, keeping spoken words and replacing revised ones", () => {
  const preview = new VoicePreviewDomController(document);
  const boundary = { before: "Oi", after: "", locale: "pt-BR" };
  const words = () => [...preview.element.querySelectorAll("[data-voice-word]")];

  expect(preview.update({ committed: "tudo ", tentative: "bom" }, boundary, true)).toBe(true);
  const [first] = words();
  expect(preview.element.textContent).toBe(" tudo bom");
  expect(words().map((word) => word.getAttribute("data-voice-word"))).toEqual([
    "committed",
    "tentative",
  ]);

  preview.update({ committed: "tudo bem", tentative: "" }, boundary, true);
  expect(preview.element.textContent).toBe(" tudo bem");
  expect(words()[0]).toBe(first);

  expect(preview.update(null, boundary, true)).toBe(false);
  expect(words()).toHaveLength(0);
});

import JSZip from "jszip";
import { describe, expect, it } from "vite-plus/test";

import { boundedArchive } from "./officeArchive";

describe("Document archive limits", () => {
  it("rejects excessive entries even when the archive reports a smaller count", async () => {
    const zip = new JSZip();
    for (let i = 0; i < 2049; i++) zip.file(`entry-${i}.txt`, "");
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const request = { type: "open", bytes, kind: "odt" } as const;
    await expect(boundedArchive(request)).rejects.toMatchObject({
      code: "archive-too-many-entries",
    });
    const view = new DataView(bytes);
    view.setUint16(bytes.byteLength - 22 + 8, 1, true);
    view.setUint16(bytes.byteLength - 22 + 10, 1, true);
    await expect(boundedArchive(request)).rejects.toMatchObject({
      code: "archive-too-many-entries",
    });
  });

  it("rejects uppercase .XML entries exceeding 8 MiB in office archives", async () => {
    const zip = new JSZip();
    zip.file("CONTENT.XML", new Uint8Array(8 * 1024 * 1024 + 1));
    const bytes = await zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" });
    await expect(boundedArchive({ type: "open", bytes, kind: "odt" })).rejects.toMatchObject({
      code: "office-too-large-expanded",
    });
  });
});

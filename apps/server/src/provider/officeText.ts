// oxlint-disable effecttsgo/node-builtin-import -- Runs in the isolated parser process.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { SaxesParser } from "saxes";
import * as Yauzl from "yauzl";

const MAX_EXPANDED = 64 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 1024 * 1024;
const MAX_ROWS = 10_000;
const MAX_COLUMNS = 512;
const MAX_CELLS = 200_000;

// oxlint-disable-next-line effecttsgo/extends-native-error -- Thrown and caught inside this parser to stop early; never reaches Effect.
class Truncated extends Error {}

interface Visitor {
  open?: (name: string, attributes: Record<string, string>) => void;
  close?: (name: string, value: string) => void;
}

function xmlEncoding(data: Uint8Array) {
  if ((data[0] === 0xff && data[1] === 0xfe) || (data[0] === 0x3c && data[1] === 0))
    return "utf-16le";
  if ((data[0] === 0xfe && data[1] === 0xff) || (data[0] === 0 && data[1] === 0x3c))
    return "utf-16be";
  return "utf-8";
}

async function openParts(zip: Yauzl.ZipFile) {
  if (zip.entryCount > 2048) throw new Error("Too many document parts");
  const parts = new Map<string, Yauzl.Entry>();
  let expanded = 0;
  for await (const entry of zip.eachEntry()) {
    expanded += entry.uncompressedSize;
    if (expanded > MAX_EXPANDED) throw new Error("Document expands past the size limit");
    if (entry.generalPurposeBitFlag & 1) throw new Error("Encrypted archive");
    if (/\.(xml|rels)$/i.test(entry.fileName)) parts.set(entry.fileName.toLowerCase(), entry);
  }

  const read = async (name: string, visitor: Visitor) => {
    const entry = parts.get(name.toLowerCase());
    if (!entry) return;
    parts.delete(name.toLowerCase());
    const parser = new SaxesParser({ xmlns: false });
    let depth = 0;
    let hidden = 0;
    let value: string | undefined;
    parser.on("doctype", () => {
      throw new Error("Unexpected document type declaration");
    });
    parser.on("opentag", (tag) => {
      if (++depth > 256) throw new Error("Document nesting limit");
      if (hidden) return;
      const local = tag.name.slice(tag.name.lastIndexOf(":") + 1);
      if (local === "del" || local === "moveFrom" || local === "rPh" || local === "Fallback") {
        hidden = depth;
        return;
      }
      if (local === "t" || local === "v") value = "";
      visitor.open?.(local, tag.attributes);
    });
    const addText = (text: string) => {
      if (value !== undefined) value += text;
    };
    parser.on("text", addText);
    parser.on("cdata", addText);
    parser.on("closetag", (tag) => {
      if (!hidden) {
        const local = tag.name.slice(tag.name.lastIndexOf(":") + 1);
        visitor.close?.(local, value ?? "");
        if (local === "t" || local === "v") value = undefined;
      }
      if (hidden === depth) hidden = 0;
      depth--;
    });
    let decoder: InstanceType<typeof TextDecoder> | undefined;
    for await (const bytes of await zip.openReadStreamPromise(entry)) {
      decoder ??= new TextDecoder(xmlEncoding(bytes));
      parser.write(decoder.decode(bytes, { stream: true }));
    }
    parser.write(decoder?.decode() ?? "").close();
  };

  const relationships = async (source: string) => {
    const targets = new Map<string, string>();
    const dir = NodePath.posix.dirname(source);
    await read(NodePath.posix.join(dir, "_rels", NodePath.posix.basename(source) + ".rels"), {
      open(name, { Id, Type, Target, TargetMode }) {
        if (name !== "Relationship" || !Target || TargetMode === "External") return;
        const path = NodePath.posix.resolve("/", dir, Target).slice(1);
        if (Id) targets.set(Id, path);
        if (Type) targets.set(Type.slice(Type.lastIndexOf("/") + 1), path);
      },
    });
    return targets;
  };
  return { parts, read, relationships };
}

function decodeXstring(value: string) {
  return value.replaceAll(
    /_x005[Ff]_(x[\dA-Fa-f]{4}_)|_x([\dA-Fa-f]{4})_/g,
    (_, literal?: string, hex?: string) =>
      literal ? `_${literal}` : String.fromCharCode(Number.parseInt(hex!, 16)),
  );
}

async function extract(zip: Yauzl.ZipFile, extension: string) {
  const { parts, read, relationships } = await openParts(zip);
  const main = (await relationships("")).get("officeDocument");
  let remaining = MAX_OUTPUT_BYTES;
  let text = "";
  let missingResults = false;
  let truncated = false;
  let rows = 0;
  let cells = 0;
  const append = (fragment: string) => {
    const size = Buffer.byteLength(fragment);
    if (size > remaining) {
      const bytes = Buffer.from(fragment.slice(0, remaining));
      text += new TextDecoder().decode(bytes.subarray(0, remaining), { stream: true });
      throw new Truncated();
    }
    text += fragment;
    remaining -= size;
  };
  const writeRow = (row: string[], first: boolean) => {
    if (++rows > MAX_ROWS) throw new Truncated();
    append("|");
    for (const cell of row) {
      if (++cells > MAX_CELLS) throw new Truncated();
      const content = (cell ?? "")
        .trim()
        .replaceAll("|", "\\|")
        .replaceAll(/[\r\n]+/g, "<br>");
      append(` ${content} |`);
    }
    append("\n");
    if (first) append("|" + " --- |".repeat(row.length) + "\n");
  };

  const story = async (path: string) => {
    let firstRow = true;
    let row: string[] = [];
    let cell: string | undefined;
    let paragraph = "";
    let blocks = 0;
    await read(path, {
      open(name) {
        if (name === "tbl") firstRow = true;
        if (name === "tc") cell = "";
        if (name === "br" || name === "cr") paragraph += "\n";
        if (name === "tab") paragraph += "\t";
      },
      close(name, value) {
        if (name === "t") paragraph += value;
        if (name === "p") {
          if (++blocks > MAX_ROWS) throw new Truncated();
          if (cell !== undefined) cell += paragraph + "\n";
          else if (paragraph.trim()) append(paragraph + "\n");
          paragraph = "";
        }
        if (name === "tc") {
          if (row.length === MAX_COLUMNS) throw new Truncated();
          row.push(cell ?? "");
          cell = undefined;
        }
        if (name === "tr") {
          writeRow(row, firstRow);
          firstRow = false;
          row = [];
        }
      },
    });
  };

  const workbook = async (workbookPath: string, targets: Map<string, string>) => {
    const strings: string[] = [];
    let shared = "";
    await read(targets.get("sharedStrings") ?? "xl/sharedStrings.xml", {
      close(name, value) {
        if (name === "t") shared += value;
        if (name === "si") {
          if (strings.length === MAX_CELLS) throw new Truncated();
          strings.push(decodeXstring(shared));
          shared = "";
        }
      },
    });
    const sheets: Array<{ name: string; path: string }> = [];
    await read(workbookPath, {
      open(name, attrs) {
        if (name !== "sheet") return;
        const path = targets.get(attrs["r:id"] ?? attrs.id ?? "");
        if (path) sheets.push({ name: attrs.name ?? "Untitled", path });
      },
    });
    for (const sheet of sheets) {
      if (!parts.has(sheet.path.toLowerCase())) continue;
      append(`\n## Sheet: ${decodeXstring(sheet.name).replaceAll(/[\t\r\n]+/g, " ")}\n`);
      let firstRow = true;
      let row: string[] = [];
      let column = 0;
      let type: string | undefined;
      let cell = "";
      let formula = false;
      await read(sheet.path, {
        open(name, attrs) {
          if (name !== "c") return;
          const letters = attrs.r?.match(/^[a-z]{1,3}/i)?.[0]?.toUpperCase();
          column = letters
            ? [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
            : row.length;
          if (column >= MAX_COLUMNS) throw new Truncated();
          type = attrs.t;
          cell = "";
          formula = false;
        },
        close(name, value) {
          if (name === "f") formula = true;
          if (name === "t") cell += decodeXstring(value);
          if (name === "v") {
            if (type === "s") cell = strings[Number(value)] ?? "";
            else if (type === "b") cell = value === "1" ? "TRUE" : "FALSE";
            else cell = decodeXstring(value);
          }
          if (name === "c") {
            if (formula && !cell) missingResults = true;
            row[column] = cell;
          }
          if (name === "row" && row.length) {
            writeRow(row, firstRow);
            firstRow = false;
            row = [];
          }
        },
      });
    }
  };

  try {
    if (extension === ".docx") {
      const path = main ?? "word/document.xml";
      const targets = await relationships(path);
      await story(path);
      for (const title of ["Footnotes", "Endnotes", "Comments"]) {
        const note = targets.get(title.toLowerCase()) ?? `word/${title.toLowerCase()}.xml`;
        if (!parts.has(note.toLowerCase())) continue;
        append(`\n## ${title}\n`);
        await story(note);
      }
    } else if (extension === ".xlsx") {
      const path = main ?? "xl/workbook.xml";
      await workbook(path, await relationships(path));
    } else {
      const path = main ?? "ppt/presentation.xml";
      const targets = await relationships(path);
      const slides: string[] = [];
      await read(path, {
        open(name, attrs) {
          if (name !== "sldId") return;
          const slide = targets.get(attrs["r:id"] ?? "");
          if (slide) slides.push(slide);
        },
      });
      for (const [index, slide] of slides.entries()) {
        if (!parts.has(slide.toLowerCase())) continue;
        append(`\n## Slide ${index + 1}\n`);
        await story(slide);
        const note = (await relationships(slide)).get("notesSlide");
        if (note && parts.has(note.toLowerCase())) {
          append("\nNotes:\n");
          await story(note);
        }
      }
    }
  } catch (error) {
    if (!(error instanceof Truncated)) throw error;
    truncated = true;
  }
  if (!text.trim()) throw new Error("No text extracted");
  const notes = [
    missingResults && "[Some formulas have no saved result and appear as empty cells.]",
    truncated && "[Extracted text truncated.]",
  ].filter(Boolean);
  return [text.trim(), ...notes].join("\n\n");
}

export async function extractOfficeText(path: string, extension: string) {
  if (![".docx", ".xlsx", ".pptx"].includes(extension))
    throw new Error("Unsupported document type");
  if ((await NodeFSP.stat(path)).size > 16 * 1024 * 1024) throw new Error("Document too large");
  const zip = await Yauzl.openPromise(path, {
    autoClose: false,
    validateEntrySizes: true,
    strictFileNames: true,
  });
  try {
    return await extract(zip, extension);
  } finally {
    zip.close();
  }
}

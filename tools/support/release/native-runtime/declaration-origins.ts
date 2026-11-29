import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { FileImage } from "./custody.ts";
import { declarationMap } from "./declaration-map.ts";
import type { Diagnostic, Packet } from "./type-contract.ts";

const runtime = "node_modules/@vizejs/native-runtime/";
const sourceFile = "src/host-contract.ts";
const oracleFile = "source-oracle/host-contract.ts";
interface Position {
  readonly line: number;
  readonly character: number;
}
interface Located extends Diagnostic {
  readonly startLocation: Position;
  readonly endLocation: Position;
}
export interface DeclarationAsset {
  readonly role: "installed" | "canonical" | "source-oracle";
  readonly file: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly contents: string;
}
export interface OriginReader {
  readonly files: readonly FileImage[];
  readonly installed: (file: string) => Buffer;
  readonly canonical: (file: string) => Buffer;
  readonly oracle: () => Buffer;
}

function position(value: unknown): asserts value is Position {
  assert(value && typeof value === "object");
  const point = value as Position;
  assert(Number.isSafeInteger(point.line) && point.line >= 0);
  assert(Number.isSafeInteger(point.character) && point.character >= 0);
}
function located(value: Diagnostic): asserts value is Located {
  const note = value as Diagnostic & { startLocation?: unknown; endLocation?: unknown };
  position(note.startLocation);
  position(note.endLocation);
  assert(Number.isSafeInteger(value.start) && Number.isSafeInteger(value.end));
  assert(value.start >= 0 && value.end > value.start);
}
function offset(lines: readonly string[], point: Position): number {
  assert(point.line < lines.length && point.character <= lines[point.line]!.length);
  return (
    lines.slice(0, point.line).reduce((sum, line) => sum + line.length + 1, 0) + point.character
  );
}

/** Retains complete raw packets; only authenticated SDK declaration origins may move. */
export function admitDeclarationOrigins(packet: Packet, reader: OriginReader) {
  const files = new Map(reader.files.map((file) => [file.file, file]));
  assert.equal(files.size, reader.files.length);
  const assets: DeclarationAsset[] = [];
  const read = (file: string, installed: boolean) => {
    const expected = files.get(file);
    assert(expected, "original GNU receipt must own every declaration asset");
    const bytes = installed ? reader.installed(file) : reader.canonical(file);
    assert(bytes.byteLength <= 1024 * 1024);
    const actual = {
      bytes: bytes.byteLength,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
    assert.deepEqual(actual, { bytes: expected.bytes, sha256: expected.sha256 }, file);
    const text = bytes.toString("utf8");
    assert.deepEqual(Buffer.from(text), bytes, "authentic UTF-8 declaration assets required");
    assets.push({ role: installed ? "installed" : "canonical", file, ...actual, contents: text });
    return text;
  };
  const authored = read(sourceFile, false);
  assert.equal(read(sourceFile, true), authored);
  const oracle = reader.oracle();
  assert.deepEqual(oracle, Buffer.from(authored), "source facade must retain canonical bytes");
  assets.push({
    role: "source-oracle",
    file: oracleFile,
    bytes: oracle.byteLength,
    sha256: createHash("sha256").update(oracle).digest("hex"),
    contents: authored,
  });
  const sourceLines = authored.split("\n");
  const origins: { raw: Diagnostic; mapped: Diagnostic; declaration: string; map: string }[] = [];
  const prepared = new Map<
    string,
    { lines: string[]; points: ReturnType<typeof declarationMap> }
  >();
  function related(note: Diagnostic): Diagnostic {
    let mapped = note;
    if (note.file?.startsWith(runtime)) {
      located(note);
      const file = note.file.slice(runtime.length);
      assert(/^dist\/[A-Za-z0-9_-]+\.d\.mts$/u.test(file), "owned declaration notes required");
      let selected = prepared.get(file);
      if (!selected) {
        const text = read(file, true);
        const basename = file.slice("dist/".length);
        const mapFile = file + ".map";
        assert(text.endsWith(`\n//# sourceMappingURL=${basename}.map`));
        const lines = text.split("\n");
        selected = {
          lines,
          points: declarationMap(read(mapFile, true), basename, lines, new Set(files.keys())),
        };
        prepared.set(file, selected);
      }
      const { lines, points } = selected;
      assert.equal(note.startLocation.line, note.endLocation.line);
      assert.equal(offset(lines, note.startLocation), note.start);
      assert.equal(offset(lines, note.endLocation), note.end);
      assert(/^[A-Za-z_$][A-Za-z0-9_$]*$/u.test(note.text));
      assert.equal(
        lines[note.startLocation.line]!.slice(
          note.startLocation.character,
          note.endLocation.character,
        ),
        note.text,
      );
      const original = points.get(`${note.startLocation.line}:${note.startLocation.character}`);
      assert(original, "related identifier needs an exact original mapping");
      assert.equal(original.source, sourceFile, "only the owned public prop contract may map");
      assert.equal(
        lines[note.startLocation.line],
        sourceLines[original.line],
        "the complete declaration line must retain source bytes",
      );
      assert.equal(original.column, note.startLocation.character);
      const startLocation = { line: original.line, character: original.column };
      const endLocation = { line: original.line, character: original.column + note.text.length };
      const start = offset(sourceLines, startLocation);
      const end = offset(sourceLines, endLocation);
      assert.equal(authored.slice(start, end), note.text);
      const originalNote: Located = {
        ...note,
        file: oracleFile,
        start,
        end,
        startLocation,
        endLocation,
      };
      mapped = originalNote;
      origins.push({ raw: note, mapped, declaration: file, map: file + ".map" });
    }
    return {
      ...mapped,
      ...(note.relatedInformation
        ? { relatedInformation: note.relatedInformation.map(related) }
        : {}),
    };
  }
  const installed: Packet = {
    ...packet,
    diagnostics: packet.diagnostics.map((diagnostic) => ({
      ...diagnostic,
      ...(diagnostic.relatedInformation
        ? { relatedInformation: diagnostic.relatedInformation.map(related) }
        : {}),
    })),
  };
  assert(origins.length > 0, "the live negative contract must retain its SDK declaration notes");
  return { installed, origins, assets };
}

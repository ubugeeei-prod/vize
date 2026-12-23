import type { ChildProcess } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  answeredRequest,
  readTranscript,
} from "../../../../../tests/editor-conformance/support/transcript.ts";
import type { Range } from "../lsp-five-case-findings.ts";
import { applyEdit, type Diagnostic, type LspStep } from "../lsp-five-case.ts";
import type { EditorFile, EditorLook, EditorSession, Ended } from "./window.ts";

const TIMEOUT_MS = 60_000;

/** What a reader sees as one character, which is how far one key moves; a CRLF is one. */
export const letters = (text: string) => [...new Intl.Segmenter("en").segment(text)].length;

/** The keys of an editor that has no interface to ask it anything. */
export interface Typist {
  name: string;
  version: () => Promise<string>;
  /** Resolves once the editor takes keys. */
  ready: (waitFor: WaitFor) => Promise<void>;
  open: (file: string, name: string) => Promise<void>;
  replace: (text: string, edit: NonNullable<LspStep["edit"]>) => Promise<void>;
  /** Asks for the hover `before` characters into a zero-based line. */
  hover: (line: number, before: number) => Promise<void>;
  dismiss: () => Promise<void>;
  close: () => Promise<void>;
  quit: () => Promise<void>;
  /** The text the editor holds for a file, if it does not keep every byte. */
  holds?: (text: string) => string;
}
type WaitFor = <T>(
  label: string,
  probe: () => T | undefined | false,
  seen?: () => unknown,
) => Promise<T>;

type Transcript = ReturnType<typeof readTranscript>;

interface OpenDocument {
  uri: string;
  language: string;
  version: number;
  text: string;
}

/** The open document as Helix told the server: every change it sent, applied in order. */
function document(entries: Transcript, name: string): OpenDocument | undefined {
  let found: OpenDocument | undefined;
  for (const { dir, msg } of entries) {
    if (dir !== "c2s") continue;
    const params = msg?.params;
    if (
      msg?.method === "textDocument/didOpen" &&
      decodeURIComponent(params.textDocument.uri).endsWith(name)
    ) {
      const { uri, languageId, version, text } = params.textDocument;
      found = { uri, language: languageId, version, text };
    }
    if (found && msg?.method === "textDocument/didChange" && params.textDocument.uri === found.uri)
      found = {
        ...found,
        version: params.textDocument.version,
        text: params.contentChanges.reduce(
          (text: string, change: { range?: Range; text: string }) =>
            change.range
              ? applyEdit(text, { range: change.range, text: change.text })
              : change.text,
          found.text,
        ),
      };
  }
  return found;
}

/** Plays the files by keystrokes, and reads what the editor and the server told each other. */
export async function playTyped(
  { at }: EditorSession,
  app: string,
  files: EditorFile[],
  editor: ChildProcess,
  typist: Typist,
): Promise<Ended> {
  const said: Buffer[] = [];
  editor.stdout?.on("data", (chunk: Buffer) => said.push(chunk));
  editor.stderr?.on("data", (chunk: Buffer) => said.push(chunk));
  const ended = new Promise<Ended>((resolve) => {
    editor.on("close", (status, signal) =>
      resolve({ status, signal, output: Buffer.concat(said).toString("utf8") }),
    );
  });
  const transcript = () => readTranscript(at("transcript.jsonl"));
  const log = () => readFileSync(at("server.log"), "utf8");
  const holds = typist.holds ?? ((text: string) => text);
  const waitFor: WaitFor = async (label, probe, seen = () => "") => {
    const deadline = Date.now() + TIMEOUT_MS;
    for (;;) {
      const found = probe();
      if (found !== undefined && found !== false) return found;
      if (editor.exitCode !== null)
        throw new Error(`${typist.name} ended while waiting for ${label}`);
      if (Date.now() > deadline)
        throw new Error(`timed out waiting for ${label} ${JSON.stringify(seen())}`);
      await sleep(50);
    }
  };

  const look = async (name: string, wanted: string): Promise<EditorLook> => {
    const open = await waitFor(
      `the text of ${name}`,
      () => {
        const seen = document(transcript(), name);
        return seen?.text === wanted && seen;
      },
      () => ({ wanted, seen: document(transcript(), name)?.text }),
    );
    const { uri, version, text, language } = open;
    await waitFor(`the result for ${name} version ${version}`, () =>
      log().includes(`sent collected diagnostics for ${uri} version ${version}\n`),
    );
    // The answer to a later request follows every queued publication.
    const lines = text.split("\n");
    const line = lines.findIndex((value) => value.includes("@shared/label"));
    const before = lines[line]!.slice(0, lines[line]!.indexOf("label"));
    const mark = transcript().length;
    await typist.hover(line, letters(before));
    const { message } = await waitFor("the hover answer", () =>
      answeredRequest(transcript(), "textDocument/hover", mark),
    );
    await typist.dismiss();
    const published = transcript().findLast(
      ({ dir, msg }) =>
        dir === "s2c" &&
        msg?.method === "textDocument/publishDiagnostics" &&
        msg.params.uri === uri &&
        msg.params.version === version,
    );
    if (!published) throw new Error(`version ${version} of ${name} was never published`);
    const diagnostics = published.msg!.params.diagnostics as Diagnostic[];
    return {
      uri,
      version,
      text,
      language,
      hover: message.result?.contents?.value ?? null,
      diagnostics,
    };
  };

  const looks: EditorLook[][] = [];
  let failure: string | null = null;
  try {
    await typist.ready(waitFor);
    for (const { file, steps } of files) {
      const saved = readFileSync(file, "utf8");
      const name = path.relative(app, file);
      await typist.open(file, name);
      const seen = [await look(name, holds(saved))];
      for (const [index, { edit, text }] of steps.entries()) {
        if (!edit) continue;
        await typist.replace(holds(steps[index - 1]!.text), edit);
        seen.push(await look(name, holds(text)));
      }
      if (readFileSync(file, "utf8") !== saved) throw new Error(`an edit was saved: ${file}`);
      looks.push(seen);
      await typist.close();
    }
    await typist.quit();
    await Promise.race([ended, sleep(30_000)]);
    if (editor.exitCode === null) throw new Error(`${typist.name} did not quit`);
  } catch (error) {
    failure = String(error);
    editor.kill("SIGKILL");
  }
  writeFileSync(
    at("report.json"),
    JSON.stringify({ editor: await typist.version(), files: looks, failure }),
  );
  return ended;
}

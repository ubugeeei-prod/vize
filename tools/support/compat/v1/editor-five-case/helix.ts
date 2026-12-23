import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { userLanguages } from "../../../../../tests/editor-conformance/drivers/helix.ts";
import { type LspStep, offsetAt } from "../lsp-five-case.ts";
import { letters, playTyped } from "./typed.ts";
import {
  checkout,
  inEditor,
  run,
  type EditorFile,
  type EditorSession,
  type EditorWindow,
  type Ended,
} from "./window.ts";

const ESCAPE = "\x1b";
const ENTER = "\r";

/** Pasted text reaches the document as it is, without completion or indentation. */
const paste = (text: string) => `${ESCAPE}[200~${text}${ESCAPE}[201~`;

/** The keys that replace one range, from normal mode and back to it. */
function keysFor(text: string, edit: NonNullable<LspStep["edit"]>): string[] {
  const { start } = edit.range;
  const from = offsetAt(text, start);
  const replaced = letters(text.slice(from, offsetAt(text, edit.range.end)));
  const before = letters(text.split("\n")[start.line]!.slice(0, start.character));
  return [
    `:${start.line + 1}${ENTER}`,
    `gh${before > 0 ? `${before}l` : ""}`,
    ...(replaced > 0 ? [`v${replaced > 1 ? `${replaced - 1}l` : ""}`, "d"] : []),
    ...(edit.text ? ["i", paste(edit.text), ESCAPE] : []),
  ];
}

/** Opens one application in real Helix, in a terminal, and plays the files by keystrokes. */
export function playInHelix(
  server: string,
  app: string,
  files: EditorFile[],
): Promise<EditorWindow> {
  return inEditor(server, files, async (session) => {
    const { at } = session;
    mkdirSync(at("config/helix"), { recursive: true });
    writeFileSync(
      at("config/helix/languages.toml"),
      userLanguages(undefined, { editor: true, ecosystem: true, lint: true, typecheck: true }),
    );
    // Only what a key asks for: nothing is typed or requested on its own.
    writeFileSync(
      at("config/helix/config.toml"),
      "[editor]\nauto-completion = false\nauto-pairs = false\n\n[editor.lsp]\nauto-signature-help = false\ndisplay-inlay-hints = false\n",
    );
    return playWithKeys(session, app, files);
  });
}

async function playWithKeys(
  session: EditorSession,
  app: string,
  files: EditorFile[],
): Promise<Ended> {
  const { at, env } = session;
  const hx = process.env.VIZE_TEST_HELIX_PATH ?? "hx";
  const screen = at("screen.log");
  const editor = spawn(
    process.execPath,
    [
      path.join(checkout, "tests/editor-conformance/drivers/pty-bridge.ts"),
      "--cols",
      "160",
      "--rows",
      "50",
      "--screen",
      screen,
      "--",
      hx,
    ],
    {
      cwd: app,
      env: {
        ...env,
        TERM: "xterm-256color",
        XDG_CONFIG_HOME: at("config"),
        XDG_CACHE_HOME: at("cache"),
        XDG_DATA_HOME: at("data"),
      },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  const keys = async (sequence: string) => {
    editor.stdin.write(sequence);
    // Helix must tell a lone Escape from the start of an Alt chord.
    await sleep(sequence.endsWith(ESCAPE) ? 300 : 100);
  };
  return playTyped(session, app, files, editor, {
    name: "Helix",
    version: () => version(hx),
    // Before Helix draws, the terminal still turns Enter into another key.
    ready: async (waitFor) => {
      await waitFor(
        "the first screen",
        () => existsSync(screen) && readFileSync(screen).includes("NOR"),
      );
      await sleep(500);
    },
    open: (_, name) => keys(`:open "${name}"${ENTER}`),
    replace: async (text, edit) => {
      for (const key of keysFor(text, edit)) await keys(key);
    },
    hover: async (line, before) => {
      await keys(`:${line + 1}${ENTER}`);
      await keys(`gh${before}l`);
      await keys(" k");
    },
    dismiss: () => keys(ESCAPE),
    close: () => keys(`:buffer-close!${ENTER}`),
    quit: () => keys(`:quit-all!${ENTER}`),
  });
}

/** The version Helix gives itself. */
async function version(hx: string): Promise<string> {
  const { output } = await run(hx, ["--version"], { env: process.env, timeout: 30_000 });
  return /^helix (\S+)/mu.exec(output)?.[1] ?? output;
}

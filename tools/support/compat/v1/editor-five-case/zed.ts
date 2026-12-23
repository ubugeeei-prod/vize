import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { prepareReleaseZedProfile } from "../../../../../tests/editor-conformance/release-zed-settings.ts";
import { offsetAt } from "../lsp-five-case.ts";
import { letters, playTyped } from "./typed.ts";
import { inEditor, run, type EditorFile, type EditorWindow } from "./window.ts";

/** Only what a key asks for: Zed changes, saves and requests nothing on its own. */
const SETTINGS = {
  session: { trust_all_worktrees: true, restore_unsaved_buffers: true },
  restore_on_startup: "none",
  telemetry: { diagnostics: false, metrics: false },
  auto_update: false,
  autosave: "off",
  format_on_save: "off",
  remove_trailing_whitespace_on_save: false,
  ensure_final_newline_on_save: false,
  auto_indent: "none",
  auto_indent_on_paste: false,
  use_autoclose: false,
  use_auto_surround: false,
  linked_edits: false,
  show_completions_on_input: false,
  auto_signature_help: false,
  inlay_hints: { enabled: false },
  cursor_blink: false,
  confirm_quit: false,
  auto_install_extensions: { vize: false, vue: false },
  auto_update_extensions: { vize: false, vue: false },
  languages: {
    "Vue.js": { language_servers: ["vize"] },
    "Art Vue": { language_servers: ["vize"] },
  },
  lsp: {
    vize: {
      initialization_options: { editor: true, ecosystem: true, lint: true, typecheck: true },
    },
  },
};
/** Keys that act on whole characters and lines, whatever the text around them is. */
const KEYMAP = [
  {
    context: "Editor && mode == full",
    bindings: {
      f5: "editor::MoveToBeginning",
      f6: "editor::MoveDown",
      f7: "editor::MoveRight",
      f8: "editor::SelectRight",
      f9: "editor::Backspace",
      f10: "editor::Paste",
      f11: "editor::Hover",
      f12: "editor::Cancel",
    },
  },
  {
    bindings: {
      // The edits are thrown away, so Zed must not ask whether to save them.
      "ctrl-alt-w": ["pane::CloseActiveItem", { save_intent: "skip" }],
      "ctrl-alt-q": "zed::Quit",
    },
  },
];

/** Opens one application in real Zed, on an X display, and plays the files by keystrokes. */
export function playInZed(server: string, app: string, files: EditorFile[]): Promise<EditorWindow> {
  const zed = process.env.VIZE_TEST_ZED_PATH ?? "zed";
  const packaged = process.env.VIZE_TEST_ZED_EXTENSION ?? "";
  return inEditor(server, files, async (session) => {
    const { at } = session;
    const { userData } = prepareReleaseZedProfile(at("zed"), packaged, at("evidence"));
    const config = `${userData}/config`;
    mkdirSync(config, { recursive: true });
    writeFileSync(`${config}/settings.json`, JSON.stringify(SETTINGS));
    writeFileSync(`${config}/keymap.json`, JSON.stringify(KEYMAP));
    const env = { ...session.env, ZED_ALLOW_EMULATED_GPU: "1" };
    const x = (...args: string[]) => execFileSync("xdotool", args, { env, encoding: "utf8" });
    const press = async (key: string, times = 1) => {
      const keys = Array.from({ length: times }, () => key);
      if (times > 0) x("key", "--clearmodifiers", "--delay", "15", ...keys);
      await sleep(120);
    };
    const goTo = async (line: number, before: number) => {
      await press("F5");
      await press("F6", line);
      await press("F7", before);
    };
    const editor = spawn(zed, ["--foreground", "--user-data-dir", userData, app], {
      cwd: app,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return playTyped(session, app, files, editor, {
      name: "Zed",
      // Zed keeps a file's line ending aside, and shows the server LF alone.
      holds: (text) => text.replaceAll("\r\n", "\n"),
      version: async () => {
        const { output } = await run(zed, ["--version"], { env, timeout: 30_000 });
        return /^Zed (\d\S*)/mu.exec(output)?.[1] ?? output;
      },
      ready: async (waitFor) => {
        const window = await waitFor("the first window", () => {
          try {
            return x("search", "--onlyvisible", "--name", ".").trim().split("\n").at(-1);
          } catch {
            return undefined;
          }
        });
        // No window manager runs here, so nothing else gives the window the keys.
        x("windowfocus", "--sync", window);
        await sleep(2_000);
      },
      open: async (file) => {
        // The running editor opens the file itself, as it does from a terminal.
        await run(zed, ["--user-data-dir", userData, file], { env, timeout: 30_000 });
        await sleep(1_000);
      },
      replace: async (text, edit) => {
        const { start, end } = edit.range;
        const from = offsetAt(text, start);
        await goTo(start.line, letters(text.split("\n")[start.line]!.slice(0, start.character)));
        await press("F8", letters(text.slice(from, offsetAt(text, end))));
        if (edit.text) {
          // xclip stays to serve the paste, so its output must not hold this process.
          execFileSync("xclip", ["-selection", "clipboard"], {
            env,
            input: edit.text,
            stdio: ["pipe", "ignore", "ignore"],
          });
          await press("F10");
        } else await press("F9");
      },
      hover: async (line, before) => {
        await goTo(line, before);
        await press("F11");
      },
      dismiss: () => press("F12"),
      close: () => press("ctrl+alt+w"),
      quit: () => press("ctrl+alt+q"),
    });
  });
}

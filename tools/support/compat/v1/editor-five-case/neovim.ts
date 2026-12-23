import path from "node:path";
import { checkout, inEditor, run, type EditorFile, type EditorWindow } from "./window.ts";

/** Opens one application in headless Neovim with only the packaged plugin. */
export function playInNeovim(
  server: string,
  app: string,
  files: EditorFile[],
): Promise<EditorWindow> {
  const plugin = path.join(checkout, "editors/nvim");
  const suite = path.join(import.meta.dirname, "neovim-suite.lua");
  const quoted = (file: string) => file.replaceAll(" ", "\\ ");
  return inEditor(server, files, ({ at, env }) =>
    run(
      process.env.VIZE_TEST_NVIM_PATH ?? "nvim",
      [
        "--headless",
        "-u",
        "NONE",
        "-i",
        "NONE",
        "-n",
        "--cmd",
        `set runtimepath^=${quoted(plugin)}`,
        "-c",
        `luafile ${quoted(suite)}`,
      ],
      {
        cwd: app,
        env: {
          ...env,
          XDG_CONFIG_HOME: at("config"),
          XDG_DATA_HOME: at("data"),
          XDG_STATE_HOME: at("state"),
        },
        timeout: 480_000,
      },
    ),
  );
}

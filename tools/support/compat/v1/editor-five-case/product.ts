import { serverVersion, type LspProduct } from "../lsp-five-case-receipts.ts";
import { playInHelix } from "./helix.ts";
import { playInNeovim } from "./neovim.ts";
import { playInVsCode } from "./vscode.ts";
import type { EditorFile, EditorWindow } from "./window.ts";

/**
 * Where an editor's diagnostics are read. Helix has no interface to ask what it
 * shows, so its rows hold what its client received for the document it held.
 */
export type Observation = "applied by the editor" | "received by the editor";

/** An editor that plays the files, at the version this repository pins for it. */
export interface EditorHost {
  name: string;
  version: string;
  observes: Observation;
  play: (
    server: string,
    app: string,
    files: EditorFile[],
    packages: string[],
  ) => Promise<EditorWindow>;
}
export interface EditorProduct extends LspProduct {
  hosts: Record<string, EditorHost>;
}

const VSCODE: EditorHost = {
  name: "VS Code",
  version: "1.107.1",
  observes: "applied by the editor",
  play: playInVsCode,
};
const NEOVIM: EditorHost = {
  name: "Neovim",
  version: "0.11.4",
  observes: "applied by the editor",
  play: playInNeovim,
};
const HELIX: EditorHost = {
  name: "Helix",
  version: "25.07.1",
  observes: "received by the editor",
  play: playInHelix,
};

/** The version of a capture names every editor that played it. */
export const inEditors = (server: string, hosts: EditorProduct["hosts"]) =>
  `${server} in ${Object.values(hosts)
    .map(({ name, version }) => `${name} ${version}`)
    .join(", ")}`;

function product(id: string, kinds: LspProduct["kinds"], hosts: EditorProduct["hosts"]) {
  return {
    id,
    kinds,
    hosts,
    version: ({ version }: { version: string }) => inEditors(serverVersion(version), hosts),
    exit: { editor: 0, signal: null, servers: [0] },
  } satisfies EditorProduct;
}

/** Standalone JSX and TSX with JSX type checking on, which only VS Code routes to Vize. */
export const VSCODE_JSX: EditorProduct = product(
  "vscode-jsx-tsx",
  { "jsx-jsx-typecheck": "jsx", "tsx-jsx-typecheck": "tsx" },
  { vscode: VSCODE },
);

/** The files every advertised editor opens. Zed, Vim and Emacs are advertised but play none yet. */
export const SHIPPED_EDITORS: EditorProduct = {
  ...product(
    "shipped-editors",
    { vue: "vue", "art-vue": "art-vue" },
    { vscode: VSCODE, neovim: NEOVIM, helix: HELIX },
  ),
  notDriven: ["Zed", "Vim", "Emacs"],
};

export const EDITOR_PRODUCTS: Record<string, EditorProduct> = {
  "vscode-jsx": VSCODE_JSX,
  "shipped-editors": SHIPPED_EDITORS,
};

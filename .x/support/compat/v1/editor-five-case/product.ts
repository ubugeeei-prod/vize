import { serverVersion, type LspProduct } from "../lsp-five-case-receipts.ts";
import { playInVsCode } from "./vscode.ts";
import type { EditorFile, EditorWindow } from "./window.ts";

/** An editor that plays the files, at the version this repository pins for it. */
export interface EditorHost {
  name: string;
  version: string;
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

const VSCODE: EditorHost = { name: "VS Code", version: "1.107.1", play: playInVsCode };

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

export const EDITOR_PRODUCTS: Record<string, EditorProduct> = {
  "vscode-jsx": VSCODE_JSX,
};

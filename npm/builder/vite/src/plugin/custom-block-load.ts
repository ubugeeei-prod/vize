import fs from "node:fs";
import path from "node:path";
import { classifyVitePluginRequest } from "@vizejs/native";

import { parseCustomBlockQuery } from "../custom-blocks.ts";
import type { CustomBlockInfo } from "../sfc-types.ts";
import { getCompiledStyleSource } from "./load-style.ts";
import { withoutVerbatimPrefix } from "./path-identity.ts";
import { isServedFileAllowed } from "./served-files.ts";
import type { VizePluginState } from "./state.ts";

export interface CustomBlockLoadOptions {
  ssr?: boolean;
  addWatchFile?: (file: string) => void;
}

/**
 * Raw source for `?vue&type=<block>&index=N`, or `null` when `id` is not a
 * custom-block query. Style, script, and template queries stay on their own
 * paths. A `src` block's module is that file, which is read and watched; an
 * owner SFC still answers the request form earlier versions emitted.
 */
export function loadCustomBlock(
  state: VizePluginState,
  id: string,
  options?: CustomBlockLoadOptions,
): { code: string; map: null } | null {
  const query = parseCustomBlockQuery(id);
  if (!query) return null;
  const request = classifyVitePluginRequest(id);
  const ssr = !!options?.ssr;
  if (query.src && !ownsSrcBlock(state, request, query.index, ssr)) {
    const file = getCustomBlockRequestFile(state, id.slice(0, id.indexOf("?")).replace(/^\0/, ""));
    return readSrcFile(state, file, `<${query.type} src>`, ssr, options?.addWatchFile);
  }
  if (!request.isVueSfcPath) return null;

  const owner = getCustomBlockRequestFile(state, request.path);
  // Vite's own load then answers for an owner its `server.fs` rules refuse.
  if (!isServedFileAllowed(state, owner, ssr)) return null;
  const compiled = getCompiledStyleSource(state, owner, ssr);
  const block = compiled?.customBlocks?.[query.index];
  if (!block) return { code: "", map: null };
  if (block.src) return loadSrcBlock(state, owner, block, query.type, ssr, options?.addWatchFile);
  return { code: block.content, map: null };
}

/** The SFC a request names holds a `src` block at `index`: a request of earlier versions. */
function ownsSrcBlock(
  state: VizePluginState,
  request: ReturnType<typeof classifyVitePluginRequest>,
  index: number,
  ssr: boolean,
): boolean {
  if (!request.isVueSfcPath) return false;
  const compiled = getCompiledStyleSource(
    state,
    getCustomBlockRequestFile(state, request.path),
    ssr,
  );
  return !!compiled?.customBlocks?.[index]?.src;
}

export function getCustomBlockRequestFile(state: VizePluginState, requestPath: string): string {
  const owner = requestPath.startsWith("/@fs/") ? requestPath.slice("/@fs".length) : requestPath;
  if (owner.startsWith("/") && !fs.existsSync(owner)) {
    const projectPath = path.resolve(state.root, owner.slice(1));
    if (fs.existsSync(projectPath)) return projectPath;
  }
  return owner;
}

function loadSrcBlock(
  state: VizePluginState,
  owner: string,
  block: CustomBlockInfo,
  blockType: string,
  ssr: boolean,
  addWatchFile: ((file: string) => void) | undefined,
): { code: string; map: null } {
  const blockPath = withoutVerbatimPrefix(path.resolve(path.dirname(owner), block.src ?? ""));
  const label = `<${blockType} src="${block.src}">`;
  return readSrcFile(state, blockPath, label, ssr, addWatchFile, ` in ${owner}`);
}

/** The raw text of a custom block's `src` file, which the dev server must be allowed to read. */
function readSrcFile(
  state: VizePluginState,
  file: string,
  label: string,
  ssr: boolean,
  addWatchFile: ((file: string) => void) | undefined,
  where = "",
): { code: string; map: null } {
  if (!isServedFileAllowed(state, file, ssr)) {
    throw new Error(
      `[vize] Custom block ${label} is outside the files the dev server may read (resolved: ${file})${where}. See Vite's server.fs.allow.`,
    );
  }
  addWatchFile?.(file);
  state.server?.watcher.add(file);
  try {
    return { code: fs.readFileSync(file, "utf8"), map: null };
  } catch {
    throw new Error(`[vize] Custom block ${label} not found (resolved: ${file})${where}`);
  }
}

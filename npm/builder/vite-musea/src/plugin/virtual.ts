import type { ResolvedMuseaToolbarControl } from "../toolbar.js";
/**
 * Virtual module handling for the Musea Vite plugin.
 *
 * Contains `resolveId`, `load`, and `handleHotUpdate` hooks that
 * manage virtual modules for gallery, manifest, preview, and art files.
 */

import fs from "node:fs";
import path from "node:path";
import type { ModuleNode } from "vite";

import type { ArtFileInfo } from "../types/index.js";
import type { MuseaVueVersion } from "../types/plugin.js";

import { generateGalleryModule } from "../gallery/module.js";
import { generatePreviewModule } from "../preview/index.js";
import { generateManifestModule } from "../manifest.js";
import { generateArtModule } from "../art-module.js";
import { variantCompileError } from "../art-variant-error.js";
import { compileVariantSfc } from "../art-variant-sfc.js";
import { generateSharedSetupModule, sharedBindingNames } from "../art-shared-setup.js";
import { parseScriptSetupForArt } from "../art-module.js";
import { variantComponentNames } from "../variant-bindings.js";
import { loadArtStyle, parseArtStyleRequest } from "../art-style-module.js";
import { loadInlineArtCustomBlock } from "./inline-art-query.js";

// Virtual module prefixes
const VIRTUAL_MUSEA_PREFIX = "\0musea:";
const VIRTUAL_GALLERY = "\0musea-gallery";
const VIRTUAL_MANIFEST = "\0musea-manifest";

export { VIRTUAL_MUSEA_PREFIX, VIRTUAL_GALLERY, VIRTUAL_MANIFEST };

/**
 * Shared state required by virtual module hooks.
 */
export interface VirtualModuleState {
  basePath: string;
  inlineArt: boolean;
  artFiles: Map<string, ArtFileInfo>;
  resolvedPreviewCss: string[];
  resolvedPreviewSetup: string | null;
  toolbar?: ResolvedMuseaToolbarControl[];
  getConfigRoot: () => string;
  getScanRoots: () => string[];
  getVueVersion: () => MuseaVueVersion | undefined;
  getServer: () => {
    moduleGraph: { idToModuleMap: Map<string, ModuleNode> };
  } | null;
  processArtFile: (filePath: string) => Promise<void>;
}

/**
 * Recover a variant name from a virtual module id.
 *
 * `generateArtModule` percent-encodes it, so a hand-written import with an
 * invalid escape still falls back to the raw text instead of throwing a
 * `URIError` out of `load`.
 */
export function decodeVariantName(encoded: string): string {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return encoded;
  }
}

export function createResolveId(state: VirtualModuleState) {
  return function resolveId(id: string): string | null {
    const root = state.getConfigRoot();

    const styleRequest = parseArtStyleRequest(id);
    if (styleRequest && state.artFiles.has(styleRequest.filePath)) {
      return id.startsWith("\0") ? id : `\0${id}`;
    }

    if (id === VIRTUAL_GALLERY) {
      return VIRTUAL_GALLERY;
    }
    if (id === VIRTUAL_MANIFEST) {
      return VIRTUAL_MANIFEST;
    }
    // Handle virtual:musea-preview: prefix for preview modules
    if (id.startsWith("virtual:musea-preview:")) {
      return "\0musea-preview:" + id.slice("virtual:musea-preview:".length);
    }
    // One module per variant, compiled through the SFC pipeline (#3857). Each
    // one is a complete module with its own default export, so they cannot be
    // concatenated into the art module.
    if (id.startsWith("virtual:musea-variant:")) {
      return "\0musea-variant:" + id.slice("virtual:musea-variant:".length) + "?musea-virtual";
    }
    // One shared setup instance for art files that opt out of per-variant
    // isolation, so `scriptSetupIsolated: false` keeps meaning one instance.
    if (id.startsWith("virtual:musea-shared:")) {
      return "\0musea-shared:" + id.slice("virtual:musea-shared:".length) + "?musea-virtual";
    }
    // Handle virtual:musea-art: prefix for preview modules
    // Append ?musea-virtual to prevent other plugins (e.g. unplugin-vue-i18n)
    // from treating .vue-ending virtual IDs as Vue SFC files
    if (id.startsWith("virtual:musea-art:")) {
      const artPath = id.slice("virtual:musea-art:".length);
      if (state.artFiles.has(artPath)) {
        return "\0musea-art:" + artPath + "?musea-virtual";
      }
    }
    if (id.endsWith(".art.vue")) {
      const resolved = path.resolve(root, id);
      if (state.artFiles.has(resolved)) {
        return VIRTUAL_MUSEA_PREFIX + resolved + "?musea-virtual";
      }
    }
    // Inline art: resolve .vue files that have <art> blocks
    if (state.inlineArt && id.endsWith(".vue") && !id.endsWith(".art.vue")) {
      const resolved = path.resolve(root, id);
      if (state.artFiles.has(resolved)) {
        return VIRTUAL_MUSEA_PREFIX + resolved + "?musea-virtual";
      }
    }
    return null;
  };
}

export function createLoad(state: VirtualModuleState) {
  return function load(id: string): string | null {
    const inlineArtBlock = loadInlineArtCustomBlock(state, id);
    if (inlineArtBlock !== null) return inlineArtBlock;
    const styleRequest = parseArtStyleRequest(id);
    if (styleRequest) {
      return loadArtStyle(state.artFiles.get(styleRequest.filePath), styleRequest);
    }
    if (id === VIRTUAL_GALLERY) {
      return generateGalleryModule(state.basePath);
    }
    if (id === VIRTUAL_MANIFEST) {
      return generateManifestModule(state.artFiles);
    }
    // Handle \0musea-preview: prefix for preview modules
    if (id.startsWith("\0musea-preview:")) {
      const rest = id.slice("\0musea-preview:".length);
      const lastColonIndex = rest.lastIndexOf(":");
      if (lastColonIndex !== -1) {
        const artPath = rest.slice(0, lastColonIndex);
        const variantName = decodeVariantName(rest.slice(lastColonIndex + 1));
        const art = state.artFiles.get(artPath);
        if (art) {
          const variantComponentName = variantComponentNames(art.variants).get(variantName);
          if (!variantComponentName) return null;
          return generatePreviewModule(
            art,
            variantComponentName,
            variantName,
            state.resolvedPreviewCss,
            state.resolvedPreviewSetup,
            state.getVueVersion(),
            state.toolbar,
          );
        }
      }
    }
    if (id.startsWith("\0musea-shared:")) {
      const artPath = id.slice("\0musea-shared:".length).replace(/\?musea-virtual$/, "");
      const art = state.artFiles.get(artPath);
      if (art) return generateSharedSetupModule(art, artPath);
    }
    if (id.startsWith("\0musea-variant:")) {
      const rest = id.slice("\0musea-variant:".length).replace(/\?musea-virtual$/, "");
      const lastColonIndex = rest.lastIndexOf(":");
      if (lastColonIndex !== -1) {
        const artPath = rest.slice(0, lastColonIndex);
        // The producer encodes the name so the delimiter stays unambiguous.
        const variantName = decodeVariantName(rest.slice(lastColonIndex + 1));
        const art = state.artFiles.get(artPath);
        const variant = art?.variants.find((candidate) => candidate.name === variantName);
        if (art && variant) {
          const parsedScriptSetup = art.scriptSetupContent
            ? parseScriptSetupForArt(art.scriptSetupContent)
            : null;
          const shared =
            art.scriptSetupIsolated === false && parsedScriptSetup
              ? {
                  moduleId: `virtual:musea-shared:${artPath}`,
                  names: sharedBindingNames(parsedScriptSetup),
                }
              : undefined;
          const compiled = compileVariantSfc(art, variant.template, variant.name, artPath, {
            scriptSetup: art.scriptSetupContent,
            parsedScriptSetup,
            root: state.getConfigRoot(),
            scanRoots: state.getScanRoots(),
            sharedBindings: shared,
            play: variant.play,
            props: variant.props,
            attrs: variant.attrs,
          });
          if (compiled.errors.length > 0) {
            throw variantCompileError({
              file: artPath,
              text: fs.readFileSync(artPath, "utf8"),
              name: variantName,
              generated: compiled.source,
              errors: compiled.errors,
              details: compiled.details,
            });
          }
          // An empty module is a valid module to Vite, so it would surface far
          // from here as a variant that resolves to `undefined` at render time.
          if (!compiled.code) {
            throw new Error(
              `The compiler produced no code for <art> variant "${variantName}" in ${artPath}.`,
            );
          }
          return compiled.code;
        }
      }
    }
    // Handle \0musea-art: prefix for preview modules
    if (id.startsWith("\0musea-art:")) {
      const artPath = id.slice("\0musea-art:".length).replace(/\?musea-virtual$/, "");
      const art = state.artFiles.get(artPath);
      if (art) {
        return generateArtModule(art, artPath, {
          root: state.getConfigRoot(),
          scanRoots: state.getScanRoots(),
          vueVersion: state.getVueVersion(),
        });
      }
    }
    if (id.startsWith(VIRTUAL_MUSEA_PREFIX)) {
      const realPath = id.slice(VIRTUAL_MUSEA_PREFIX.length).replace(/\?musea-virtual$/, "");
      const art = state.artFiles.get(realPath);
      if (art) {
        return generateArtModule(art, realPath, {
          root: state.getConfigRoot(),
          scanRoots: state.getScanRoots(),
          vueVersion: state.getVueVersion(),
        });
      }
    }
    return null;
  };
}

export function createHandleHotUpdate(state: VirtualModuleState) {
  return async function handleHotUpdate(ctx: {
    file: string;
    modules: ModuleNode[];
  }): Promise<ModuleNode[] | undefined> {
    const { file } = ctx;
    if (file.endsWith(".art.vue") && state.artFiles.has(file)) {
      await state.processArtFile(file);
      return artHotUpdateModules(state, file, ctx.modules);
    }

    // Inline art: HMR for .vue files with <art> blocks
    if (
      state.inlineArt &&
      file.endsWith(".vue") &&
      !file.endsWith(".art.vue") &&
      state.artFiles.has(file)
    ) {
      await state.processArtFile(file);
      return artHotUpdateModules(state, file, ctx.modules);
    }

    return undefined;
  };
}

function artHotUpdateModules(
  state: VirtualModuleState,
  file: string,
  sourceModules: ModuleNode[],
): ModuleNode[] {
  const modules = new Set(sourceModules);
  const graph = state.getServer()?.moduleGraph;
  if (!graph) return [...modules];

  // Virtual modules are indexed by their resolved IDs, not by their source
  // file. Include already-loaded variants (also removed or renamed ones) and
  // previews so Vite reloads the whole art dependency chain.
  const exactIds = new Set([
    `${VIRTUAL_MUSEA_PREFIX}${file}?musea-virtual`,
    `\0musea-art:${file}?musea-virtual`,
    `\0musea-shared:${file}?musea-virtual`,
  ]);
  const derivedPrefixes = [
    `\0musea-variant:${file}:`,
    `\0musea-preview:${file}:`,
    `\0${file}.__musea_style_`,
  ];
  for (const [id, module] of graph.idToModuleMap) {
    if (exactIds.has(id) || derivedPrefixes.some((prefix) => id.startsWith(prefix))) {
      modules.add(module);
    }
  }
  return [...modules];
}

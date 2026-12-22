import { normalizeToolbar } from "../toolbar.js";
import type { Plugin, ViteDevServer, ResolvedConfig } from "vite";
import fs from "node:fs";
import path from "node:path";
import type { MuseaOptions, ArtFileInfo, MuseaGalleryMetadataConfig } from "../types/index.js";

import {
  shouldProcess,
  scanArtFiles,
  generateStorybookFiles,
  buildThemeConfig,
  resolveScanRoots,
} from "../utils.js";
import { registerMiddleware } from "../server-middleware.js";
import { createApiMiddleware } from "../api-routes/index.js";
import { createDevSessionToken, resolveTrustedSourcePath } from "../security.js";
import {
  createResolveId,
  createLoad,
  createHandleHotUpdate,
  type VirtualModuleState,
} from "./virtual.js";
import { shouldApplyMuseaPlugin } from "./apply.js";
import { watchMuseaArtFiles } from "./watch.js";
import { createVueRuntimeCompilerAlias } from "./vue-alias.js";
import { assertNoUnsupportedStorybookTsxInputs } from "./storybook-inputs.js";
import {
  applyMuseaStaticBuildInput,
  emitStaticGallery,
  isMuseaStaticBuild,
  loadStaticRuntimeModule,
  museaStaticBuildConfig,
  resolveStaticRuntimeId,
  resolveStaticIdentityRoot,
  shouldEmitMuseaStaticGallery,
  type StaticBuildInput,
} from "../static-export.js";
import { resolveMuseaSharedConfig } from "./config.js";
import { processMuseaArtFile } from "./art-processing.js";
import { museaVirtualTransformId, transformMuseaVirtualModule } from "./virtual-transform.js";
import { resolvePreviewCssPath } from "./preview-css.js";
import { resolveStaticPreviewVueVersion } from "./static-preview.js";
import { attachMuseaOptions } from "./options.js";
import { registerSourceGalleryDependencies } from "../gallery-dependencies.js";
import { resolveMuseaGalleryUrls } from "./gallery-url.js";
import { transformPreprocessedArtStyle } from "../art-style-module.js";
import { createRawArtInputOwner } from "./raw-input-owner.js";
import { loadInlineArtCustomBlock } from "./inline-art-query.js";
import { externalStatusForArt, resolveExternalStatuses } from "./metadata-config.js";

export function musea(options: MuseaOptions = {}): Plugin[] {
  let include = options.include ?? ["**/*.art.vue"];
  let exclude = options.exclude ?? ["node_modules/**", "dist/**"];
  let basePath = options.basePath ?? "/__musea__";
  let storybookCompat = options.storybookCompat ?? false;
  const storybookOutDir = options.storybookOutDir ?? ".storybook/stories";
  let inlineArt = options.inlineArt ?? false;
  let tagConfig = options.tags;
  let statusesSource = options.statuses;
  const tokensPath = options.tokensPath;
  let tokenPreviewConfig = options.tokenPreviews;
  const projectRootOption = options.projectRoot;
  const themeConfig = buildThemeConfig(options.theme);
  const previewCss = options.previewCss ?? [];
  const previewSetup = options.previewSetup;
  const toolbar = normalizeToolbar(options.toolbar);
  let vueVersion = options.vueVersion;
  const devSessionToken = createDevSessionToken();

  let config: ResolvedConfig;
  const rawInputOwners = new WeakMap<ResolvedConfig, ReturnType<typeof createRawArtInputOwner>>();
  let server: ViteDevServer | null = null;
  const artFiles = new Map<string, ArtFileInfo>();
  let resolvedPreviewCss: string[] = [];
  let resolvedPreviewSetup: string | null = null;
  let scanRoots: string[] = [];
  let staticBuildEnabled = isMuseaStaticBuild();
  let galleryMetadata: MuseaGalleryMetadataConfig = {};
  let externalStatuses: Awaited<ReturnType<typeof resolveExternalStatuses>> = {
    values: new Map(),
  };

  const virtualState: VirtualModuleState = {
    basePath,
    get inlineArt() {
      return inlineArt;
    },
    artFiles,
    resolvedPreviewCss,
    resolvedPreviewSetup,
    toolbar,
    getConfigRoot: () => config.root,
    getScanRoots: () => scanRoots,
    getVueVersion: () => vueVersion,
    getServer: () => server,
    processArtFile,
  };

  const virtualResolveId = createResolveId(virtualState);
  const virtualLoad = createLoad(virtualState);
  const handleHotUpdate = createHandleHotUpdate(virtualState);

  const mainPlugin: Plugin = {
    name: "vite-plugin-musea",
    api: {
      vizePrecompileInputOwner: Object.freeze({
        version: 1,
        forConfig: (resolved: ResolvedConfig) => rawInputOwners.get(resolved),
      }),
    },
    enforce: "pre",
    apply(_config, env) {
      return shouldApplyMuseaPlugin(env);
    },

    config(userConfig, env) {
      staticBuildEnabled = shouldEmitMuseaStaticGallery(env.command, storybookCompat);
      const staticBuildConfig = staticBuildEnabled
        ? museaStaticBuildConfig(userConfig.build?.rollupOptions?.input as StaticBuildInput)
        : {};
      return {
        resolve: {
          alias: [
            createVueRuntimeCompilerAlias({
              root: userConfig.root ? path.resolve(userConfig.root) : process.cwd(),
              runtimeCompiler: options.vueRuntimeCompiler,
            }),
          ],
        },
        ...staticBuildConfig,
      };
    },

    options: applyMuseaStaticBuildInput,
    async configResolved(resolvedConfig) {
      config = resolvedConfig;
      await registerSourceGalleryDependencies(resolvedConfig);

      const vizeConfig = await resolveMuseaSharedConfig(resolvedConfig);
      if (vizeConfig?.musea) {
        const mc = vizeConfig.musea;
        if (!options.include && mc.include) include = mc.include;
        if (!options.exclude && mc.exclude) exclude = mc.exclude;
        if (!options.basePath && mc.basePath) basePath = mc.basePath;
        if (options.storybookCompat === undefined && mc.storybookCompat !== undefined)
          storybookCompat = mc.storybookCompat;
        if (options.inlineArt === undefined && mc.inlineArt !== undefined) inlineArt = mc.inlineArt;
        if (options.tags === undefined && mc.tags !== undefined) tagConfig = mc.tags;
        if (options.statuses === undefined && mc.statuses !== undefined)
          statusesSource = mc.statuses;
        if (options.tokenPreviews === undefined && mc.tokenPreviews !== undefined)
          tokenPreviewConfig = mc.tokenPreviews;
      }
      if (basePath !== "/") basePath = basePath.replace(/\/+$/, "");
      vueVersion = resolveStaticPreviewVueVersion(vueVersion, resolvedConfig.plugins);
      if (toolbar.length > 0 && vueVersion !== 3 && vueVersion !== 4 && vueVersion !== "2.7") {
        throw new Error("[musea] Global toolbar controls require Vue 3 or Vue 2.7");
      }
      staticBuildEnabled = shouldEmitMuseaStaticGallery(resolvedConfig.command, storybookCompat);
      galleryMetadata = { tags: tagConfig };
      externalStatuses = await resolveExternalStatuses(resolvedConfig.root, statusesSource);

      virtualState.basePath = basePath;

      resolvedPreviewCss = previewCss.map((cssPath) =>
        resolvePreviewCssPath(resolvedConfig.root, cssPath),
      );

      if (previewSetup) {
        resolvedPreviewSetup = path.isAbsolute(previewSetup)
          ? previewSetup
          : path.resolve(resolvedConfig.root, previewSetup);
      }

      virtualState.resolvedPreviewCss = resolvedPreviewCss;
      virtualState.resolvedPreviewSetup = resolvedPreviewSetup;
      scanRoots = resolveScanRoots(resolvedConfig.root, include);
      rawInputOwners.set(
        resolvedConfig,
        createRawArtInputOwner({ root: resolvedConfig.root, include, exclude, scanRoots }),
      );
    },

    configureServer(devServer) {
      server = devServer;
      devServer.watcher.unwatch(path.resolve(config.root, ".vize/reports"));
      if (externalStatuses.filePath) devServer.watcher.add(externalStatuses.filePath);

      registerMiddleware(devServer, {
        basePath,
        devSessionToken,
        themeConfig,
        tokenPreviewConfig,
        artFiles,
        scanRoots,
        resolvedPreviewCss,
        resolvedPreviewSetup,
        toolbar,
      });

      devServer.middlewares.use(
        `${basePath}/api`,
        createApiMiddleware({
          config,
          artFiles,
          scanRoots,
          tokensPath,
          projectRoot: resolveProjectRoot(projectRootOption, config.root),
          basePath,
          resolvedPreviewCss,
          resolvedPreviewSetup,
          toolbar,
          galleryMetadata,
          vrt: options.vrt,
          devSessionToken,
          processArtFile,
          getDevServerPort: () => devServer.config.server.port || 5173,
        }),
      );

      devServer.watcher.on("change", async (file) => {
        if (externalStatuses.filePath && path.resolve(file) === externalStatuses.filePath) {
          externalStatuses = await resolveExternalStatuses(config.root, statusesSource);
          await Promise.all([...artFiles.keys()].map(processArtFile));
          console.log(`[musea] Reloaded external statuses: ${path.relative(config.root, file)}`);
          return;
        }
        if (file.endsWith(".art.vue") && shouldProcess(file, include, exclude, config.root)) {
          await processArtFile(file);
          console.log(`[musea] Reloaded: ${path.relative(config.root, file)}`);
        }
        if (inlineArt && file.endsWith(".vue") && !file.endsWith(".art.vue")) {
          const hadArt = artFiles.has(file);
          const source = await fs.promises.readFile(file, "utf-8");
          if (source.includes("<art")) {
            await processArtFile(file);
            console.log(`[musea] Reloaded inline art: ${path.relative(config.root, file)}`);
          } else if (hadArt) {
            artFiles.delete(file);
            console.log(`[musea] Removed inline art: ${path.relative(config.root, file)}`);
          }
        }
      });

      devServer.watcher.on("add", async (file) => {
        if (file.endsWith(".art.vue") && shouldProcess(file, include, exclude, config.root)) {
          await processArtFile(file);
          console.log(`[musea] Added: ${path.relative(config.root, file)}`);
        }
        if (inlineArt && file.endsWith(".vue") && !file.endsWith(".art.vue")) {
          const source = await fs.promises.readFile(file, "utf-8");
          if (source.includes("<art")) {
            await processArtFile(file);
            console.log(`[musea] Added inline art: ${path.relative(config.root, file)}`);
          }
        }
      });

      devServer.watcher.on("unlink", (file) => {
        if (artFiles.has(file)) {
          artFiles.delete(file);
          console.log(`[musea] Removed: ${path.relative(config.root, file)}`);
        }
      });

      return () => {
        devServer.httpServer?.once("listening", () => {
          const address = devServer.httpServer?.address();
          if (address && typeof address === "object") {
            const protocol = devServer.config.server.https ? "https" : "http";
            console.log();
            for (const url of resolveMuseaGalleryUrls(
              devServer.resolvedUrls,
              { protocol, address: address.address, port: address.port },
              basePath,
            )) {
              console.log(`  \x1b[36m➜\x1b[0m  \x1b[1mMusea Gallery:\x1b[0m \x1b[36m${url}\x1b[0m`);
            }
          }
        });
      };
    },

    async buildStart() {
      console.log(`[musea] config.root: ${config.root}, include: ${JSON.stringify(include)}`);
      if (storybookCompat && staticBuildEnabled) {
        await assertNoUnsupportedStorybookTsxInputs(config.root, include, exclude);
      }

      const files = await scanArtFiles(config.root, include, exclude, inlineArt);

      console.log(`[musea] Found ${files.length} art files`);

      if (server) {
        watchMuseaArtFiles(server.watcher, files);
      }

      for (const file of files) {
        await processArtFile(file);
      }

      if (storybookCompat) {
        await generateStorybookFiles(artFiles, config.root, storybookOutDir);
      }
    },

    resolveId(id) {
      return resolveStaticRuntimeId(id) ?? virtualResolveId(id);
    },
    load(id) {
      const identityRoot = staticBuildEnabled
        ? resolveStaticIdentityRoot(
            config.root,
            artFiles.keys(),
            resolveProjectRoot(projectRootOption, config.root),
          )
        : undefined;
      return loadStaticRuntimeModule(id, artFiles, identityRoot) ?? virtualLoad(id);
    },
    async generateBundle(_options, bundle) {
      if (!staticBuildEnabled) return;
      await emitStaticGallery((asset) => void this.emitFile(asset), bundle, {
        config,
        artFiles,
        scanRoots,
        tokensPath,
        projectRoot: resolveProjectRoot(projectRootOption, config.root),
        basePath,
        resolvedPreviewCss,
        resolvedPreviewSetup,
        toolbar,
        devSessionToken,
        themeConfig,
        tokenPreviewConfig,
        galleryMetadata,
      });
    },
    async transform(code, id) {
      // Vize or the host Vue plugin may load the raw custom block before us.
      const inlineArtBlock = loadInlineArtCustomBlock(virtualState, id);
      if (inlineArtBlock !== null) return { code: inlineArtBlock, map: null };
      if (!id.includes("?musea-virtual")) {
        return null;
      }

      if (!id.includes("musea-art:") && !id.includes("\0musea:")) {
        return null;
      }

      const loaderId = museaVirtualTransformId(id);
      if (!loaderId) return null;

      return transformMuseaVirtualModule(code, loaderId, config.command === "serve");
    },
    handleHotUpdate,
  };

  async function processArtFile(filePath: string): Promise<void> {
    try {
      resolveTrustedSourcePath(config.root, scanRoots, filePath, "art path");
    } catch {
      return;
    }

    const info = await processMuseaArtFile(filePath, {
      root: config.root,
      scanRoots,
      command: config.command,
    });
    if (info) {
      const externalStatus = externalStatusForArt(info, config.root, externalStatuses.values);
      if (externalStatus) info.metadata.externalStatus = externalStatus;
      artFiles.set(filePath, info);
    } else if (artFiles.get(filePath)?.isInline) artFiles.delete(filePath);
  }

  const artStylePostTransform: Plugin = {
    name: "vite-plugin-musea:style-post-transform",
    transform(code, id) {
      const transformed = transformPreprocessedArtStyle(code, id);
      return transformed === null ? null : { code: transformed, map: null };
    },
  };

  return [attachMuseaOptions(mainPlugin, options), artStylePostTransform];
}

function resolveProjectRoot(projectRoot: string | undefined, viteRoot: string): string | undefined {
  if (!projectRoot) return undefined;
  const absolute = path.isAbsolute(projectRoot) ? projectRoot : path.resolve(viteRoot, projectRoot);
  // Only forward when it actually widens the allowed boundary.
  return absolute === path.resolve(viteRoot) ? undefined : absolute;
}

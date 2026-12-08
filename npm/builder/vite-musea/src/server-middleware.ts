import type { ResolvedMuseaToolbarControl } from "./toolbar.js";

import type { ViteDevServer } from "vite";
import { createRequire } from "node:module";
import fs from "node:fs";
import type { ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { ArtFileInfo } from "./types/index.js";
import { generatePreviewModule, generatePreviewHtml } from "./preview/index.js";
import { generateArtModule } from "./art-module.js";
import { decodeUrlComponent, HttpError, isLocalRequest, resolveUrlPathInside } from "./security.js";
import { variantComponentNames } from "./variant-bindings.js";
import { previewModuleId } from "./preview-module-id.js";
import {
  sendArtModuleFallback,
  sendPreviewError,
  sendPreviewModule,
} from "./middleware-response.js";
import type { MuseaTokenPreviewConfig } from "./tokens/preview.js";
import { generateDevGlobalsScript } from "./gallery/globals.js";
import { rewriteDevGalleryAsset, rewriteGalleryBase } from "./static-base.js";
export { generateDevGlobalsScript } from "./gallery/globals.js";
const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const galleryAssetMimeTypes: Record<string, string> = {
  ".js": "application/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};

function resolveGalleryDistDir(): string {
  return path.resolve(moduleDir, "gallery");
}

function resolveGallerySourceDir(): string {
  return path.resolve(moduleDir, "../gallery");
}

function toViteFsPath(filePath: string): string {
  return encodeURI(`/@fs${filePath.split(path.sep).join("/")}`);
}

/**
 * The middleware serves the packed gallery's assets under its own path, so
 * Vite must neither pre-transform them nor join them onto its `base`: a host
 * such as Nuxt serves Vite under `/_nuxt/`, where a rewritten stylesheet link
 * names nothing.
 */
export function ignorePackedGalleryAssetTransforms(html: string, basePath: string): string {
  const assetPrefix = `${basePath.replace(/\/+$/, "")}/assets/`;

  return html.replace(/<(script|link)\b[^>]*>/giu, (tag, name: string) => {
    if (/\bvite-ignore\b/iu.test(tag)) return tag;
    const isScript = name.toLowerCase() === "script";
    if (isScript && !/\btype\s*=\s*(["'])module\1/iu.test(tag)) return tag;
    const url = (
      isScript ? /\bsrc\s*=\s*(["'])([^"']+)\1/iu : /\bhref\s*=\s*(["'])([^"']+)\1/iu
    ).exec(tag)?.[2];
    if (!url?.startsWith(assetPrefix)) return tag;
    return `<${name} vite-ignore${tag.slice(name.length + 1)}`;
  });
}

async function tryLoadSourceGalleryHtml(
  devServer: ViteDevServer,
  url: string,
  basePath: string,
  devSessionToken: string | undefined,
  themeConfig?: { default: string; custom?: Record<string, unknown> },
  tokenPreviewConfig?: MuseaTokenPreviewConfig,
  toolbar?: ResolvedMuseaToolbarControl[],
): Promise<string | null> {
  const gallerySourceDir = resolveGallerySourceDir();
  const indexHtmlPath = path.join(gallerySourceDir, "index.html");

  try {
    await fs.promises.access(indexHtmlPath);
  } catch {
    return null;
  }

  const sourceEntryPath = toViteFsPath(path.join(gallerySourceDir, "main.ts"));

  let html = await fs.promises.readFile(indexHtmlPath, "utf-8");
  html = html.replace('src="./main.ts"', `src="${sourceEntryPath}"`);
  html = html.replace(
    "</head>",
    `<script>${generateDevGlobalsScript(basePath, devSessionToken, themeConfig, tokenPreviewConfig, toolbar)}</script></head>`,
  );

  return devServer.transformIndexHtml(url, html);
}

async function generateFallbackGalleryHtml(
  basePath: string,
  devSessionToken: string | undefined,
  themeConfig?: { default: string; custom?: Record<string, unknown> },
  tokenPreviewConfig?: MuseaTokenPreviewConfig,
  toolbar?: ResolvedMuseaToolbarControl[],
): Promise<string> {
  const { generateGalleryHtml } = await import("./gallery/index.js");
  return generateGalleryHtml(basePath, devSessionToken, themeConfig, tokenPreviewConfig, toolbar);
}

export async function serveGalleryAsset(
  galleryDistDir: string,
  requestUrl: string,
  res: ServerResponse,
  basePath = "/__musea__",
): Promise<boolean> {
  try {
    const filePath = resolveUrlPathInside(galleryDistDir, requestUrl, "asset path");
    const stat = await fs.promises.stat(filePath);
    if (!stat.isFile()) {
      return false;
    }

    const content = await fs.promises.readFile(filePath);
    const ext = path.extname(filePath);
    res.setHeader("Content-Type", galleryAssetMimeTypes[ext] || "application/octet-stream");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.end(rewriteDevGalleryAsset(content, filePath, basePath));
    return true;
  } catch (error) {
    if (error instanceof HttpError) {
      res.statusCode = error.status;
      res.end(error.message);
      return true;
    }
    return false;
  }
}

/** Dependencies injected from the plugin closure. */
export interface MiddlewareContext {
  basePath: string;
  devSessionToken: string;
  themeConfig: { default: string; custom?: Record<string, unknown> } | undefined;
  tokenPreviewConfig?: MuseaTokenPreviewConfig;
  toolbar?: ResolvedMuseaToolbarControl[];
  artFiles: Map<string, ArtFileInfo>;
  scanRoots: string[];
  resolvedPreviewCss: string[];
  resolvedPreviewSetup: string | null;
}

export function registerMiddleware(devServer: ViteDevServer, ctx: MiddlewareContext): void {
  const { basePath, themeConfig, tokenPreviewConfig, toolbar, artFiles } = ctx;

  // --- Gallery SPA route ---
  devServer.middlewares.use(basePath, async (req, res, next) => {
    const url = req.url || "/";
    // Only local pages can write, so other readers get the gallery without the token.
    const devSessionToken = isLocalRequest(req) ? ctx.devSessionToken : undefined;

    if (
      url === "/" ||
      url === "/index.html" ||
      url.startsWith("/tokens") ||
      url.startsWith("/component/") ||
      url.startsWith("/tests")
    ) {
      const galleryDistDir = resolveGalleryDistDir();
      const indexHtmlPath = path.join(galleryDistDir, "index.html");

      try {
        await fs.promises.access(indexHtmlPath);
        let html = rewriteGalleryBase(await fs.promises.readFile(indexHtmlPath, "utf-8"), basePath);
        html = html.replace(
          "</head>",
          `<script>${generateDevGlobalsScript(basePath, devSessionToken, themeConfig, tokenPreviewConfig, toolbar)}</script></head>`,
        );
        res.setHeader("Content-Type", "text/html");
        res.end(
          await devServer.transformIndexHtml(
            url,
            ignorePackedGalleryAssetTransforms(html, basePath),
          ),
        );
        return;
      } catch {
        const sourceHtml = await tryLoadSourceGalleryHtml(
          devServer,
          url,
          basePath,
          devSessionToken,
          themeConfig,
          tokenPreviewConfig,
          toolbar,
        );
        if (sourceHtml) {
          res.setHeader("Content-Type", "text/html");
          res.end(sourceHtml);
          return;
        }

        const html = await generateFallbackGalleryHtml(
          basePath,
          devSessionToken,
          themeConfig,
          tokenPreviewConfig,
          toolbar,
        );
        res.setHeader("Content-Type", "text/html");
        res.end(html);
        return;
      }
    }

    // Serve gallery static assets (JS, CSS) from built SPA
    if (url.startsWith("/assets/")) {
      if (await serveGalleryAsset(resolveGalleryDistDir(), url, res, basePath)) {
        return;
      }
    }

    next();
  });

  // --- axe-core vendor script ---
  devServer.middlewares.use(`${basePath}/vendor/axe-core.min.js`, async (_req, res, _next) => {
    try {
      const require = createRequire(import.meta.url);
      const axeCorePath = require.resolve("axe-core/axe.min.js");
      const content = await fs.promises.readFile(axeCorePath, "utf-8");
      res.setHeader("Content-Type", "application/javascript");
      res.setHeader("Cache-Control", "public, max-age=86400");
      res.end(content);
    } catch {
      res.statusCode = 404;
      res.end("axe-core not installed");
    }
  });

  // --- Preview module route ---
  devServer.middlewares.use(`${basePath}/preview-module`, async (req, res, _next) => {
    const url = new URL(req.url || "", `http://localhost`);
    const artPath = url.searchParams.get("art");
    const variantName = url.searchParams.get("variant");

    if (!artPath || !variantName) {
      res.statusCode = 400;
      res.end("Missing art or variant parameter");
      return;
    }

    const art = artFiles.get(artPath);
    if (!art) {
      res.statusCode = 404;
      res.end("Art not found");
      return;
    }

    const variant = art.variants.find((v) => v.name === variantName);
    if (!variant) {
      res.statusCode = 404;
      res.end("Variant not found");
      return;
    }

    let variantComponentName: string;
    try {
      variantComponentName = variantComponentNames(art.variants).get(variant.name)!;
    } catch (error) {
      sendPreviewError(res, error);
      return;
    }
    const moduleCode = generatePreviewModule(
      art,
      variantComponentName,
      variant.name,
      ctx.resolvedPreviewCss,
      ctx.resolvedPreviewSetup,
      3,
      ctx.toolbar,
    );

    try {
      const result = await devServer.transformRequest(previewModuleId(artPath, variantName));
      if (result) {
        sendPreviewModule(res, result.code);
        return;
      }
    } catch {
      // Fall through to manual response
    }

    sendPreviewModule(res, moduleCode);
  });

  // --- VRT preview route ---
  devServer.middlewares.use(`${basePath}/preview`, async (req, res, _next) => {
    const url = new URL(req.url || "", `http://localhost`);
    const artPath = url.searchParams.get("art");
    const variantName = url.searchParams.get("variant");

    if (!artPath || !variantName) {
      res.statusCode = 400;
      res.end("Missing art or variant parameter");
      return;
    }

    const art = artFiles.get(artPath);
    if (!art) {
      res.statusCode = 404;
      res.end("Art not found");
      return;
    }

    const variant = art.variants.find((v) => v.name === variantName);
    if (!variant) {
      res.statusCode = 404;
      res.end("Variant not found");
      return;
    }

    const config = devServer.config;
    const html = generatePreviewHtml(art, variant, basePath, config.base);
    res.setHeader("Content-Type", "text/html");
    res.end(html);
  });

  // --- Art module route ---
  devServer.middlewares.use(`${basePath}/art`, async (req, res, next) => {
    const url = new URL(req.url || "", "http://localhost");
    let artPath: string;
    try {
      artPath = decodeUrlComponent(url.pathname.slice(1), "art path");
    } catch (error) {
      if (error instanceof HttpError) {
        res.statusCode = error.status;
        res.end(error.message);
        return;
      }
      throw error;
    }

    if (!artPath) {
      next();
      return;
    }

    const art = artFiles.get(artPath);
    if (!art) {
      res.statusCode = 404;
      res.end("Art not found: " + artPath);
      return;
    }

    try {
      const virtualId = `virtual:musea-art:${artPath}`;
      const result = await devServer.transformRequest(virtualId);
      if (result) {
        sendPreviewModule(res, result.code);
      } else {
        sendArtModuleFallback(res, () =>
          generateArtModule(art, artPath, {
            root: devServer.config.root,
            scanRoots: ctx.scanRoots,
          }),
        );
      }
    } catch (err) {
      console.error("[musea] Failed to transform art module:", err);
      sendArtModuleFallback(res, () =>
        generateArtModule(art, artPath, {
          root: devServer.config.root,
          scanRoots: ctx.scanRoots,
        }),
      );
    }
  });
}

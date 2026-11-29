import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { setImmediate } from "node:timers/promises";
import { test } from "node:test";
import { resolvePuppeteerExecutablePath } from "../../docs/browser-path.js";
import { createPreviewReadinessWaiter } from "../../docs/previews/ui/wait-for-preview.ts";

const fromDocs = createRequire(new URL("../../docs/package.json", import.meta.url));
const { chromium } = fromDocs("playwright");
const fromPlaywright = createRequire(fromDocs.resolve("playwright/package.json"));

async function fontFixture(): Promise<Buffer> {
  // The pinned Playwright distribution already supplies a genuine portable
  // webfont. Discover its hashed name instead of copying a third-party binary
  // or depending on whichever fonts happen to be installed on the runner.
  const assets = path.join(
    path.dirname(fromPlaywright.resolve("playwright-core/package.json")),
    "lib/vite/recorder/assets",
  );
  const fonts = (await readdir(assets)).filter((name) => /^codicon.*\.ttf$/.test(name));
  assert.equal(fonts.length, 1, "Playwright must supply exactly one real codicon font fixture");
  const font = await readFile(path.join(assets, fonts[0]!));
  assert.equal(font.readUInt32BE(0), 0x00010000, "fixture is an actual TrueType font");
  return font;
}

function fixture(resource: string): string {
  const font = ["held", "missing-font", "corrupt-font"].includes(resource);
  const image = ["held", "missing-image", "corrupt-image"].includes(resource);
  return `<!doctype html><html><head><meta charset="utf-8"><title>Preview resources</title>
    ${
      font
        ? `<style>@font-face { font-family: Readiness; src: url('/${resource}.ttf') format('truetype'); }
      .font { font-family: Readiness; font-size: 32px; }</style>`
        : ""
    }
    ${resource === "missing-css" ? '<link rel="stylesheet" href="/missing.css">' : ""}
    ${resource === "missing-js" ? '<script defer src="/missing.js"></script>' : ""}
    </head><body><div class="preview-shell"><section class="preview-stage">
    <span class="font">&#xea60;</span><span hidden>Hidden preview content</span>
    ${image ? `<img src="/${resource}.svg" alt="Resource fixture">` : ""}
    <output>Ready for interaction</output></section></div></body></html>`;
}

test(
  "preview readiness waits for actual resources and reports resource failures",
  {
    timeout: 45_000,
  },
  async (t) => {
    const font = await fontFixture();
    const imageArrived = Promise.withResolvers<void>();
    const fontArrived = Promise.withResolvers<void>();
    const releaseImage = Promise.withResolvers<void>();
    const releaseFont = Promise.withResolvers<void>();
    const server = createServer(async (request, response) => {
      const resource = new URL(request.url!, "http://localhost").pathname;
      if (resource === "/held.svg") {
        imageArrived.resolve();
        await releaseImage.promise;
        response.writeHead(200, { "Content-Type": "image/svg+xml" });
        response.end(
          '<svg xmlns="http://www.w3.org/2000/svg" width="37" height="19"><rect width="37" height="19" fill="blue"/></svg>',
        );
      } else if (resource === "/held.ttf") {
        fontArrived.resolve();
        await releaseFont.promise;
        response.writeHead(200, { "Content-Type": "font/ttf" });
        response.end(font);
      } else if (resource === "/corrupt-image.svg" || resource === "/corrupt-font.ttf") {
        response.writeHead(200, {
          "Content-Type": resource.endsWith(".svg") ? "image/svg+xml" : "font/ttf",
        });
        response.end("This response is not a decodable image or font.");
      } else if (resource.includes(".") || resource === "/favicon.ico") {
        response.writeHead(404);
        response.end("Missing resource");
      } else {
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        response.end(fixture(resource.slice(1)));
      }
    });
    const browser = await chromium.launch({ executablePath: resolvePuppeteerExecutablePath() });
    try {
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const address = server.address();
      assert(address && typeof address !== "string");
      const origin = `http://127.0.0.1:${address.port}`;
      await t.test(
        "held image and font settle before geometry without advancing the frozen clock",
        async () => {
          const page = await browser.newPage();
          try {
            page.setDefaultTimeout(5_000);
            page.setDefaultNavigationTimeout(5_000);
            await page.clock.install({ time: 0 });
            await page.clock.pauseAt(1000);
            const waitForResources = createPreviewReadinessWaiter(page);
            await page.goto(`${origin}/held`, { waitUntil: "domcontentloaded" });
            await Promise.all([imageArrived.promise, fontArrived.promise]);
            let settled = false;
            const waiting = waitForResources().finally(() => {
              settled = true;
            });
            void waiting.catch(() => {});
            // The server has received both real requests, but neither response can
            // complete. A browser round trip and host turn give an early-returning
            // waiter a chance to expose itself without a timing-based sleep.
            assert.deepEqual(
              await page.evaluate(() => ({
                imageComplete: document.images[0]!.complete,
                fontStatus: document.fonts.status,
              })),
              { imageComplete: false, fontStatus: "loading" },
            );
            await setImmediate();
            assert.equal(settled, false, "both real responses are still held");

            const imageResponse = page.waitForResponse(`${origin}/held.svg`);
            releaseImage.resolve();
            await (await imageResponse).finished();
            await page.evaluate(() => document.images[0]!.decode());
            await setImmediate();
            assert.equal(
              settled,
              false,
              "the webfont response remains held after image completion",
            );

            releaseFont.resolve();
            await waiting;
            const actual = await page.evaluate(() => ({
              width: document.images[0]!.naturalWidth,
              height: document.images[0]!.naturalHeight,
              fonts: [...document.fonts].map((face) => ({
                family: face.family,
                status: face.status,
              })),
              now: Date.now(),
              hidden: document.querySelector("[hidden]")!.getBoundingClientRect().width,
            }));
            assert.deepEqual(actual, {
              width: 37,
              height: 19,
              fonts: [{ family: "Readiness", status: "loaded" }],
              now: 1000,
              hidden: 0,
            });
          } finally {
            releaseImage.resolve();
            releaseFont.resolve();
            await page.close();
          }
        },
      );

      for (const resource of [
        "missing-image",
        "corrupt-image",
        "missing-font",
        "corrupt-font",
        "missing-css",
        "missing-js",
      ]) {
        await t.test(`${resource} rejects rather than accepting fallback pixels`, async () => {
          const page = await browser.newPage();
          try {
            page.setDefaultTimeout(5_000);
            page.setDefaultNavigationTimeout(5_000);
            await page.clock.install({ time: 0 });
            await page.clock.pauseAt(1000);
            const waitForResources = createPreviewReadinessWaiter(page);
            await page.goto(`${origin}/${resource}`, { waitUntil: "domcontentloaded" });
            await assert.rejects(waitForResources(), (error: Error) => {
              assert.notEqual(
                error.name,
                "TimeoutError",
                "a stuck waiter is not a resource rejection",
              );
              assert.doesNotMatch(error.message, /did not finish|timed out|timeout/i);
              assert.match(error.message, /preview.*(?:resource|font)|image.*decod/i);
              return true;
            });
          } finally {
            await page.close();
          }
        });
      }
    } finally {
      releaseImage.resolve();
      releaseFont.resolve();
      await browser.close();
      if (server.listening) {
        server.closeAllConnections();
        await new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        );
      }
    }
  },
);

test(
  "source sidebar links suppress real hover transitions under reduced motion",
  { timeout: 30_000 },
  async () => {
    const root = path.resolve(import.meta.dirname, "../..");
    const sources = await Promise.all(
      ["style.css", "navigation.css"].map(async (filename) => ({
        filename,
        source: await readFile(path.join(root, "docs/theme", filename), "utf8"),
      })),
    );
    const html = `<!doctype html><html><meta name="viewport" content="width=device-width">
    <style>:root { --octc-color-text: #111; --octc-color-text-muted: #777;
    --octc-color-bg: #fff; --octc-color-bg-alt: #ddd; --octc-color-border: #bbb; }</style>
    ${sources.map(({ source }) => `<style>${source}</style>`).join("\n")}
    <body><aside class="sidebar open"><details class="nav-section" open>
    <summary class="nav-title">Guide</summary><ul class="nav-list"><li class="nav-item">
    <a class="nav-link" href="#testing">Testing</a></li></ul></details></aside></body></html>`;
    const evidence = path.join(root, "docs-render-evidence/sidebar-reduced-motion");
    const observations: unknown[] = [];
    const browser = await chromium.launch({ executablePath: resolvePuppeteerExecutablePath() });
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      const sample = () =>
        page.locator(".nav-link").evaluate((element: Element) => ({
          reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
          transitionDuration: getComputedStyle(element).transitionDuration,
          background: getComputedStyle(element).backgroundColor,
          color: getComputedStyle(element).color,
          animations: element
            .parentElement!.parentElement!.getAnimations({ subtree: true })
            .map((animation) => ({
              type: animation.constructor.name,
              playState: animation.playState,
              frames:
                animation.effect instanceof KeyframeEffect ? animation.effect.getKeyframes() : [],
            })),
        }));
      const requireReduced = (value: Awaited<ReturnType<typeof sample>>) => {
        assert.equal(value.reduced, true);
        assert.equal(
          value.transitionDuration,
          "0s",
          "Reduced links must have no transition duration",
        );
        assert.deepEqual(value.animations, [], "Reduced links must not animate");
      };
      const hover = async () => {
        await page.mouse.move(389, 843);
        await page.locator(".nav-link").hover();
        return sample();
      };
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.setContent(html);
      const normal = await hover();
      observations.push({ name: "normal", ...normal });
      assert.equal(normal.transitionDuration, "0.14s, 0.14s");
      await page.emulateMedia({ reducedMotion: "reduce" });
      const reduced = await hover();
      observations.push({ name: "reduced", ...reduced });
      requireReduced(reduced);

      // Remove only the real reduced-link override in CSSOM. The same verifier
      // must detect the original defect, even if a slow browser has finished it.
      const removed = await page.evaluate(() => {
        let removed = 0;
        for (const sheet of document.styleSheets)
          for (const rule of sheet.cssRules) {
            if (
              !(rule instanceof CSSMediaRule) ||
              rule.conditionText !== "(prefers-reduced-motion: reduce)"
            )
              continue;
            for (const nested of rule.cssRules) {
              if (
                !(nested instanceof CSSStyleRule) ||
                nested.selectorText !== "body:not(.entry-page) .sidebar .nav-link"
              )
                continue;
              if (
                nested.style.getPropertyValue("transition") === "none" &&
                nested.style.getPropertyPriority("transition") === "important"
              ) {
                nested.style.removeProperty("transition");
                removed += 1;
              }
            }
          }
        return removed;
      });
      assert.equal(removed, 1, "The control must remove exactly the current source override");
      const refused = await hover();
      observations.push({ name: "refused-without-reduced-override", ...refused });
      assert.throws(() => requireReduced(refused), /no transition duration/u);
      await page.setContent(html);
      const restored = await hover();
      observations.push({ name: "restored", ...restored });
      requireReduced(restored);
    } finally {
      await browser.close();
      await mkdir(evidence, { recursive: true });
      await writeFile(path.join(evidence, "source.html"), html);
      await writeFile(
        path.join(evidence, "receipt.json"),
        JSON.stringify(
          {
            scope:
              "Actual source CSS and native browser hover transitions; full generated pages remain a separate gate",
            source: process.env.GITHUB_SHA ?? null,
            sources,
            observations,
          },
          null,
          2,
        ) + "\n",
      );
    }
  },
);

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import type { Page } from "playwright";
import { verifyAuthoredLetterCase } from "./letter-case-render-assertions.ts";
import { verifyVisualTheme } from "./visual-theme-render-assertions.ts";

const annotationSource =
  'const label: string = "Readable";\n// Comment outside the focused line\nconst ready = true;';

/** Resolve once every animation reaches its end. Runs in the page, so it stays self-contained. */
export async function waitForAnimations(animations: Animation[]) {
  // Chromium never settles `finished` for animations in skipped content, such as a
  // closed <details>, though their timing still ends. Poll the timing instead.
  while (!animations.every((animation) => animation.playState === "finished")) {
    if (animations.some((animation) => animation.playState === "idle"))
      throw new Error("An animation was cancelled before it finished");
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
}

export async function verifySidebarMotion(page: Page, device: string) {
  const sidebar = page.locator(".sidebar");
  if (!(await sidebar.count()) || (await page.locator("body.entry-page").count())) return;
  await page.emulateMedia({ reducedMotion: "no-preference" });
  if (device === "mobile") {
    const control = page.locator("[data-mobile-menu]");
    assert.equal(await control.getAttribute("aria-expanded"), "false");
    assert.equal(await sidebar.evaluate((element) => (element as HTMLElement).inert), true);
    await control.click();
    await page.waitForFunction(
      () => document.querySelector("[data-mobile-menu]")?.getAttribute("aria-expanded") === "true",
    );
    assert.equal(await sidebar.evaluate((element) => (element as HTMLElement).inert), false);
    assert.match(
      await sidebar.evaluate((element) => getComputedStyle(element).transitionDuration),
      /0\.18s/,
    );
    await page.locator("[data-mobile-search]").click();
    await page.locator(".search-input").waitFor({ state: "visible" });
    await page.locator(".search-input").focus();
    await page.keyboard.press("Escape");
    await page.locator(".search-modal-overlay").waitFor({ state: "hidden" });
    assert.equal(await control.getAttribute("aria-expanded"), "true");
    assert.equal(await sidebar.evaluate((element) => (element as HTMLElement).inert), false);
    assert.equal(await control.evaluate((element) => element === document.activeElement), false);
    await page.locator(".sidebar summary").first().focus();
    const consumed = await page
      .locator(".sidebar summary")
      .first()
      .evaluate((element) => {
        const event = new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        });
        event.preventDefault();
        element.dispatchEvent(event);
        return document.querySelector(".sidebar")!.classList.contains("open");
      });
    assert.equal(consumed, true, "Sidebar must preserve Escape consumed by its focused widget");
    await page.evaluate(() => {
      document.addEventListener(
        "keydown",
        (event) => {
          document.documentElement.dataset.renderEscapeConsumed = String(event.defaultPrevented);
        },
        { once: true },
      );
    });
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("html").getAttribute("data-render-escape-consumed"), "true");
    await page.evaluate(() => delete document.documentElement.dataset.renderEscapeConsumed);
    await page.waitForFunction(
      () => document.querySelector("[data-mobile-menu]")?.getAttribute("aria-expanded") === "false",
    );
    assert.equal(await control.evaluate((element) => element === document.activeElement), true);
    assert.equal(await sidebar.evaluate((element) => (element as HTMLElement).inert), true);
    await sidebar.waitFor({ state: "hidden" });
    await control.click();
    await sidebar.waitFor({ state: "visible" });
    await control.focus();
    await page.keyboard.press("Escape");
    await sidebar.waitFor({ state: "hidden" });
    assert.equal(await control.getAttribute("aria-expanded"), "false");
    await control.click();
    await sidebar.waitFor({ state: "visible" });
  }
  const collapsed = page.locator(".sidebar details:not([open]) > summary").first();
  if (await collapsed.count()) {
    await collapsed.evaluate((element) => element.setAttribute("data-render-motion-control", ""));
    const summary = page.locator("[data-render-motion-control]");
    await summary.focus();
    // Measure intermediate rendered geometry, rather than merely checking CSS text.
    const opening = await summary.evaluateHandle(async (element) => {
      const section = element.parentElement as HTMLDetailsElement;
      element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      return {
        intermediate: section.getBoundingClientRect().height,
        animations: section.getAnimations({ subtree: true }),
      };
    });
    await (await opening.getProperty("animations")).evaluate(waitForAnimations);
    const frames = await summary.evaluate((element, { intermediate, animations }) => {
      const section = element.parentElement as HTMLDetailsElement;
      const list = section.querySelector("ul")!;
      return {
        intermediate,
        expanded: section.getBoundingClientRect().height,
        listHeight: list.getBoundingClientRect().height,
        listScrollHeight: list.scrollHeight,
        animations: animations.length,
        supported: CSS.supports("interpolate-size", "allow-keywords"),
        open: section.open,
      };
    }, opening);
    await opening.dispose();
    assert.equal(frames.open, true);
    if (frames.supported) {
      assert(frames.animations > 0, "Native disclosure must animate");
      assert(frames.intermediate < frames.expanded, "Disclosure must interpolate its height");
    }
    assert(frames.listHeight > 0, "Expanded links must have visible geometry");
    assert(frames.listHeight + 1 >= frames.listScrollHeight, "Expanded links must not be clipped");
    await page.keyboard.press("Enter");
    assert.equal(
      await summary.evaluate((element) => (element.parentElement as HTMLDetailsElement).open),
      false,
    );
    assert.equal(await summary.evaluate((element) => element === document.activeElement), true);
    await page.keyboard.press("Tab");
    assert.equal(
      await summary.evaluate((element) =>
        element.parentElement!.querySelector("ul")!.contains(document.activeElement),
      ),
      false,
      "Closing disclosure links must leave the keyboard sequence immediately",
    );
    await summary.focus();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.keyboard.press("Enter");
    const reduced = await summary.evaluate((element) => ({
      open: (element.parentElement as HTMLDetailsElement).open,
      animations: element.parentElement!.getAnimations({ subtree: true }).map((animation) => ({
        type: animation.constructor.name,
        playState: animation.playState,
        target:
          animation.effect instanceof KeyframeEffect && animation.effect.target instanceof Element
            ? animation.effect.target.outerHTML
            : null,
        pseudo: animation.effect instanceof KeyframeEffect ? animation.effect.pseudoElement : null,
        timing: animation.effect?.getComputedTiming(),
        frames: animation.effect instanceof KeyframeEffect ? animation.effect.getKeyframes() : [],
      })),
    }));
    assert.equal(reduced.open, true);
    assert.equal(
      reduced.animations.length,
      0,
      `Reduced motion must skip disclosure animation: ${JSON.stringify(reduced)}`,
    );
    await page.keyboard.press("Enter");
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  if (device === "mobile") {
    await page.locator("[data-mobile-menu]").click();
    await sidebar.waitFor({ state: "hidden" });
    assert.equal(
      await sidebar.evaluate((element) => getComputedStyle(element).transitionDuration),
      "0s",
    );
  }
}

export async function verifyThemeReadability(page: Page) {
  await verifyAuthoredLetterCase(page);
  const require = createRequire(import.meta.url);
  const native = createRequire(require.resolve("@ox-content/vite-plugin"))("@ox-content/napi") as {
    transform(
      source: string,
      options: { codeAnnotations: boolean },
    ): { html: string; errors: unknown[] };
  };
  const annotation = native.transform('```ts annotate="focus:1"\n' + annotationSource + "\n```", {
    codeAnnotations: true,
  });
  assert.deepEqual(annotation.errors, []);
  const palette = native.transform(
    '```ts\nexport function label(value: string): string {\n  return value + "Label" + 42;\n}\n```\n\n```vue\n<template><span>{{ label }}</span></template>\n```',
    { codeAnnotations: true },
  );
  assert.deepEqual(palette.errors, []);
  // A native focus annotation exercises dimmed comments even when authored
  // guides on this route contain only plain or add/remove code examples.
  const fixture = await page.evaluate(
    ({ html, source, paletteHtml }) => {
      const content = document.querySelector(".content");
      if (!content) return false;
      const container = document.createElement("div");
      container.setAttribute("data-render-annotation-control", "");
      container.innerHTML = html;
      const paletteControl = document.createElement("div");
      paletteControl.setAttribute("data-render-palette-control", "");
      paletteControl.innerHTML = paletteHtml;
      container.append(paletteControl);
      content.append(container);
      (
        globalThis as typeof globalThis & {
          __vizeDocsSyntax: { highlightAll(root: Element): void };
        }
      ).__vizeDocsSyntax.highlightAll(container);
      if (container.querySelector("code")?.textContent !== source + "\n")
        throw new Error("Native annotation source changed during highlighting");
      if (!container.querySelector(".ox-code-line--dimmed"))
        throw new Error("Native annotation control did not emit dimmed lines");
      const dimmed = [...container.querySelectorAll(".ox-code-line--dimmed .v-code__token")];
      if (!dimmed.length) throw new Error("Native dimmed annotation emitted no syntax tokens");
      if (
        dimmed.some(
          (token) =>
            getComputedStyle(token).color !==
            getComputedStyle(token.closest(".ox-code-line")!).color,
        )
      )
        throw new Error("Dimmed native syntax tokens must use their readable muted line color");
      const focused = [...container.querySelectorAll(".focused .v-code__token")];
      if (
        !focused.some(
          (token) => getComputedStyle(token).color !== getComputedStyle(dimmed[0]).color,
        )
      )
        throw new Error("Focused syntax tokens must retain their syntax palette");
      return true;
    },
    { html: annotation.html, source: annotationSource, paletteHtml: palette.html },
  );
  await verifyVisualTheme(page);
  const animations = await page.evaluateHandle(() =>
    document
      .getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity),
  );
  await animations.evaluate(waitForAnimations);
  await animations.dispose();
  const contrast = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d")!;
    const rgba = (color: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data];
    };
    const composite = (front: number[], back: number[]) => {
      const alpha = front[3] / 255;
      return front
        .slice(0, 3)
        .map((channel, index) => channel * alpha + back[index] * (1 - alpha))
        .concat(255);
    };
    const luminance = (rgb: number[]) => {
      const channels = rgb.slice(0, 3).map((channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    };
    const seen = new Set<string>();
    return [
      ...document.querySelectorAll(
        ".content pre code, .content pre .v-code__token, .content pre .ox-code-line",
      ),
    ]
      .map((element) => {
        const style = getComputedStyle(element);
        const parents: Element[] = [];
        for (let parent: Element | null = element; parent; parent = parent.parentElement)
          parents.unshift(parent);
        let background = [255, 255, 255, 255];
        for (const parent of parents)
          background = composite(rgba(getComputedStyle(parent).backgroundColor), background);
        const foreground = composite(rgba(style.color), background);
        const a = luminance(foreground),
          b = luminance(background);
        return {
          kind: element.className || "code",
          color: style.color,
          background,
          ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
          opacity: style.opacity,
          filter: style.filter,
        };
      })
      .filter((token) => {
        const key = `${token.kind}:${token.color}:${token.background.join(",")}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  });
  if (fixture)
    await page.locator("[data-render-annotation-control]").evaluate((element) => element.remove());
  for (const token of contrast) {
    assert(
      token.ratio >= 4.5,
      `${await page.title()}: ${token.kind} ${token.color} on ${token.background.join(",")} contrast ${token.ratio.toFixed(2)} < 4.5`,
    );
    if (token.kind.includes("ox-code-line--dimmed")) {
      assert.equal(token.opacity, "1");
      assert.equal(token.filter, "none");
    }
  }
  return contrast;
}

export async function verifyIntroductoryNavigation(page: Page, route: string) {
  const locale = route.match(/^\/(ja|zh-CN|pt-BR|fr)(?:\/|$)/)?.[1] ?? "en";
  const prefix = locale === "en" ? "" : `/${locale}`;
  const groups = await page.locator(".sidebar details").evaluateAll((elements) =>
    elements.map((element) => ({
      title: element.querySelector("summary")?.textContent ?? "",
      paths: [...element.querySelectorAll("a")].map((link) =>
        new URL(link.href).pathname.replace(/\/index\.html$|\/$/g, ""),
      ),
    })),
  );
  if (!groups.length) return;
  // The headings the shipped locale script names, read from the page itself.
  const headings = await page.evaluate(
    (code) =>
      (
        globalThis as {
          __vizeDocsLocales?: Record<string, { ui: { groups: Record<string, string> } }>;
        }
      ).__vizeDocsLocales?.[code]?.ui.groups,
    locale,
  );
  assert(headings, `${locale}: the page ships its sidebar headings`);
  const philosophy = `${prefix}/philosophy`;
  const mapper = `${prefix}/guide/content-mapper`;
  assert.equal(groups[0].title, headings.start, `${locale}: Getting started comes first`);
  assert.deepEqual(
    groups.filter((group) => group.paths.includes(philosophy)).map(({ title }) => title),
    [headings.start],
    `${locale}: Philosophy belongs in Getting started`,
  );
  assert.deepEqual(
    groups.filter((group) => group.paths.includes(mapper)).map(({ title }) => title),
    [headings.typeChecker],
    `${locale}: Content Mapper belongs in Type checker`,
  );
}

export async function switchDocsTheme(page: Page, theme: string, device: string) {
  if ((await page.locator("html").getAttribute("data-theme")) === theme) return;
  const entry = device === "desktop" && (await page.locator("body.entry-page").count()) > 0;
  if (entry) {
    await page.evaluate(() => scrollTo({ top: 120, behavior: "instant" }));
    await page.locator(".header.header-visible").waitFor();
  }
  await page.locator(device === "mobile" ? "[data-mobile-theme]" : ".theme-toggle").click();
  if (entry) await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
}

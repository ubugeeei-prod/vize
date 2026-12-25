import { expect, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { MUSEA_PLAY_RUNTIME_CODE } from "../../../gallery/adapters/vite-plugin/src/preview/play.ts";

interface PreviewReport {
  readonly trace: readonly { readonly name: string; readonly status: string }[];
}

/** Run the exact context injected into Musea previews against a rendered browser example. */
export async function runMuseaPreviewPlay(
  play: MuseaPlay,
  canvasElement: HTMLElement,
): Promise<PreviewReport> {
  const moduleURL = URL.createObjectURL(
    new Blob([MUSEA_PLAY_RUNTIME_CODE, "\nexport { __museaCreatePlayContext };"], {
      type: "text/javascript",
    }),
  );
  try {
    const module = (await import(/* @vite-ignore */ moduleURL)) as {
      __museaCreatePlayContext(element: HTMLElement): MuseaPlayContext & {
        __museaReport(): PreviewReport;
      };
    };
    const context = module.__museaCreatePlayContext(canvasElement);
    await play(context);
    const report = context.__museaReport();
    expect(report.trace.some((entry) => entry.status === "failed")).toBe(false);
    return report;
  } finally {
    URL.revokeObjectURL(moduleURL);
  }
}

/** Run an authored Musea play with Vitest's native browser interactions. */
export async function runMuseaPlay(play: MuseaPlay, canvasElement: HTMLElement): Promise<void> {
  const scope = page.elementLocator(canvasElement);
  const role = (name: string, options?: { name?: string | RegExp }) =>
    scope.getByRole(name as Parameters<typeof scope.getByRole>[0], options);
  const user: MuseaUserEvent = {
    click: (element) => userEvent.click(page.elementLocator(element)),
    dblClick: (element) => userEvent.dblClick(page.elementLocator(element)),
    clear: (element) => userEvent.clear(page.elementLocator(element)),
    type: (element, text) => userEvent.type(page.elementLocator(element), text),
    selectOptions: (element, values) =>
      userEvent.selectOptions(page.elementLocator(element), values),
  };
  await play({
    canvasElement,
    canvas: {
      element: canvasElement,
      getByRole: (name, options) => role(name, options).element(),
      getAllByRole: (name, options) => role(name, options).elements(),
      queryByRole: (name, options) => role(name, options).query(),
      getByText: (text) => scope.getByText(text, { exact: true }).element(),
      getAllByText: (text) => scope.getByText(text, { exact: true }).elements(),
      queryByText: (text) => scope.getByText(text, { exact: true }).query(),
      getByLabelText: (text) => scope.getByLabelText(text, { exact: true }).element(),
      queryByLabelText: (text) => scope.getByLabelText(text, { exact: true }).query(),
      querySelector: (selector) => canvasElement.querySelector(selector),
      querySelectorAll: <E extends Element = Element>(selector: string) => [
        ...canvasElement.querySelectorAll<E>(selector),
      ],
    },
    user,
    userEvent: user,
    expect: (actual) => expect(actual),
    waitFor: (assert, options) => vi.waitFor(assert, options),
    step: async (name, run) => {
      try {
        return await run();
      } catch (cause) {
        const detail = cause instanceof Error ? cause.message : String(cause);
        throw new Error(`Musea step failed: ${name}: ${detail}`, { cause });
      }
    },
  });
}

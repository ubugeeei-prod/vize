/// <reference path="../../../npm/builder/vite-musea/client.d.ts" />
import { expect } from "vitest";
import { page, userEvent } from "vitest/browser";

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
    step: async (name, run) => {
      try {
        return await run();
      } catch (cause) {
        throw new Error(`Musea step failed: ${name}`, { cause });
      }
    },
  });
}

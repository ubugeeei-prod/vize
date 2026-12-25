/**
 * What a dev server learned about its module ids, kept for the server's life.
 *
 * Every hook of a module request asks the same questions about the same id:
 * `resolveId`, `load` and both `transform` hooks each classify it, and each
 * classification crosses the native boundary. The answers kept here are pure
 * functions of the id and the resolved config: none reads the filesystem, so
 * no file event can change one. A config change resolves the plugin's config
 * again, which starts a new set (`index.ts`).
 *
 * A build keeps classifying every request afresh (`importer-request.ts`).
 */

import { classifyVitePluginRequest, resolveViteVuePath } from "@vizejs/native";

import type { VizePluginState } from "./state.ts";

export type RequestClassification = ReturnType<typeof classifyVitePluginRequest>;
export type Classify = (id: string) => RequestClassification;

/** Ids one dev server keeps answers for; past it the oldest answer is dropped. */
const ANSWERS_PER_KIND = 16_384;

function remember<V>(answers: Map<string, V>, key: string, answer: () => V): V {
  const known = answers.get(key);
  if (known !== undefined || answers.has(key)) return known as V;
  const value = answer();
  if (answers.size >= ANSWERS_PER_KIND) answers.delete(answers.keys().next().value!);
  answers.set(key, value);
  return value;
}

export class DevRequestFacts {
  readonly #classifications = new Map<string, RequestClassification>();
  readonly #answers = new Map<string, Map<string, unknown>>();

  /** `classifyVitePluginRequest`, shared by every hook: the result is frozen. */
  readonly classify: Classify = (id) =>
    remember(this.#classifications, id, () => Object.freeze(classifyVitePluginRequest(id)));

  /** The answer `answer` gives for `key`, kept under `kind` for this server's life. */
  remember<V>(kind: string, key: string, answer: () => V): V {
    let answers = this.#answers.get(kind) as Map<string, V> | undefined;
    if (!answers) {
      answers = new Map();
      this.#answers.set(kind, answers);
    }
    return remember(answers, key, answer);
  }
}

/** The dev server's request facts, or `undefined` in a build. */
export function devRequestFacts(
  state: Pick<VizePluginState, "server" | "requestFacts">,
): DevRequestFacts | undefined {
  if (state.server === null) return undefined;
  return (state.requestFacts ??= new DevRequestFacts());
}

/** The classifier for a request of `state`: kept answers on a dev server, native in a build. */
export function requestClassifier(
  state: Pick<VizePluginState, "server" | "requestFacts">,
): Classify {
  return devRequestFacts(state)?.classify ?? classifyVitePluginRequest;
}

/**
 * Whether `resolveViteVuePath` answers `id` from the strings alone. A
 * root-relative id asks the filesystem first whether the absolute path exists,
 * so only other ids are kept.
 */
function isLexicalVuePath(id: string): boolean {
  return !id.startsWith("/") || id.startsWith("/@fs/");
}

/** `resolveViteVuePath`, kept on a dev server for the ids it answers lexically. */
export function resolveVuePathFacts(
  state: Pick<VizePluginState, "server" | "requestFacts" | "root">,
  id: string,
  importer?: string,
): string {
  const facts = devRequestFacts(state);
  if (!facts || !isLexicalVuePath(id)) return resolveViteVuePath(state.root, id, importer);
  return facts.remember("vue-path", `${state.root}\0${id}\0${importer ?? ""}`, () =>
    resolveViteVuePath(state.root, id, importer),
  );
}

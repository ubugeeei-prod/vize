/**
 * One window in which the filesystem facts the plugin has observed still hold.
 *
 * Every compiled SFC indexes the identities of its dependencies, and the
 * components of one project overwhelmingly depend on the same files: 1,000
 * components typed through a 200-module barrel asked for the same 200
 * `realpath`s 1,000 times over (#13557). An epoch asks about each distinct
 * path once, absent paths included, and every compiled-module cache in the
 * process shares it.
 *
 * It is not a memo of the filesystem. An epoch ends, dropping every fact so it
 * is asked again, whenever something says the filesystem may have changed:
 *
 * - a config resolution, which begins every build and every dev server, or a
 *   build that starts without one or for an environment that already built;
 * - a host notification: `watchChange`, a hot update, or any watcher event.
 *   Directory events count, since that is how a remounted workspace link under
 *   a watched directory is reported;
 * - a compile that ran against a new revision of a TypeScript project. Nuxt
 *   rewrites `.nuxt/tsconfig.*.json` inside a directory its watcher ignores
 *   (#12871), so no host reports it. The native project capture re-validates
 *   on every compile and is the authority for that case.
 *
 * Where a path leads is the one fact a file event does not end with the
 * epoch. Each `realpath` answer is kept until an event names the path, one
 * of the directories it passes through, or the place it leads to, and every
 * event that adds or removes something drops all of them. An edit of one
 * component therefore asks about its own file again, not about the hundreds
 * of type modules behind its props, which no edit of a file's contents can
 * move. The identities derived from those answers are kept with them. A
 * config resolution or a new type project revision still drops both.
 *
 * Ending an epoch early only costs the questions again, so each plugin
 * instance ends the shared epoch on its own signals. A reader therefore sees
 * only facts observed after its own most recent signal. That is what lets the
 * environments of one `vite build --app` share an epoch: they are separate
 * plugin instances, but all of them are configured before the first one builds.
 *
 * The pre-compile's view of each SFC lives here as well (#13561): its `stat`
 * and its text are taken once in an epoch, so the environments of one build
 * compile one snapshot of a source instead of reading it once each.
 */

import fs from "node:fs";
import path from "node:path";

import type { TypeProjectContext } from "../sfc-types.ts";
import { normalizeCachePath } from "./cache-path.ts";
import {
  filesystemPathIdentities,
  probePhysicalPath,
  withoutVerbatimPrefix,
  type PhysicalPathProbe,
} from "./path-identity.ts";
import type { PrecompileFileMetadata } from "./precompile.ts";

/** One `stat` of a source file, asked of the filesystem now. */
export function statSourceFile(file: string): PrecompileFileMetadata {
  const stat = fs.statSync(file);
  return { mtimeMs: stat.mtimeMs, size: stat.size };
}

/** A native type-resolution window: the compile batches inside it read each imported type file once. */
export interface TypeResolutionWindow {
  close(): unknown;
}

/**
 * What a host reported: `"change"` when only the contents of `file` changed,
 * `"structure"` when an entry was added or removed, or when the host does not
 * say which.
 */
export type FileEventKind = "change" | "structure";

/** The kind of a `watchChange` event or a hot update (`create`, `update` or `delete`). */
export function fileEventKind(event: string | undefined): FileEventKind {
  return event === "update" ? "change" : "structure";
}

/** The identities of one path, and the paths whose answers they were derived from. */
interface PathIdentities {
  identities: readonly string[];
  asked: readonly string[];
}

/** One kept `realpath` answer, with the spellings an event is matched against. */
interface PhysicalPath {
  answer: string | null | false;
  /** The asked path and the path it leads to, compared as the platform's file names compare. */
  names: readonly string[];
}

export class FilesystemEpoch {
  #typeResolution: TypeResolutionWindow | null = null;
  readonly #identities = new Map<string, PathIdentities>();
  #identitiesComputed = 0;
  readonly #physicalPaths = new Map<string, PhysicalPath>();
  readonly #typeProjects = new Map<string, string>();
  readonly #sourceMetadata = new Map<string, PrecompileFileMetadata>();
  readonly #sources = new Map<string, string>();
  #generation = 0;

  /** A missing parent is shared by every absent path below it, so probes are kept as well. */
  readonly #probe: PhysicalPathProbe = (file) => {
    let physical = this.#physicalPaths.get(file);
    if (physical === undefined) {
      const answer = probePhysicalPath(file);
      const names = [comparable(file)];
      if (typeof answer === "string") names.push(comparable(answer));
      physical = { answer, names };
      this.#physicalPaths.set(file, physical);
    }
    return physical.answer;
  };

  /** Counts the epochs: what was learned in one holds only while this stays the same. */
  get generation(): number {
    return this.#generation;
  }

  /** How many times this epoch has derived a path's identities instead of reusing them. */
  get identitiesComputed(): number {
    return this.#identitiesComputed;
  }

  /** The filesystem may have changed: ask every question again. */
  advance(): void {
    this.#physicalPaths.clear();
    this.#identities.clear();
    this.#endEpoch();
  }

  /**
   * A host reported an event for `file`. The epoch ends as with `advance`,
   * except that where paths lead is kept when only contents changed: a
   * `realpath` answer goes when the event names its path, a directory on it,
   * or the place it leads to. Unanswerable paths go as well, since whatever
   * stopped them may have passed. Any other event drops every answer, so an
   * entry that appears or goes anywhere, a link included, is asked about again.
   *
   * A path's identities are derived from answers alone, so they are kept
   * exactly as long as every answer they were derived from.
   */
  advanceForFile(file: string, kind: FileEventKind): void {
    if (kind === "change") {
      const changed = comparable(path.resolve(withoutVerbatimPrefix(file)));
      const dropped = new Set<string>();
      for (const [asked, { answer, names }] of this.#physicalPaths) {
        if (answer === false || names.some((name) => isAtOrBelow(name, changed))) {
          this.#physicalPaths.delete(asked);
          dropped.add(asked);
        }
      }
      if (dropped.size) {
        for (const [derived, { asked }] of this.#identities) {
          if (asked.some((probed) => dropped.has(probed))) this.#identities.delete(derived);
        }
      }
    } else {
      this.#physicalPaths.clear();
      this.#identities.clear();
    }
    this.#endEpoch();
  }

  #endEpoch(): void {
    this.#generation++;
    this.releaseTypeResolution();
    this.#typeProjects.clear();
    this.#sourceMetadata.clear();
    this.#sources.clear();
  }

  /**
   * Keep one native type-resolution window open until this epoch ends or the
   * holder releases it. Each native compile batch is otherwise a window of its
   * own, which reads every imported type file again: a star barrel's modules
   * were read once per `precompileBatchSize` files. Within an epoch
   * the plugin already treats what it read as current, so its batches may
   * share those reads. `open` may return nothing on a binding without windows.
   */
  holdTypeResolution(open: () => TypeResolutionWindow | undefined): void {
    this.#typeResolution ??= open() ?? null;
  }

  /** Close the held window: the next batch reads the type files again. */
  releaseTypeResolution(): void {
    const window = this.#typeResolution;
    this.#typeResolution = null;
    window?.close();
  }

  /** `filesystemPathIdentities`, probing each path once while its answer holds. */
  pathIdentities(file: string): readonly string[] {
    const known = this.#identities.get(file);
    if (known !== undefined) return known.identities;
    this.#identitiesComputed++;
    const asked: string[] = [];
    const identities = filesystemPathIdentities(file, (probed) => {
      asked.push(probed);
      return this.#probe(probed);
    });
    // A relative path also names the working directory, which is not a filesystem fact.
    if (path.isAbsolute(file)) this.#identities.set(file, { identities, asked });
    return identities;
  }

  /**
   * The TypeScript project a compile just used. A revision other than the one
   * this epoch saw for the same root means the project's configuration changed
   * with no host event, so the facts gathered under the old revision go.
   */
  observeTypeProject(project: TypeProjectContext): void {
    const known = this.#typeProjects.get(project.root);
    if (known === project.revision) return;
    if (known !== undefined) this.advance();
    this.#typeProjects.set(project.root, project.revision);
  }

  /** `statSourceFile`, taken once in this epoch. A failure is thrown and not kept. */
  sourceMetadata(file: string): PrecompileFileMetadata {
    const key = normalizeCachePath(file);
    let metadata = this.#sourceMetadata.get(key);
    if (metadata === undefined) {
      metadata = statSourceFile(file);
      this.#sourceMetadata.set(key, metadata);
    }
    return metadata;
  }

  /** The text of a source file, read once in this epoch. A failure is thrown and not kept. */
  readSource(file: string): string {
    const key = normalizeCachePath(file);
    let source = this.#sources.get(key);
    if (source === undefined) {
      source = fs.readFileSync(file, "utf-8");
      this.#sources.set(key, source);
    }
    return source;
  }

  /** The text `readSource` holds for `file`, without reading it. */
  knownSource(file: string): string | undefined {
    return this.#sources.get(normalizeCachePath(file));
  }

  /** Keep nothing about a source that did not compile: its next reader starts from the file. */
  forgetSource(file: string): void {
    const key = normalizeCachePath(file);
    this.#sourceMetadata.delete(key);
    this.#sources.delete(key);
  }
}

/** `file` spelled so that two spellings of one name compare equal; case folds where it may not matter. */
function comparable(file: string): string {
  return process.platform === "win32" || process.platform === "darwin" ? file.toLowerCase() : file;
}

/** `file` is `directory` or lies below it. Both are absolute and comparable. */
function isAtOrBelow(file: string, directory: string): boolean {
  if (!file.startsWith(directory)) return false;
  if (file.length === directory.length) return true;
  const separator = file[directory.length];
  return (
    directory.endsWith(path.sep) ||
    separator === path.sep ||
    separator === "/" ||
    separator === "\\"
  );
}

/** The epoch of this process, shared by every plugin instance in it. */
export const processFilesystemEpoch = new FilesystemEpoch();

import path from "node:path";
import * as native from "@vizejs/native";

export interface SfcCompilation {
  compiler?: { modifiedFiles?: ReadonlySet<string> };
}

/** Some watchers report the parent directory alongside the saved module. */
export function isSingleEdit(compilation: SfcCompilation, filename: string): boolean {
  const changed = compilation.compiler?.modifiedFiles;
  return (
    !!changed?.has(filename) &&
    (changed.size === 1 || (changed.size === 2 && changed.has(path.dirname(filename))))
  );
}

interface Request {
  filePath: string;
  scopeId: string;
  source: string;
  napiOptions: native.SfcCompileOptionsNapi;
}

interface Job {
  input: Request;
  resolve: (result: native.SfcCompileResultNapi) => void;
  reject: (error: unknown) => void;
}

const queues = new WeakMap<SfcCompilation, { jobs: Job[]; timer: NodeJS.Immediate }>();
const maxGroupSize = 32;

function compileIndividually(jobs: Job[]) {
  for (const { input, resolve, reject } of jobs) {
    try {
      resolve(native.compileSfc(input.source, input.napiOptions));
    } catch (error) {
      reject(error);
    }
  }
}

function batchOptions({
  filename: _file,
  scopeId: _scope,
  sourceMap,
  ...options
}: native.SfcCompileOptionsNapi): native.BatchCompileOptionsNapi {
  return {
    ...options,
    // Extra JS loader options must not start a separate thread pool.
    threads: undefined,
    shareDependencyArrays: false,
    includeSourceMap: sourceMap,
    includeHashes: true,
    includeStyles: true,
    includeCustomBlocks: true,
    includeMacroArtifacts: true,
  };
}

function compileGroup(jobs: Job[], options: native.BatchCompileOptionsNapi) {
  if (jobs.length === 1) return compileIndividually(jobs);
  const files = jobs.map(({ input }) => ({
    path: input.filePath,
    source: input.source,
    // The single-file API takes data-v-<id>, the batch API takes the raw id.
    scopeId: input.scopeId,
  }));
  let rows: native.BatchFileResultNapi[];
  try {
    rows = native.compileSfcBatchWithResults(files, options).results;
    // Older bindings may generate their own scope IDs. Validate the whole
    // response before publishing any file to the loader or its cache.
    if (
      rows.length !== files.length ||
      files.some((file, i) => {
        const row = rows[i];
        return (
          row?.path !== file.path ||
          row.scopeId !== file.scopeId ||
          typeof row.code !== "string" ||
          !Array.isArray(row.errors) ||
          !Array.isArray(row.warnings) ||
          !Array.isArray(row.styles) ||
          !Array.isArray(row.customBlocks) ||
          !Array.isArray(row.macroArtifacts)
        );
      })
    ) {
      return compileIndividually(jobs);
    }
  } catch {
    // Recover individual diagnostics if the batch call itself failed.
    return compileIndividually(jobs);
  }
  for (const [i, job] of jobs.entries()) job.resolve(rows[i]);
}

function flush(compilation: SfcCompilation, jobs: Job[]) {
  queues.delete(compilation);
  if (jobs.length === 1 || typeof native.compileSfcBatchWithResults !== "function") {
    return compileIndividually(jobs);
  }
  // The compiler already orders the effective native options for its cache.
  // Adapter-only inputs (assets, custom element mode) stay with each file.
  const groups = new Map<string, { options: native.BatchCompileOptionsNapi; jobs: Job[] }>();
  for (const job of jobs) {
    const options = batchOptions(job.input.napiOptions);
    // A JS configuration can supply a throwing serializer. Keep the
    // failure on its own loader even when flushing from setImmediate.
    let key: string;
    try {
      key = JSON.stringify(options);
    } catch (error) {
      job.reject(error);
      continue;
    }
    let group = groups.get(key);
    if (!group) {
      group = { options, jobs: [] };
      groups.set(key, group);
    }
    group.jobs.push(job);
  }
  for (const group of groups.values()) compileGroup(group.jobs, group.options);
}

export function enqueueSfc(
  compilation: SfcCompilation,
  input: Request,
): Promise<native.SfcCompileResultNapi> {
  return new Promise((resolve, reject) => {
    let queue = queues.get(compilation);
    if (!queue) {
      const jobs: Job[] = [];
      queue = { jobs, timer: setImmediate(flush, compilation, jobs) };
      queues.set(compilation, queue);
    }
    queue.jobs.push({ input, resolve, reject });
    if (queue.jobs.length === maxGroupSize) {
      clearImmediate(queue.timer);
      flush(compilation, queue.jobs);
    }
  });
}

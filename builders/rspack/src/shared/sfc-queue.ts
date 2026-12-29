import path from "node:path";
import { compileSfc, type SfcCompileOptionsNapi, type SfcCompileResultNapi } from "@vizejs/native";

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
  source: string;
  napiOptions: SfcCompileOptionsNapi;
}

interface Job {
  input: Request;
  resolve: (result: SfcCompileResultNapi) => void;
  reject: (error: unknown) => void;
}

const queues = new WeakMap<SfcCompilation, { jobs: Job[]; timer: NodeJS.Immediate }>();
const maxGroupSize = 32;

// Synchronous compileSfc calls in one turn share native imported-type resolution.
// Detach before calling native code so new work always gets its own flush.
function flush(compilation: SfcCompilation, jobs: Job[]) {
  queues.delete(compilation);
  for (const { input, resolve, reject } of jobs) {
    try {
      resolve(compileSfc(input.source, input.napiOptions));
    } catch (error) {
      reject(error);
    }
  }
}

export function enqueueSfc(
  compilation: SfcCompilation,
  input: Request,
): Promise<SfcCompileResultNapi> {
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

import { statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

/**
 * Whether a path, relative to the root the dev server serves, is a file inside
 * that root. Vite serves such a file under the same relative URL, whatever
 * directory it sits in.
 */
export function createServedFileProbe(root: string | undefined): (path: string) => boolean {
  if (!root) return () => false;
  return (path) => {
    const file = resolve(root, path);
    const inside = relative(root, file);
    if (!inside || inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
      return false;
    }
    try {
      return statSync(file, { throwIfNoEntry: false })?.isFile() === true;
    } catch {
      // A path through a file, or one the platform cannot name, is not served.
      return false;
    }
  };
}

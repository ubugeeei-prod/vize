/** Controls must establish real checking and unchanged authored input. */
import assert from "node:assert/strict";
import { isAbsolute, relative, resolve } from "node:path";

export const PROCESS_CONTROL_KINDS = ["script", "template", "component-prop"] as const;
export type ProcessControlKind = (typeof PROCESS_CONTROL_KINDS)[number];

export function negativeProcessSource(source: string, kind: ProcessControlKind) {
  const [before, after] =
    kind === "script"
      ? ["</script>", 'const __vizeBenchNegative: number = "wrong";\n</script>']
      : kind === "template"
        ? ["{{ label }}", "{{ row.missing }}"]
        : [':label="row.title"', ':label="row.rank"'];
  assert(source.includes(before), `control marker missing: ${kind}`);
  return source.replace(before, after);
}

export function assertProcessCoverage(
  stdout: string,
  directory: string,
  root: string,
  expected: string[],
) {
  const files = stdout
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean);
  assert(files.length > 0, "empty --listFilesOnly observation");
  const sfcs = files
    .filter((file) => file.endsWith(".vue"))
    .map((file) =>
      relative(root, isAbsolute(file) ? file : resolve(directory, file)).replaceAll("\\", "/"),
    )
    .sort();
  assert.deepEqual(sfcs, [...expected].sort(), "mapper program lost or added an SFC");
  return { programFiles: files.length, sfcs };
}

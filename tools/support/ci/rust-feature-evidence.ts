/** Refuse a green Cargo exit that did not execute the moved Rust test surface. */
export function assertRustFeatureTestEvidence(
  stdout: string,
  requiredTests: readonly string[],
): void {
  if (requiredTests.length === 0) throw new Error("Rust feature test guard is empty");
  const output = stdout.replaceAll("\r\n", "\n");
  const summaries = [...output.matchAll(/^test result: ok\. ([1-9]\d*) passed; 0 failed; /gmu)];
  if (summaries.length !== 1)
    throw new Error("Rust feature command must report one nonzero successful harness");
  const passed = Number(summaries[0]![1]);
  const successes = new Set(
    [...output.matchAll(/^test (.+?)(?: - should panic)? \.\.\. ok$/gmu)].map((match) => match[1]!),
  );
  if (passed < requiredTests.length || passed !== successes.size)
    throw new Error("Rust feature harness count disagrees with named successes");
  for (const name of requiredTests)
    if (!successes.has(name)) throw new Error(`Required Rust feature test did not pass: ${name}`);
}

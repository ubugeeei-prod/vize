// TS-24 builds one library closure twice, with and without default features.
export const stagePackages = [
  "vize_shared_lib",
  "vize_ir_l1",
  "vize_ir_l2",
  "vize_ir_l3",
  "vize_compiler_emitter",
  "vize_ir_l1_to_l2",
  "vize_ir_l2_to_l3",
] as const;

function defaultBuild(packages: readonly string[]) {
  const args = packages.map((name) => `-p ${name}`).join(" ");
  return `cargo build ${args} --lib --target wasm32-wasip2`;
}

export const defaultLane = defaultBuild(stagePackages);
export const noDefaultLane = `${defaultLane} --no-default-features`;
export const portabilityStep = "Davinci no_std stage-library portability lanes (TS-24)";
export const portabilityRun = `${defaultLane} && ${noDefaultLane}`;

// The extraction fixture predates the move of the DOM emitter into L4 and the role names.
const previous = defaultBuild([
  "vize_l0",
  "vize_l1",
  "vize_l2",
  "vize_l3",
  "vize_l1_to_l2",
  "vize_l2_to_l3",
]);
export const portabilityRunBeforeL4 = `${previous} && ${previous} --no-default-features`;

// Horizontal shell separators are equivalent here. Preserve line breaks and
// every argument, operator and target in the historical job comparison.
export function normalizePortabilityRun(run: string | undefined) {
  return run?.trim().replace(/[ \t]+/g, " ");
}

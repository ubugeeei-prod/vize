import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { stripVTControlCharacters } from "node:util";

export const admitted = [
  "components.tsrx",
  "mount/and.tsrx",
  "mount/attributes.tsrx",
  "mount/branches.tsrx",
  "mount/counter.tsrx",
  "mount/default.tsrx",
  "mount/directive.tsrx",
  "mount/dynamic.tsrx",
  "mount/empty-consumers.tsrx",
  "mount/empty-fragments.tsrx",
  "mount/empty.tsrx",
  "mount/loops.tsrx",
  "mount/map.tsrx",
  "mount/nested.tsrx",
  "mount/props.tsrx",
  "mount/returns.tsrx",
  "mount/shadow.tsrx",
  "mount/slots.tsrx",
  "mount/typed.tsrx",
  "mount/values.tsrx",
  "syntax-arrow-generic.tsrx",
  "syntax-asi.tsrx",
  "syntax-compare.tsrx",
  "syntax-empty-container.tsrx",
  "syntax-for-destructure.tsrx",
  "syntax-generic-tags.tsrx",
  "syntax-gt-text.tsrx",
  "syntax-template-literal-attr.tsrx",
  "syntax-trailing-semi-render.tsrx",
  "syntax-url-text.tsrx",
] as const;

export function digest(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

export interface Allocation {
  name: string;
  phase: string;
  eraseTypes: boolean;
  calls: number;
  requestedBytes: number;
  incrementalPeakBytes: number;
}

export function compareAllocations(base: Allocation[], head: Allocation[], eraseTypes = false) {
  assert.equal(base.length, admitted.length * 2);
  assert.equal(head.length, base.length);
  const rows = base.map((before, index) => {
    const after = head[index]!;
    assert.deepEqual([after.name, after.phase], [before.name, before.phase]);
    assert.equal(before.eraseTypes, eraseTypes);
    assert.equal(after.eraseTypes, eraseTypes);
    assert.equal(before.name, admitted[index % admitted.length]);
    assert.equal(before.phase, index < admitted.length ? "cold" : "warm");
    for (const field of ["calls", "requestedBytes", "incrementalPeakBytes"] as const) {
      assert.ok(Number.isSafeInteger(before[field]) && before[field] > 0, `missing base ${field}`);
      assert.ok(Number.isSafeInteger(after[field]) && after[field] > 0, `missing head ${field}`);
    }
    return {
      name: before.name,
      phase: before.phase,
      base: before,
      head: after,
      regressed:
        after.calls > before.calls ||
        after.requestedBytes > before.requestedBytes ||
        after.incrementalPeakBytes > before.incrementalPeakBytes,
    };
  });
  return { rows, regressed: rows.some((row) => row.regressed) };
}

export function median(values: number[]) {
  assert.ok(values.length > 0 && values.every((value) => Number.isFinite(value) && value > 0));
  const sorted = [...values].sort((left, right) => left - right);
  const center = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[center]! : (sorted[center - 1]! + sorted[center]!) / 2;
}

export function compilerCommand(stderr: string, allocations: boolean): string {
  const commands = stripVTControlCharacters(stderr)
    .split(/\r?\n/)
    .filter(
      (line) => line.includes("Running ") && line.includes("--crate-name tsrx_no_map_observer"),
    );
  assert.equal(commands.length, 1, "one actual observer rustc invocation is required");
  const command = commands[0]!;
  for (const flag of [
    "-C opt-level=3",
    "-C lto=thin",
    "-C codegen-units=16",
    "examples/tsrx_no_map_observer/main.rs",
  ])
    assert.ok(command.includes(flag), `actual compiler command omitted ${flag}`);
  assert.equal(
    /--cfg(?:=| )tsrx_observe_alloc(?: |`|$)/.test(command),
    allocations,
    "allocation instrumentation must be separate from latency",
  );
  return command;
}

export function sampleNanos(
  sample: {
    mode: string;
    eraseTypes: boolean;
    modules: number;
    iterations: number;
    bytes: number;
    nanos: number;
  },
  mode: string,
  codeBytes: number,
  eraseTypes = false,
): number {
  assert.equal(sample.mode, mode);
  assert.equal(sample.eraseTypes, eraseTypes);
  assert.equal(sample.modules, 30);
  assert.equal(sample.iterations, mode === "cold" ? 1 : 8);
  assert.equal(
    sample.bytes,
    codeBytes * sample.iterations,
    "every timed packet must execute the verified corpus output",
  );
  assert.ok(Number.isSafeInteger(sample.nanos) && sample.nanos > 0);
  return sample.nanos / sample.iterations;
}

export function observe(base: string, head: string, output: string) {
  fs.mkdirSync(output, { recursive: true });
  const raw = path.join(output, "raw");
  fs.mkdirSync(raw, { recursive: true });
  const invoke = (
    program: string,
    args: string[],
    cwd: string,
    label: string,
    env = process.env,
  ) => {
    const started = new Date().toISOString();
    const result = spawnSync(program, args, {
      cwd,
      env,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      timeout: 15 * 60_000,
    });
    fs.writeFileSync(path.join(raw, `${label}.stdout`), result.stdout ?? "");
    fs.writeFileSync(path.join(raw, `${label}.stderr`), result.stderr ?? "");
    fs.writeFileSync(
      path.join(raw, `${label}.json`),
      JSON.stringify(
        {
          program,
          args,
          cwd,
          started,
          status: result.status,
          signal: result.signal,
          error: result.error?.message ?? null,
          rustupToolchain: env.RUSTUP_TOOLCHAIN,
          rustflags: env.RUSTFLAGS ?? null,
          encodedRustflags: env.CARGO_ENCODED_RUSTFLAGS ?? null,
          target: env.CARGO_TARGET_DIR ?? null,
        },
        null,
        2,
      ),
    );
    assert.equal(result.error, undefined, label);
    assert.equal(result.signal, null, label);
    assert.equal(result.status, 0, `${label}: ${result.stderr}`);
    return result.stdout.trim();
  };
  const sourceRoot = path.resolve(import.meta.dirname, "../../..");
  const observer = fs.readFileSync(
    path.join(sourceRoot, "tools/benchmarks/scripts/tsrx-no-map-observer.rs.txt"),
  );
  const allocator = fs.readFileSync(
    path.join(sourceRoot, "tools/benchmarks/scripts/content-mapper-normalize-alloc.rs.txt"),
  );
  const baseSha = invoke("git", ["rev-parse", "HEAD"], base, "base-sha");
  const headSha = invoke("git", ["rev-parse", "HEAD"], head, "head-sha");
  assert.match(baseSha, /^[a-f0-9]{40}$/);
  assert.match(headSha, /^[a-f0-9]{40}$/);
  assert.notEqual(baseSha, headSha);
  assert.equal(
    baseSha,
    process.env.NOMAP_BASE_SHA,
    "baseline must match the immutable workflow input",
  );
  assert.equal(
    headSha,
    process.env.NOMAP_HEAD_SHA,
    "candidate must match the immutable workflow input",
  );
  invoke("git", ["merge-base", "--is-ancestor", baseSha, headSha], head, "ancestry");
  const recipes = ["Cargo.toml", "Cargo.lock", "rust-toolchain.toml", ".cargo/config.toml"].map(
    (file) => {
      const before = fs.readFileSync(path.join(base, file));
      const after = fs.readFileSync(path.join(head, file));
      assert.deepEqual(after, before, `measurement recipe changed: ${file}`);
      return { file, sha256: digest(before) };
    },
  );
  const inputs = admitted.map((name) => {
    const file = path.join("tests/_fixtures/tsrx", name);
    const bytes = fs.readFileSync(path.join(head, file));
    assert.deepEqual(bytes, fs.readFileSync(path.join(base, file)), `changed fixture ${name}`);
    return [name, bytes.toString("utf8")];
  });
  const inputFile = path.join(output, "inputs.json");
  fs.writeFileSync(inputFile, JSON.stringify(inputs));
  const binaries: Record<string, string> = {};
  const sizes: Record<string, number> = {};
  const actualCompilerCommands: Record<string, string> = {};
  const rustc = invoke("rustc", ["-vV"], head, "rustc");
  assert.match(rustc, /^release: 1\.100\.0$/m);
  const cargo = invoke("cargo", ["-vV"], head, "cargo");
  for (const [side, root] of [
    ["base", base],
    ["head", head],
  ]) {
    assert.equal(
      invoke("git", ["status", "--porcelain", "--untracked-files=no"], root!, `clean-${side}`),
      "",
    );
    const directory = path.join(root!, "davinci/vize_l4/examples/tsrx_no_map_observer");
    assert.equal(fs.existsSync(directory), false, "observer may not overwrite a source product");
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, "main.rs"), observer);
    fs.writeFileSync(path.join(directory, "allocations.rs"), allocator);
    const env = {
      ...process.env,
      CARGO_INCREMENTAL: "0",
      CARGO_TARGET_DIR: path.join(output, `target-${side}`),
    };
    assert.equal(
      fs.existsSync(env.CARGO_TARGET_DIR),
      false,
      "independent targets must start empty",
    );
    const args = [
      "rustc",
      "--verbose",
      "--locked",
      "--profile",
      "ci-opt",
      "-p",
      "vize_l4",
      "--features",
      "typescript",
      "--example",
      "tsrx_no_map_observer",
      "--",
      "--check-cfg=cfg(tsrx_observe_alloc)",
    ];
    invoke("cargo", args, root!, `build-${side}-latency`, env);
    actualCompilerCommands[`${side}-latency`] = compilerCommand(
      fs.readFileSync(path.join(raw, `build-${side}-latency.stderr`), "utf8"),
      false,
    );
    const binary = path.join(env.CARGO_TARGET_DIR, "ci-opt/examples/tsrx_no_map_observer");
    const normal = path.join(output, `${side}-latency`);
    fs.copyFileSync(binary, normal);
    fs.chmodSync(normal, 0o755);
    binaries[`${side}-latency`] = normal;
    sizes[side!] = fs.statSync(normal).size;
    invoke("size", [normal], root!, `size-${side}-observer`);
    const symbols = invoke(
      "nm",
      ["--print-size", "--size-sort", "--demangle", normal],
      root!,
      `symbols-${side}-observer`,
    );
    for (const name of ["compile", "dom::module", "dom::definition", "erase::erase"]) {
      const matches = symbols
        .split("\n")
        .filter((line) => line.endsWith(` vize_l4::lang::tsrx::${name}`));
      assert.equal(matches.length, 1, `ambiguous ${side} native call boundary: ${name}`);
      const [start, length] = matches[0]!.split(/\s+/);
      assert.match(start!, /^[a-f0-9]+$/);
      assert.match(length!, /^[a-f0-9]+$/);
      assert.ok(parseInt(length!, 16) > 0, `empty ${side} native call boundary: ${name}`);
      const end = (parseInt(start!, 16) + parseInt(length!, 16)).toString(16);
      invoke(
        "objdump",
        [
          "--disassemble",
          "--demangle",
          `--start-address=0x${start}`,
          `--stop-address=0x${end}`,
          normal,
        ],
        root!,
        `assembly-${side}-${name.replaceAll("::", "-")}`,
      );
    }
    invoke("cargo", [...args, "--cfg=tsrx_observe_alloc"], root!, `build-${side}-allocations`, env);
    actualCompilerCommands[`${side}-allocations`] = compilerCommand(
      fs.readFileSync(path.join(raw, `build-${side}-allocations.stderr`), "utf8"),
      true,
    );
    const counted = path.join(output, `${side}-allocations`);
    fs.copyFileSync(binary, counted);
    fs.chmodSync(counted, 0o755);
    binaries[`${side}-allocations`] = counted;
  }
  const measure = (eraseTypes: boolean) => {
    const variantArgs = eraseTypes ? ["true"] : [];
    const label = (name: string) => (eraseTypes ? `erasure-${name}` : name);
    const original = JSON.parse(
      invoke(
        binaries["base-latency"]!,
        ["verify", inputFile, ...variantArgs],
        base,
        label("verify-base"),
      ),
    );
    const changed = JSON.parse(
      invoke(
        binaries["head-latency"]!,
        ["verify", inputFile, ...variantArgs],
        head,
        label("verify-head"),
      ),
    );
    assert.deepEqual(changed, original, "every NoMap output byte must match the frozen base");
    assert.deepEqual(
      original.map((row: string[]) => row[0]),
      admitted,
    );
    const codeBytes = original.reduce(
      (bytes: number, [, code]: string[]) => bytes + Buffer.byteLength(code!, "utf8"),
      0,
    );
    const allocations = compareAllocations(
      JSON.parse(
        invoke(
          binaries["base-allocations"]!,
          ["allocations", inputFile, ...variantArgs],
          base,
          label("allocations-base"),
        ),
      ),
      JSON.parse(
        invoke(
          binaries["head-allocations"]!,
          ["allocations", inputFile, ...variantArgs],
          head,
          label("allocations-head"),
        ),
      ),
      eraseTypes,
    );
    const latency: Record<string, unknown> = {};
    for (const mode of ["cold", "warm"]) {
      const samples: Record<string, number[]> = { base: [], head: [] };
      for (let block = 0; block < 6; block++) {
        for (const [index, side] of ["base", "head", "head", "base"].entries()) {
          const sample = JSON.parse(
            invoke(
              binaries[`${side}-latency`]!,
              [mode, inputFile, ...variantArgs],
              side === "base" ? base : head,
              label(`${mode}-${block}-${index}-${side}`),
            ),
          );
          samples[side]!.push(sampleNanos(sample, mode, codeBytes, eraseTypes));
        }
      }
      latency[mode] = {
        rawNanosPerCorpus: samples,
        baseMedian: median(samples.base!),
        headMedian: median(samples.head!),
        ratio: median(samples.head!) / median(samples.base!),
      };
    }
    return { original, codeBytes, allocations, latency };
  };
  const { original, codeBytes, allocations, latency } = measure(false);
  const erased = measure(true);
  assert.notDeepEqual(
    erased.original,
    original,
    "the erasure variant must actually transform the TypeScript corpus",
  );
  for (const [side, root] of [
    ["base", base],
    ["head", head],
  ]) {
    const observed = invoke(
      "git",
      ["status", "--porcelain", "--untracked-files=all"],
      root!,
      `final-custody-${side}`,
    );
    assert.deepEqual(observed.split("\n").sort(), [
      "?? davinci/vize_l4/examples/tsrx_no_map_observer/allocations.rs",
      "?? davinci/vize_l4/examples/tsrx_no_map_observer/main.rs",
    ]);
    const directory = path.join(root!, "davinci/vize_l4/examples/tsrx_no_map_observer");
    assert.equal(digest(fs.readFileSync(path.join(directory, "main.rs"))), digest(observer));
    assert.equal(
      digest(fs.readFileSync(path.join(directory, "allocations.rs"))),
      digest(allocator),
    );
  }
  const report = {
    schema: 2,
    baseSha,
    headSha,
    toolchain: rustc,
    cargo,
    actualCompilerCommands,
    codeBytes,
    observerSha256: digest(observer),
    allocatorSha256: digest(allocator),
    inputSha256: digest(fs.readFileSync(inputFile)),
    profile: "ci-opt",
    recipes,
    features: ["typescript"],
    options: { target: "dom", sourceMap: false, eraseTypes: false },
    allocator: "System, allocation-only binary; requested heap bytes, not stack or RSS",
    outputHashes: original.map(([name, code]: string[]) => ({ name, sha256: digest(code!) })),
    host: {
      platform: process.platform,
      arch: process.arch,
      cpus: os.cpus().map((cpu) => cpu.model),
      totalMemory: os.totalmem(),
    },
    observerArtifactBytes: sizes,
    shippingArtifactSizeQualified: false,
    artifactHashes: Object.fromEntries(
      Object.entries(binaries).map(([name, binary]) => [name, digest(fs.readFileSync(binary))]),
    ),
    latency,
    allocations,
    erasure: {
      options: { target: "dom", sourceMap: false, eraseTypes: true },
      codeBytes: erased.codeBytes,
      outputHashes: erased.original.map(([name, code]: string[]) => ({
        name,
        sha256: digest(code!),
      })),
      latency: erased.latency,
      allocations: erased.allocations,
    },
    latencyIsObservationWithoutNewBudget: true,
  };
  fs.writeFileSync(path.join(output, "report.json"), JSON.stringify(report, null, 2));
  const summary = `TSRX NoMap ${baseSha} → ${headSha}\n\n30 exact output hashes per variant; 120 cold/warm allocation windows.\n\neraseTypes=false\n${JSON.stringify(latency, null, 2)}\n\neraseTypes=true\n${JSON.stringify(erased.latency, null, 2)}\n\nObserver ELF bytes (not shipping artifacts): ${JSON.stringify(sizes)}\nAllocation regression: raw=${allocations.regressed}, erased=${erased.allocations.regressed}\n`;
  fs.writeFileSync(path.join(output, "summary.md"), summary);
  process.stdout.write(summary);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  assert.equal(
    allocations.regressed || erased.allocations.regressed,
    false,
    "NoMap allocation traffic or incremental peak grew; preserve the raw evidence",
  );
}

if (process.argv[1] === import.meta.filename) {
  const [base, head, output] = process.argv.slice(2);
  assert.ok(base && head && output, "expected base, head and evidence directories");
  observe(path.resolve(base), path.resolve(head), path.resolve(output));
}

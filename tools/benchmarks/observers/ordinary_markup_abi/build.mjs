import assert from "node:assert/strict";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import path from "node:path";
import { PIN, EXAMPLE, buildArgs, save } from "./state.mjs";
import { receipt, assertNoAmbientCargo } from "./custody.mjs";
import { dependencySource } from "./archive.mjs";
import { parseCargo, validateBuild } from "./build-contract.mjs";
// Ownership is independent of success/profile/features. Refused genuine outputs
// remain evidence, while Cargo metadata never authorizes reading foreign bytes.
function ownedProducer(row, variant, root, target) {
  assert.equal(realpathSync(root), root);
  assert.equal(realpathSync(target), target);
  assert.equal(typeof row.executable, "string");
  assert(path.isAbsolute(row.executable) && path.normalize(row.executable) === row.executable);
  assert(
    row.executable.startsWith(target + path.sep),
    "producer outside exact fresh variant target",
  );
  assert.equal(row.manifest_path, `${root}/crates/vize_patina/Cargo.toml`);
  assert.equal(typeof row.package_id, "string");
  assert(row.package_id.startsWith(`path+file://${root}/crates/vize_patina#`));
  assert.equal(row.target.name, variant.layout ? "vize_patina" : EXAMPLE);
  assert.equal(
    row.target.src_path,
    `${root}/crates/vize_patina/${variant.layout ? "src/lib.rs" : `examples/${EXAMPLE}/main.rs`}`,
  );
  assert.deepEqual(row.target.kind, [variant.layout ? "lib" : "example"]);
  assert.deepEqual(row.target.crate_types, [variant.layout ? "lib" : "bin"]);
  const stat = lstatSync(row.executable);
  assert(stat.isFile() && !stat.isSymbolicLink(), "producer must be a real regular file");
  assert.equal(realpathSync(row.executable), row.executable, "producer path must be canonical");
  return row.executable;
}
export function buildOne(context, variant) {
  const { paths, out, manifest, command, checkpoint, sources } = context;
  const root = paths[variant.role],
    target = path.join(
      process.env.RUNNER_TEMP,
      `ordinary-abi-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}-${variant.id}`,
    );
  assert(!existsSync(target));
  mkdirSync(target);
  const env = { ...process.env, CARGO_HOME: manifest.cargo_home, CARGO_TARGET_DIR: target };
  assertNoAmbientCargo(root, manifest.cargo_home);
  const result = command(`cargo-${variant.id}`, "cargo", buildArgs(variant), {
    cwd: root,
    env,
    timeout: 2400000,
    required: false,
  });
  const partial = {
    variant,
    target_root: target,
    stdout: result.row.stdout,
    stderr: result.row.stderr,
    command: result.row,
    validated: false,
  };
  manifest.builds.push(partial);
  checkpoint();
  // Establish intrinsic ownership before copying; profile/features/completion
  // remain later checks so genuine refused/failed producer outputs are retained.
  const candidates = result.stdout
    .split("\n")
    .filter(Boolean)
    .flatMap((line) => {
      try {
        const row = JSON.parse(line);
        return row.reason === "compiler-artifact" &&
          row.executable &&
          row.target?.name === (variant.layout ? "vize_patina" : EXAMPLE)
          ? [row]
          : [];
      } catch {
        return [];
      }
    });
  partial.partial_images = [];
  partial.refused_images = [];
  for (const [index, row] of candidates.entries()) {
    try {
      ownedProducer(row, variant, root, target);
    } catch (error) {
      partial.refused_images.push({ index, executable: row.executable, refusal: error.message });
      checkpoint();
      continue;
    }
    const file = path.join(out, "elf", `${variant.id}-${index}.elf`);
    copyFileSync(row.executable, file, 1);
    partial.partial_images.push({ producer: receipt(row.executable), retained: receipt(file) });
    checkpoint();
  }
  assert.equal(
    partial.refused_images.length,
    0,
    "unowned/unsafe producer metadata refused; raw Cargo and genuinely owned outputs retained",
  );
  assert.equal(result.row.error, null);
  assert.equal(result.row.signal, null);
  assert.equal(result.row.status, 0, "Cargo failed; partial records/images retained");
  const records = parseCargo(result.stdout);
  assert.equal(partial.partial_images.length, 1);
  const image = partial.partial_images[0];
  assert.equal(image.producer.sha256, image.retained.sha256);
  const binding = {
    id: variant.id,
    sha: PIN[variant.role].sha,
    tree: PIN[variant.role].tree,
    source_root: root,
    target_root: target,
    executable: image.producer.file,
    runtime: image.retained.file,
    elf_sha256: image.retained.sha256,
  };
  const actual = validateBuild(
    variant,
    records,
    result.stderr,
    binding,
    readFileSync(image.retained.file),
  );
  assert(
    actual.rustc.includes(manifest.compiler_files.rustc.invoked),
    "Cargo actual compiler matches retained toolchain authority",
  );
  const sourceCopy = !manifest.dependencies[variant.role];
  const dependency = dependencySource(
    root,
    actual.smallvec,
    path.join(out, "smallvec-1.16.3.crate"),
    out,
    variant.role,
    sourceCopy,
  );
  manifest.dependencies[variant.role] = dependency;
  Object.assign(partial, {
    binding,
    producer: image.producer,
    retained: image.retained,
    validated: true,
  });
  checkpoint();
  sources();
  return actual;
}
export function staticImage(context, build) {
  const { out, command } = context;
  for (const [label, exe, args] of [
    ["header", "/usr/bin/readelf", ["-h", "-l", "-n", build.runtime]],
    ["symbols", "/usr/bin/nm", ["-a", "-n", "-S", "-C", build.runtime]],
    ["unwind", "/usr/bin/readelf", ["--debug-dump=frames-interp", build.runtime]],
  ])
    command(`${build.id}-${label}`, exe, args, { readOutput: false });
  if (build.layout || build.mode !== "normal") return;
  const file = path.join(out, `${build.id}-symbols.stdout`);
  assert(receipt(file).bytes <= 32 * 1024 ** 2);
  const matches = readFileSync(file, "utf8")
    .split("\n")
    .flatMap((line) => {
      const row = line.match(/^([a-f0-9]+) ([a-f0-9]+) [tT] (.+)$/u);
      return row &&
        /(?:vize_patina::(?:markup::(?:l2|rule|document)|linter::.*lint_|rules::vue::no_multi_spaces)|ordinary_markup_abi_observer::(?:main|queries::|metadata::|policy::))/u.test(
          row[3],
        )
        ? [{ start: BigInt("0x" + row[1]), size: BigInt("0x" + row[2]), name: row[3] }]
        : [];
    });
  assert(matches.length <= 1024);
  const ranges = [
    ...new Map(
      matches.filter((row) => row.size > 0n).map((row) => [`${row.start}/${row.size}`, row]),
    ).values(),
  ];
  assert(ranges.reduce((n, row) => n + row.size, 0n) <= 16n * 1024n * 1024n);
  save(path.join(out, `${build.id}-selected-symbols.json`), {
    source_sha: build.sha,
    elf: build.elf,
    criterion:
      "all retained nm text symbols matching declared product ordinary index/metadata/linter/NoMultiSpaces namespaces; no artificial inline boundaries; absent inlined bodies not frame proof",
    symbols: matches.map((row) => ({
      ...row,
      start: row.start.toString(16),
      size: row.size.toString(16),
    })),
  });
  for (const [index, row] of ranges.entries())
    command(
      `${build.id}-selected-${index}`,
      "/usr/bin/objdump",
      [
        "-d",
        "-C",
        `--start-address=0x${row.start.toString(16)}`,
        `--stop-address=0x${(row.start + row.size).toString(16)}`,
        build.runtime,
      ],
      { readOutput: false },
    );
}

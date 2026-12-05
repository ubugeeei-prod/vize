// FIRST functional observation only; no timing/work/heap or gate completion credit.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  Commands,
  nativeLabel,
  authenticateImage,
  hash,
  physical,
  readCargoMessages,
  retainCargoExecutables,
  save,
  successful,
  verifyRustc,
  parseTestList,
  type Image,
} from "./protocol.ts";
import {
  inventory,
  payloadInventory,
  pinFiles,
  retainedBytes,
  validateScenes,
  type Pin,
} from "./custody.ts";
import { authenticateHost, bootstrap, finalHost, linuxPreflight } from "./linux-host.ts";

type Pins = {
  base: string;
  parent: string;
  firstProducer: string;
  previousProducer: string;
  files: Pin[];
  unchanged: Pin[];
  driverFiles: string[];
  sassIntegrity: string;
  providerFiles: Pin[];
};
const directory = path.dirname(fileURLToPath(import.meta.url));
const driver = fs.realpathSync(path.resolve(directory, "../../../.."));
const source = fs.realpathSync(process.argv[2]!);
const out = path.resolve(process.argv[3]!);
assert(!fs.existsSync(out), "refusing to overwrite evidence");
fs.mkdirSync(out, { recursive: true });
const commands = new Commands(out, 50 * 60_000, 55 * 60_000);
const errors: string[] = [],
  images: Image[] = [];
const custody: { root: string; label: string; before: Awaited<ReturnType<typeof inventory>> }[] =
  [];
const pins = JSON.parse(physical(path.join(directory, "pins.json")).toString()) as Pins;
const sha = process.env.DRIVER_SHA ?? "";
const env: NodeJS.ProcessEnv = Object.fromEntries(
  ["PATH", "HOME", "USER", "TMPDIR", "RUSTUP_HOME"].flatMap((key) =>
    process.env[key] ? [[key, process.env[key]]] : [],
  ),
);
Object.assign(env, {
  LANG: "C",
  LC_ALL: "C",
  RUSTUP_TOOLCHAIN: "1.100.0",
  CARGO_INCREMENTAL: "0",
  CARGO_TERM_COLOR: "never",
  CARGO_BUILD_JOBS: "8",
  CARGO_HOME: path.join(out, "cargo-home"),
  GITHUB_SHA: sha,
});
const git = async (label: string, root: string, argv: string[]) =>
  successful(
    await commands.run(label, "git", ["--no-replace-objects", ...argv], root, env, 120_000),
  );
const provider = path.join(out, "provider");
let providerBefore: ReturnType<typeof payloadInventory> | undefined;
let managedHost: Awaited<ReturnType<typeof bootstrap>> | undefined;
const testNames = {
  scss_products: [
    "observed_scss::corpus::every_admitted_scss_input_matches_the_project_preprocessor",
    "observed_scss::grammar::admitted_grammar_matches_the_complete_project_preprocessor",
    "observed_scss::profile::one_structure_serves_css_classes_and_definition_queries",
    "source_definitions_select_the_visible_assignment_across_nested_rules_and_aliases",
    "the_entire_program_refuses_unsupported_or_unresolved_statements",
  ],
  scss_local_variables: [
    "a_variable_only_nested_rule_keeps_both_parent_properties",
    "assignment_queries_keep_original_half_open_provenance_after_scope_exit",
    "fifteen_authored_cases_select_the_new_entry_without_changing_old_admission",
    "fifteen_original_refusals_and_the_original_positive_keep_their_default_owner",
    "thirteen_unprovided_flags_and_flow_constructs_refuse_the_whole_result",
  ],
};
const exporter = "export_complete_css_and_maps_for_pinned_reference";
function assertTestResult(bytes: Buffer, pass: number, ignored: number, filtered = 0): void {
  const rows = bytes
    .toString()
    .split("\n")
    .filter((line) => line.startsWith("test result:"));
  assert.equal(rows.length, 1);
  assert.match(
    rows[0]!,
    new RegExp(
      `^test result: ok\\. ${pass} passed; 0 failed; ${ignored} ignored; 0 measured; ${filtered} filtered out;`,
    ),
  );
}
async function execute(label: string, image: Image, argv: string[], extra: NodeJS.ProcessEnv = {}) {
  authenticateImage(image);
  const result = await commands.run(
    label,
    image.copy,
    argv,
    source,
    { ...env, ...extra },
    180_000,
    { native: true },
  );
  const trace = physical(result.trace).toString();
  const execution = trace
    .split("\n")
    .filter(
      (line) => line.includes(`execve(${JSON.stringify(image.copy)},`) && /\)\s+= 0$/.test(line),
    );
  save(path.join(out, label + "-actual-exec.json"), {
    expected: image.copy,
    sha256: image.sha256,
    successfulExecve: execution,
  });
  assert.equal(execution.length, 1, "one actual source-owned test image execution");
  authenticateImage(image);
  return successful(result);
}
try {
  save(path.join(out, "consumer.json"), {
    schema: 1,
    source: sha,
    driver: sha,
    run: process.env.GITHUB_RUN_ID,
    attempt: process.env.GITHUB_RUN_ATTEMPT,
    event: process.env.GITHUB_EVENT_NAME,
    node: process.version,
    nodeSha256: hash(physical(process.execPath)),
    scope: "first functional only; no metrics, performance acceptance or style gate closure",
  });
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  assert.equal(process.version, "v24.14.0");
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.GITHUB_EVENT_NAME, "push");
  assert.equal(process.env.GITHUB_REF, "refs/heads/ci/scss-local-functional-first-20261205");
  assert.match(sha, /^[a-f0-9]{40}$/);
  assert.equal(sha, process.env.GITHUB_SHA);
  assert.equal(
    fs.realpathSync(fileURLToPath(import.meta.url)),
    path.join(driver, "tools/benchmarks/observers/scss_local_functional/capture.ts"),
  );
  managedHost = await bootstrap(commands, driver, directory, sha, env);
  for (const [root, label] of [
    [driver, "driver"],
    [source, "source"],
  ]) {
    const before = await inventory(commands, root!, sha, label! + "-before", env);
    custody.push({ root: root!, label: label!, before });
    pinFiles(root!, [...pins.files, ...pins.unchanged]);
  }
  for (const [revision, parent, label] of [
    ["HEAD", pins.parent, "source-parent"],
    [pins.parent, pins.previousProducer, "source-previous-parent"],
    [pins.previousProducer, pins.firstProducer, "source-first-producer-parent"],
    [pins.firstProducer, pins.base, "source-original-parent"],
  ])
    assert.equal(
      (await git(label!, source, ["show", "-s", "--format=%P", revision!])).toString().trim(),
      parent,
    );
  const changed = (
    await git("source-changed-paths", source, ["diff", "--name-only", pins.base, "HEAD"])
  )
    .toString()
    .trim()
    .split("\n")
    .sort();
  assert.deepEqual(changed, [...pins.files.map((row) => row.path), ...pins.driverFiles].sort());
  assert.deepEqual(custody[0]!.before, custody[1]!.before);
  for (const file of [...pins.files.map((row) => row.path), ...pins.driverFiles])
    assert.equal(custody[0]!.before.rows.find((row) => row.path === file)?.mode, "100644", file);
  const rustc = successful(
    await commands.run("rustc-version", "rustc", ["-vV"], source, env, 30_000),
  ).toString();
  assert(
    rustc.includes("release: 1.100.0\n") && rustc.includes("host: x86_64-unknown-linux-gnu\n"),
  );
  successful(await commands.run("cargo-version", "cargo", ["-vV"], source, env, 30_000));
  const compiler = successful(
    await commands.run("actual-rustc-path", "rustup", ["which", "rustc"], source, env, 30_000),
  )
    .toString()
    .trim();
  save(path.join(out, "actual-rustc-image.json"), {
    path: compiler,
    sha256: hash(physical(compiler)),
    verbose: rustc,
  });
  successful(await commands.run("host", "uname", ["-a"], source, env, 30_000));
  await linuxPreflight(commands, directory, driver, env);
  fs.mkdirSync(provider);
  pinFiles(directory, pins.providerFiles);
  for (const name of ["package.json", "package-lock.json"])
    fs.copyFileSync(
      path.join(directory, "provider", name),
      path.join(provider, name),
      fs.constants.COPYFILE_EXCL,
    );
  const lock = JSON.parse(physical(path.join(provider, "package-lock.json")).toString());
  assert.equal(lock.packages["node_modules/sass"].version, "1.108.1");
  assert.equal(lock.packages["node_modules/sass"].integrity, pins.sassIntegrity);
  successful(await commands.run("npm-version", "npm", ["--version"], provider, env, 30_000));
  successful(
    await commands.run(
      "provider-frozen-install",
      "npm",
      ["ci", "--ignore-scripts", "--no-audit", "--no-fund"],
      provider,
      {
        ...env,
        npm_config_userconfig: "/dev/null",
        npm_config_cache: path.join(out, "npm-cache"),
        npm_config_registry: "https://registry.npmjs.org/",
      },
      240_000,
    ),
  );
  providerBefore = payloadInventory(provider);
  save(path.join(out, "provider-before.json"), providerBefore);
  env.NODE_PATH = path.join(provider, "node_modules");
  const wrapper = path.join(source, "crates/vize_atelier_sfc/tests/scss_local_variables/oracle.ts");
  successful(
    await commands.run(
      "provider-resolution",
      process.execPath,
      [
        path.join(directory, "provider.ts"),
        provider,
        wrapper,
        path.join(out, "provider-resolution.json"),
      ],
      source,
      env,
      30_000,
    ),
  );
  const { parseTomlLite } = await import(
    pathToFileURL(path.join(driver, "tools/support/compat/davinci/toml-lite.ts")).href
  );
  const cargoLock = parseTomlLite(physical(path.join(source, "Cargo.lock")).toString()) as {
    package: { name: string; version: string }[];
  };
  const prefixes = new Set(cargoLock.package.map((row) => `${row.name} ${row.version}`));
  for (const [role, feature] of [
    ["minimal", "original-scss-products"],
    ["scoped", "native-scoped-scss"],
  ]) {
    const target = path.join(out, "target-" + role),
      acquired = path.join(out, "images-" + role);
    assert(!fs.existsSync(target));
    fs.mkdirSync(acquired);
    pinFiles(source, [...pins.files, ...pins.unchanged]);
    authenticateHost(managedHost);
    const result = await commands.run(
      role + "-cargo-build",
      "cargo",
      [
        "test",
        "--locked",
        "--profile",
        "ci",
        "--no-run",
        "-p",
        "vize_atelier_sfc",
        "--features",
        feature!,
        "--test",
        "scss_products",
        "--test",
        "scss_local_variables",
        "--message-format=json-render-diagnostics",
        "-vv",
      ],
      source,
      { ...env, CARGO_TARGET_DIR: target },
      20 * 60_000,
    );
    // Parse all lines and retain EVERY safe reported executable before checking
    // command status, parser refusals, profile/owner/features or rustc framing.
    const parsed = readCargoMessages(physical(result.stdout), prefixes);
    const retained = retainCargoExecutables(parsed, target, acquired);
    images.push(...retained.images);
    save(path.join(out, role + "-all-cargo-acquisition.json"), { parsed, retained });
    successful(result);
    assert.deepEqual(parsed.refusals, []);
    assert.deepEqual(retained.refusals, []);
    const features = [
      "default",
      "native",
      "original-scss-products",
      ...(role === "scoped" ? ["native-sfc-scss", "native-scoped-scss"] : []),
    ].sort();
    for (const name of ["scss_products", "scss_local_variables"] as const) {
      const entries = retained.images.filter(
        (image) => (image.artifact.target as { name: string }).name === name,
      );
      assert.equal(entries.length, 1);
      const image = entries[0]!;
      const artifact = image.artifact as {
        target: { name: string; src_path: string; kind: string[] };
        manifest_path: string;
        package_id: string;
        fresh: boolean;
        features: string[];
        profile: unknown;
      };
      assert.equal(artifact.manifest_path, path.join(source, "crates/vize_atelier_sfc/Cargo.toml"));
      assert(
        artifact.package_id.startsWith(
          "path+file://" + path.join(source, "crates/vize_atelier_sfc") + "#",
        ),
      );
      const src = path.join(source, `crates/vize_atelier_sfc/tests/${name}.rs`);
      assert.equal(artifact.target.src_path, src);
      assert.deepEqual(artifact.target.kind, ["test"]);
      assert.equal(artifact.fresh, false);
      assert.deepEqual([...artifact.features].sort(), features);
      assert.deepEqual(artifact.profile, {
        opt_level: "0",
        debuginfo: 0,
        debug_assertions: true,
        overflow_checks: true,
        test: true,
      });
      const rustcOwner = verifyRustc(
        physical(result.stderr).toString(),
        name,
        src,
        target,
        features,
        image.original,
      );
      assert(rustcOwner.argv.includes(compiler));
      assert(
        rustcOwner.argv.includes(
          "CARGO_MANIFEST_DIR=" + path.join(source, "crates/vize_atelier_sfc"),
        ),
      );
      save(path.join(out, `${role}-${name}-rustc-owner.json`), rustcOwner);
      authenticateImage(image);
      const names = [
        ...testNames[name],
        ...(role === "scoped" && name === "scss_local_variables" ? [exporter] : []),
      ].sort();
      const listed = await execute(nativeLabel(role!, name, "list"), image, [
        "--list",
        "--format",
        "terse",
      ]);
      assert.deepEqual(parseTestList(listed), names);
      assertTestResult(
        await execute(nativeLabel(role!, name, "ordinary"), image, [
          "--test-threads=1",
          "--nocapture",
        ]),
        name === "scss_products" ? 2 : 5,
        name === "scss_products" ? 3 : role === "scoped" ? 1 : 0,
      );
      if (role === "scoped" && name === "scss_local_variables") {
        const packet = path.join(out, "native-complete-52-scenes.json");
        assert(!fs.existsSync(packet));
        assertTestResult(
          await execute(
            "scoped-exact-ignored-exporter",
            image,
            ["--exact", exporter, "--ignored", "--test-threads=1", "--nocapture"],
            { VIZE_SCSS_LOCAL_REFERENCE_OUTPUT: packet },
          ),
          1,
          0,
          5,
        );
        const cases = JSON.parse(
          physical(
            path.join(source, "crates/vize_atelier_sfc/tests/scss_local_variables/cases.json"),
          ).toString(),
        );
        validateScenes(JSON.parse(physical(packet).toString()), cases);
        const oracle = await commands.run(
          "unchanged-whole-sass-oracle",
          process.execPath,
          [wrapper],
          source,
          env,
          180_000,
          { stdin: packet },
        );
        const stdout = successful(oracle).toString();
        assert.match(
          stdout,
          /^whole SCSS styles=52 CSS anchors=[1-9]\d* frozen JS modules and maps=0 Vue render comparisons=0 Sass=dart-sass\s+1\.108\.1(?:\s|$)/m,
        );
        const references = physical(oracle.stderr)
          .toString()
          .split("\n")
          .filter((line) => line.startsWith("SCSS_LOCAL_REFERENCE="))
          .map((line) => JSON.parse(line.slice("SCSS_LOCAL_REFERENCE=".length)));
        assert.equal(references.length, 1);
        const resolved = JSON.parse(
          physical(path.join(out, "provider-resolution.json")).toString(),
        ).find((row: { name: string }) => row.name === "sass");
        assert(resolved);
        for (const key of ["manifest", "manifestSha256", "entry", "entrySha256", "version"])
          assert.equal(references[0][key], resolved[key]);
        save(path.join(out, "whole-oracle-verdict.json"), {
          scenes: 52,
          fullCssMapsAndProjectPreprocess: true,
          jsOrRenderCredit: false,
          source: sha,
          image,
          packetSha256: hash(physical(packet)),
          reference: references[0],
        });
      }
    }
  }
} catch (error) {
  errors.push(String(error));
} finally {
  commands.cleanup = true;
  if (!commands.quiescent) errors.push("incomplete managed family: final custody/harvest refused");
  if (commands.quiescent && managedHost)
    try {
      await finalHost(commands, driver, env, managedHost);
    } catch (error) {
      errors.push(String(error));
    }
  if (commands.quiescent)
    try {
      retainedBytes(images);
    } catch (error) {
      errors.push(String(error));
    }
  for (const row of custody) {
    if (!commands.quiescent) break;
    try {
      assert.deepEqual(
        await inventory(commands, row.root, sha, row.label + "-finally", env),
        row.before,
      );
      pinFiles(row.root, [...pins.files, ...pins.unchanged]);
    } catch (error) {
      errors.push(String(error));
    }
  }
  if (commands.quiescent && providerBefore)
    try {
      const after = payloadInventory(provider);
      save(path.join(out, "provider-finally.json"), after);
      assert.deepEqual(after, providerBefore);
    } catch (error) {
      errors.push(String(error));
    }
  if (commands.quiescent && managedHost)
    try {
      authenticateHost(managedHost);
    } catch (error) {
      errors.push(String(error));
    }
  save(path.join(out, "receipt.json"), {
    schema: 1,
    phase: errors.length ? "failed-partial" : "complete",
    source: sha,
    driver: sha,
    errors,
    commands: commands.sequence,
    nativeInvocations: commands.nativeExecutions,
    actualExecProof: "per-native invocation successful execve raw records, not tracer PID",
    images,
    managedFamilyQuiescent: commands.quiescent,
    metrics: false,
    performanceAcceptance: false,
    gateClosureCredit: false,
  });
  if (errors.length) process.exitCode = 1;
}

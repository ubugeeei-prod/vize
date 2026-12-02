/** Prove the precise prior regression, then require the repaired controls. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

interface CommandResult {
  status: number | null;
  stdout: string;
  stderr: string;
}
interface TestCase {
  label: string;
  package: string;
  filter: string;
  exact: boolean;
  integration?: string;
}
interface RoleReceipt {
  revision: string;
  commands: { label: string; argv: string[]; returncode: number | null }[];
  jsStringRuntime?: { vectors: number; codeUnits: number };
}
interface Receipt {
  driver: string;
  rustc: string;
  roles: Record<string, RoleReceipt>;
  oracle?: { node: string; installArgv: string[]; compiler: unknown };
}

function requiredEnvironment(name: string): string {
  const value = process.env[name];
  assert(value, `missing ${name}`);
  return value;
}

const root = path.resolve(requiredEnvironment("GITHUB_WORKSPACE"));
const out = path.join(root, "patina-entity-correctness");
mkdirSync(out);
const source = path.join(root, "measurement-source");

function command(
  argv: readonly string[],
  cwd = root,
  env: NodeJS.ProcessEnv = process.env,
): CommandResult {
  const executable = argv[0];
  assert(executable, "empty command");
  const result = spawnSync(executable, argv.slice(1), {
    cwd,
    env,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: (result.stderr ?? "") + (result.error ? `\n${result.error.message}` : ""),
  };
}

function successful(argv: readonly string[], cwd = root): string {
  const result = command(argv, cwd);
  assert.equal(result.status, 0, result.stdout.slice(-8_000) + result.stderr.slice(-8_000));
  return result.stdout;
}

successful(["git", "clone", "--no-hardlinks", path.join(root, "head"), source]);
const receipt: Receipt = {
  driver: requiredEnvironment("GITHUB_SHA"),
  rustc: successful(["rustc", "-Vv"]),
  roles: {},
};
const target = path.join(requiredEnvironment("RUNNER_TEMP"), "entity-correctness-target");
const oracle = path.join(requiredEnvironment("RUNNER_TEMP"), "patina-entity-vue-oracle");
const installArgv = [
  "npm", "install", "--prefix", oracle, "--ignore-scripts", "--no-audit", "--no-fund",
  "--save-exact", "@vue/compiler-dom@3.5.35", "@vue/compiler-ssr@3.5.35",
  "vue@3.5.35", "@vue/server-renderer@3.5.35",
];
let result = command(installArgv);
writeFileSync(path.join(out, "oracle-install.stdout.txt"), result.stdout);
writeFileSync(path.join(out, "oracle-install.stderr.txt"), result.stderr);
assert.equal(result.status, 0, result.stderr.slice(-8_000));
const generator = path.join(root, "tools/benchmarks/scripts/patina-entity-vue-oracle.ts");
const generated = path.join(out, "independent-vue-reference.json");
result = command(["node", generator, generated], root, {
  ...process.env,
  VIZE_ENTITY_ORACLE_DIR: oracle,
});
writeFileSync(path.join(out, "oracle-generation.stdout.txt"), result.stdout);
writeFileSync(path.join(out, "oracle-generation.stderr.txt"), result.stderr);
assert.equal(result.status, 0, result.stderr.slice(-8_000));
copyFileSync(path.join(oracle, "package-lock.json"), path.join(out, "oracle-package-lock.json"));
copyFileSync(generator, path.join(out, path.basename(generator)));
assert(
  readFileSync(generated).equals(readFileSync(path.join(
    root, "head/davinci/vize_l4/tests/fixtures/complete-entities-vue-3.5.35.json",
  ))),
  "independent pinned compiler fixture changed",
);
const reference: unknown = JSON.parse(readFileSync(generated, "utf8"));
assert(typeof reference === "object" && reference !== null && "compiler" in reference);
receipt.oracle = {
  node: successful(["node", "--version"]).trim(),
  installArgv,
  compiler: reference.compiler,
};

const testName =
  "linter::engine::standalone::tests::standalone_complete_named_expansions_preserve_packets";
for (const role of ["before", "head"] as const) {
  const revision = successful(["git", "rev-parse", "HEAD"], path.join(root, role)).trim();
  successful(["git", "checkout", "--detach", "--force", revision], source);
  successful(["git", "clean", "-ffd"], source);
  assert.equal(successful(["git", "status", "--porcelain"], source), "");
  const roleReceipt: RoleReceipt = { revision, commands: [] };
  receipt.roles[role] = roleReceipt;
  const cases: TestCase[] = [
    { label: "packet", package: "vize_patina", filter: testName, exact: true },
  ];
  if (role === "head") {
    cases.push(
      { label: "js-string", package: "vize_l0", filter: "js_string::tests::", exact: false },
      {
        label: "jsx-quoted-cooking", package: "vize_l1_to_l2",
        filter: "framework::vue::jsx::quoted::tests::", exact: false,
      },
      {
        label: "jsx-root-factory", package: "vize_atelier_jsx",
        filter: "syntax::tests::", exact: false,
      },
      { label: "text-content", package: "vize_patina", filter: "markup::node::tests::", exact: false },
      {
        label: "all-named-references", package: "vize_l4",
        filter: "targets::dom::artifact::entity::tests::", exact: false,
      },
      {
        label: "ssr-consumer", package: "vize_atelier_ssr",
        integration: "complete_entity_ssr_consumer",
        filter: "complete_entities_retain_full_ssr_consumer_modules", exact: true,
      },
    );
  }
  for (const test of cases) {
    const argv = ["cargo", "test", "--locked", "--profile", "ci-opt", "-p", test.package];
    if (test.integration) argv.push("--test", test.integration);
    else argv.push("--lib");
    argv.push(test.filter, "--");
    if (test.exact) argv.push("--exact");
    argv.push("--nocapture");
    process.stdout.write(`${role} ${test.label} ${revision}\n`);
    const ssrPacket = path.join(out, "head-ssr-consumer.json");
    const jsStrings = path.join(out, "head-js-string-code-units.json");
    const child = command(argv, source, {
      ...process.env, CARGO_TARGET_DIR: target, VIZE_ENTITY_SSR_OUTPUT: ssrPacket,
      VIZE_JS_STRING_OUTPUT: jsStrings,
    });
    writeFileSync(path.join(out, `${role}-${test.label}.stdout.txt`), child.stdout);
    writeFileSync(path.join(out, `${role}-${test.label}.stderr.txt`), child.stderr);
    roleReceipt.commands.push({ label: test.label, argv, returncode: child.status });
    writeFileSync(path.join(out, "receipt.json"), JSON.stringify(receipt, null, 2));
    if (test.label === "js-string" && child.status === 0) {
      const vectors: unknown = JSON.parse(readFileSync(jsStrings, "utf8"));
      assert(Array.isArray(vectors) && vectors.length === 2, "missing independent string vectors");
      const runtimeVectors: unknown[] = vectors;
      let codeUnits = 0;
      for (const raw of runtimeVectors) {
        assert(typeof raw === "object" && raw !== null && "literal" in raw && "units" in raw);
        assert(typeof raw.literal === "string" && Array.isArray(raw.units));
        const value: unknown = JSON.parse(raw.literal);
        assert(typeof value === "string");
        assert.equal(value.length, raw.units.length, "JavaScript code-unit length drift");
        for (let index = 0; index < value.length; index++) {
          assert.equal(value.charCodeAt(index), raw.units[index], `JavaScript code unit ${index}`);
        }
        codeUnits += value.length;
      }
      assert.equal(codeUnits, 65_545);
      roleReceipt.jsStringRuntime = { vectors: vectors.length, codeUnits };
      writeFileSync(path.join(out, "receipt.json"), JSON.stringify(receipt, null, 2));
    }
    if (test.label === "ssr-consumer" && existsSync(ssrPacket)) {
      const compareArgv = [
        "node", path.join(root, "tools/benchmarks/scripts/patina-entity-ssr.ts"),
        ssrPacket, path.join(out, "ssr-runtime"),
      ];
      const compared = command(compareArgv, source, {
        ...process.env, VIZE_ENTITY_ORACLE_DIR: oracle,
      });
      writeFileSync(path.join(out, "head-ssr-runtime.stdout.txt"), compared.stdout);
      writeFileSync(path.join(out, "head-ssr-runtime.stderr.txt"), compared.stderr);
      roleReceipt.commands.push({ label: "ssr-runtime", argv: compareArgv, returncode: compared.status });
      writeFileSync(path.join(out, "receipt.json"), JSON.stringify(receipt, null, 2));
      assert.equal(compared.status, 0, compared.stdout.slice(-8_000) + compared.stderr.slice(-8_000));
    }
    if (role === "before") {
      assert.equal(child.status, 101, child.stderr.slice(-8_000));
      assert.match(child.stdout, /test result: FAILED\. 0 passed; 1 failed;/);
      assert(child.stderr.includes("Duplicate class name") && child.stderr.includes("fj"));
    } else {
      assert.equal(child.status, 0, child.stdout.slice(-8_000) + child.stderr.slice(-8_000));
      assert.match(child.stdout, /test result: ok\. [1-9][0-9]* passed;/);
      if (test.label === "ssr-consumer") assert(existsSync(ssrPacket), "missing full SSR consumer packet");
    }
    process.stdout.write(`${child.stdout.slice(-2_000)}\n`);
  }
}

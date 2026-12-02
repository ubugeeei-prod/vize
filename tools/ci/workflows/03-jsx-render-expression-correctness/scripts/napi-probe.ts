import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { array, errorDetails, hash, read, record, write } from "./contract.ts";

const [root, evidence, expectedPath] = process.argv.slice(2);
assert.ok(root && evidence && expectedPath);
const problems: string[] = [];
try {
  assert.equal(process.env.NAPI_RS_NATIVE_LIBRARY_PATH, undefined);
  assert.equal(process.env.NAPI_RS_FORCE_WASI, undefined);
  const expected = read(expectedPath);
  record(expected);
  assert.ok(typeof expected.nodePath === "string");
  assert.ok(typeof expected.sha256 === "string");
  assert.ok(typeof expected.token === "string");
  const require = createRequire(path.join(root, "npm/native/package.json"));
  const native: unknown = require(path.join(root, "npm/native/index.js"));
  record(native);
  assert.ok(typeof native.getNativeBuildToken === "function");
  assert.ok(typeof native.compileJsx === "function");
  const token: unknown = native.getNativeBuildToken();
  assert.equal(token, expected.token);
  const loaded = Object.keys(require.cache).filter((file) => file.endsWith(".node"));
  assert.equal(loaded.length, 1, "normal wrapper must load exactly one native image");
  assert.equal(fs.realpathSync(loaded[0]!), fs.realpathSync(expected.nodePath));
  const binary = fs.readFileSync(loaded[0]!);
  assert.equal(hash(binary), expected.sha256);
  assert.ok(binary.includes(Buffer.from(expected.token)));
  write(path.join(evidence, "napi-runtime-identity.json"), {
    wrapper: require.resolve(path.join(root, "npm/native/index.js")),
    loaded: loaded[0],
    sha256: hash(binary),
    token,
  });
  const compile = native.compileJsx;
  const renderCorpus = read(
    path.join(root, "crates/vize_atelier_jsx/tests/render_expressions/corpus.json"),
  );
  record(renderCorpus);
  array(renderCorpus.cases);
  assert.equal(renderCorpus.cases.length, 22);
  const renderDirectory = fs
    .readdirSync(path.join(evidence, "render-tmp"))
    .filter((name) => /^vize-render-expressions-\d+$/.test(name));
  const rustModules =
    renderDirectory.length === 1
      ? read(path.join(evidence, "render-tmp", renderDirectory[0]!, "modules.json"))
      : null;
  if (rustModules !== null) array(rustModules);
  const renderPackets = [];
  for (const input of renderCorpus.cases) {
    record(input);
    assert.ok(typeof input.source === "string");
    for (const mapped of [false, true]) {
      let actual: unknown;
      try {
        actual = compile(input.source, {
          lang: "jsx",
          jsxMode: "vdom",
          jsxCompat: "native",
          sourceMap: mapped,
        });
      } catch (error) {
        actual = { exception: String(error) };
      }
      const row = { id: input.id, source: input.source, mapped, actual };
      renderPackets.push(row);
      write(path.join(evidence, "napi-render-packets.json"), renderPackets);
      try {
        record(actual);
        assert.deepEqual(actual.errors, []);
        assert.deepEqual(actual.warnings, []);
        const rust: unknown = rustModules?.find((value) => {
          record(value);
          return value.id === input.id && value.mapped === mapped;
        });
        assert.ok(rust);
        record(rust);
        assert.deepEqual(rust.diagnostics, []);
        assert.equal(actual.code, rust.code);
        assert.equal(actual.map ?? null, rust.map);
      } catch (error) {
        problems.push(`${String(input.id)}/${mapped}: ${String(error)}`);
      }
    }
  }
  assert.equal(renderPackets.length, 44);
  const manifest = read(path.join(root, "tests/_fixtures/differential/compiler/manifest.json"));
  record(manifest);
  array(manifest.jsxEntryCases);
  assert.equal(manifest.jsxEntryCases.length, 9);
  const compilerPackets = [];
  for (const input of manifest.jsxEntryCases) {
    record(input);
    record(input.inputs);
    array(input.inputs.files);
    array(input.targets);
    assert.ok(typeof input.inputs.root === "string");
    assert.deepEqual(input.targets, ["vdom", "vapor", "vdom-ssr", "vapor-ssr"]);
    const entry = input.inputs.files[0];
    record(entry);
    assert.ok(typeof entry.path === "string");
    const filename = path.join(input.inputs.root, entry.path);
    const sourceBytes = fs.readFileSync(
      path.join(root, "tests/_fixtures/differential/compiler", filename),
    );
    assert.equal(hash(sourceBytes), entry.sha256);
    const capturePath = path.join(evidence, "compiler", input.inputs.root, "modules.expected.json");
    const rustPackets = fs.existsSync(capturePath) ? read(capturePath) : null;
    if (rustPackets !== null) array(rustPackets);
    for (const target of input.targets) {
      assert.ok(typeof target === "string");
      let result: unknown;
      try {
        result = compile(sourceBytes.toString("utf8"), {
          lang: filename.replace(/\.txt$/, "").endsWith(".tsx") ? "tsx" : "jsx",
          jsxMode: target.startsWith("vapor") ? "vapor" : "vdom",
          jsxCompat: input.compat,
          ssr: target.endsWith("-ssr"),
        });
      } catch (error) {
        result = { exception: String(error) };
      }
      record(result);
      const actual = {
        target,
        code: result.code,
        errors: result.errors,
        warnings: result.warnings,
        scopedStyles: result.scopedStyles,
      };
      compilerPackets.push({
        id: input.id,
        source: sourceBytes.toString("utf8"),
        raw: result,
        actual,
      });
      write(path.join(evidence, "napi-compiler-packets.json"), compilerPackets);
      try {
        const rust: unknown = rustPackets?.find((value) => {
          record(value);
          return value.target === target;
        });
        assert.ok(rust);
        assert.deepEqual(actual, rust);
      } catch (error) {
        problems.push(`${String(input.id)}/${target}: ${String(error)}`);
      }
    }
  }
  assert.equal(compilerPackets.length, 36);
  const baseline = await import(
    pathToFileURL(path.join(root, "tests/tooling/support/jsx-original-admission-baseline.ts")).href
  );
  const admissionCases: unknown = baseline.originalAdmissionCases();
  array(admissionCases);
  assert.equal(admissionCases.length, 20);
  const admissionPackets = [];
  for (const input of admissionCases) {
    record(input);
    assert.ok(typeof input.id === "string" && typeof input.source === "string");
    record(input.options);
    let actual: unknown;
    try {
      actual = compile(input.source, input.options);
    } catch (error) {
      actual = { exception: String(error) };
    }
    const ownKeys = actual !== null && typeof actual === "object" ? Object.keys(actual) : [];
    const syntax: Record<string, unknown> = {};
    const row = { ...input, actual, ownKeys, syntax };
    admissionPackets.push(row);
    write(path.join(evidence, "napi-original-admission-packets.json"), admissionPackets);
    try {
      record(actual);
      assert.ok(typeof actual.code === "string");
      const checked = spawnSync(process.execPath, ["--check", "--input-type=module"], {
        input: actual.code,
        timeout: 10_000,
        killSignal: "SIGTERM",
        maxBuffer: 1024 * 1024,
      });
      syntax.status = checked.status;
      syntax.signal = checked.signal;
      syntax.error = checked.error ? String(checked.error) : null;
      const raw = (stream: "stdout" | "stderr") => {
        const bytes = checked[stream] ?? Buffer.alloc(0);
        assert.ok(Buffer.isBuffer(bytes));
        const file = path.join(
          evidence,
          "admission-syntax",
          `${admissionPackets.length}-${stream}.bin`,
        );
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, bytes);
        return { file, bytes: bytes.length, sha256: hash(bytes) };
      };
      syntax.stdout = raw("stdout");
      syntax.stderr = raw("stderr");
      write(path.join(evidence, "napi-original-admission-packets.json"), admissionPackets);
      // Preserve both raw streams and outcome before any fatal UTF-8 decoding.
      syntax.stdoutText = new TextDecoder("utf-8", { fatal: true }).decode(
        checked.stdout ?? Buffer.alloc(0),
      );
      syntax.stderrText = new TextDecoder("utf-8", { fatal: true }).decode(
        checked.stderr ?? Buffer.alloc(0),
      );
    } catch (error) {
      problems.push(
        `${input.id}/${String(input.options.jsxCompat)}/${String(input.options.sourceMap)} syntax: ${String(error)}`,
      );
    }
    write(path.join(evidence, "napi-original-admission-packets.json"), admissionPackets);
  }
  try {
    const comparison: unknown = baseline.validateOriginalAdmissionPackets(admissionPackets);
    write(path.join(evidence, "napi-original-admission-comparison.json"), comparison);
  } catch (error) {
    write(path.join(evidence, "napi-original-admission-comparison.json"), {
      outcome: "failure",
      routesAttempted: admissionPackets.length,
      error: errorDetails(error),
    });
    problems.push(`original admission: ${String(error)}`);
  }
  write(path.join(evidence, "napi-comparison.json"), {
    renderRoutes: 44,
    compilerModules: 36,
    originalAdmissionRoutes: admissionPackets.length,
    problems,
  });
} catch (error) {
  problems.push(String(error));
}
write(path.join(evidence, "napi-probe-result.json"), { problems });
process.exitCode = problems.length === 0 ? 0 : 1;

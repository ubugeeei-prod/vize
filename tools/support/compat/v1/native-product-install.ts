import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PACKAGE_MANAGERS, type PackageManagerId } from "../npm/smoke-release-init-managers.ts";
import { fileSha256 } from "./compiler-five-case-validation.ts";
import { compilerPlatform, type CompilerReceiptContext } from "./compiler-five-case-receipts.ts";
import { digestV1FiveCaseValue as digest } from "./five-case-receipts.ts";
import {
  V1_EXACT_CANDIDATE_RECEIPT_SCHEMA,
  type V1ExactCandidateReceipt,
} from "./exact-candidate.ts";
import { glyphExamples, verifyGlyph } from "./glyph-five-case.ts";
import { PATINA_RULES } from "./patina-rule-registry.ts";
import type { PatinaCapture } from "./patina-five-case-worker.ts";
import { expectedPatinaRows, patinaFixture } from "./patina-five-case.ts";
import type { GlyphCapture } from "./glyph-five-case-worker.ts";
import { buildV1SupportMatrix } from "./support-matrix.ts";

function run(cwd: string, command: string, args: string[], environment: NodeJS.ProcessEnv = {}) {
  return execFileSync(command, args, {
    cwd,
    encoding: "utf8",
    timeout: 150_000,
    env: { ...process.env, ...environment },
  }).trim();
}

function pack(directory: string) {
  const name = run(directory, "npm", ["pack", "--ignore-scripts", "--silent"]);
  assert.match(name, /^[\w.-]+\.tgz$/u);
  return path.join(directory, name);
}

// Stage just the published JS facade and the matching platform addon. Other
// platform archives and CLI binaries are not exercised by these native checks.
function packages(root: string, temporary: string, binary: string) {
  const folder = path.join(root, "npm/native");
  const facade = JSON.parse(readFileSync(path.join(folder, "package.json"), "utf8"));
  const filename = path.basename(binary);
  const match = /^vize-vitrine\.(.+)\.node$/u.exec(filename);
  assert.ok(match);
  const name = "@vizejs/native-" + match[1];
  assert.ok(Object.hasOwn(facade.optionalDependencies, name));
  const addon = path.join(temporary, "addon"),
    binding = path.join(temporary, "binding");
  mkdirSync(addon);
  mkdirSync(binding);
  copyFileSync(binary, path.join(addon, filename));
  writeFileSync(
    path.join(addon, "package.json"),
    JSON.stringify({
      name,
      version: facade.version,
      main: filename,
      os: [process.platform],
      cpu: [process.arch],
      files: [filename],
    }),
  );
  const platform = pack(addon);
  for (const file of facade.files as string[]) {
    mkdirSync(path.dirname(path.join(binding, file)), { recursive: true });
    copyFileSync(path.join(folder, file), path.join(binding, file));
  }
  facade.optionalDependencies = { [name]: "file:" + platform };
  writeFileSync(path.join(binding, "package.json"), JSON.stringify(facade));
  return { name, platform, facade: pack(binding) };
}

export function nativeProductInstalls(
  context: CompilerReceiptContext,
  root: string,
  binary: string,
  raw: string,
  bun: string,
) {
  const temporary = mkdtempSync(path.join(tmpdir(), "vize-glyph-"));
  try {
    const images = packages(root, temporary, binary);
    const fixtures = {
      formatter: digest(glyphExamples()),
      "native-linter": digest(patinaFixture()),
    };
    const receipts: V1ExactCandidateReceipt[] = [];
    for (const { id, lockfile } of buildV1SupportMatrix().environments.packageManagers) {
      const manager = PACKAGE_MANAGERS[id as PackageManagerId];
      assert.equal(lockfile, manager.lockfile);
      const cwd = path.join(temporary, id);
      mkdirSync(cwd);
      const output = path.join(raw, "install-" + id);
      mkdirSync(output);
      const project = {
        name: "glyph-smoke",
        private: true,
        packageManager: id === "vp" ? PACKAGE_MANAGERS.pnpm.corepackSpec : manager.corepackSpec,
        dependencies: { "@vizejs/native": "file:" + images.facade },
      };
      writeFileSync(path.join(cwd, "package.json"), JSON.stringify(project));
      for (const [file, source] of Object.entries(manager.projectFiles))
        writeFileSync(path.join(cwd, file), source);
      const command = manager.corepackSpec ? "corepack" : id === "bun" ? bun : manager.binary;
      const args = manager.corepackSpec ? [manager.corepackSpec] : [];
      const version = run(cwd, command, [...args, "--version"], manager.environment);
      if (manager.corepackSpec) assert.equal(manager.corepackSpec, id + "@" + version);
      if (id === "bun") assert.equal(version, "1.3.14");
      const installed = run(cwd, command, [...args, ...manager.bootstrapArgs], manager.environment);
      copyFileSync(path.join(cwd, lockfile), path.join(output, lockfile));
      const lock = fileSha256(path.join(output, lockfile));
      function captureWorker<T extends GlyphCapture | PatinaCapture>(
        workerName: string,
        outputFile: string,
      ): T {
        const worker = path.join(root, "tools/support/compat/v1", workerName);
        const stdout = run(cwd, process.execPath, [worker, "--installed", images.name]);
        assert.equal(stdout, "");
        const capture = JSON.parse(readFileSync(path.join(cwd, outputFile), "utf8")) as T;
        assert.equal(capture.sha256, context.binarySha256);
        assert.equal(capture.token, context.buildToken);
        assert.equal(capture.node, process.version);
        assert.equal(capture.os, context.platform);
        assert.equal(capture.architecture, context.architecture);
        return capture;
      }
      const capture = captureWorker<GlyphCapture>("glyph-five-case-worker.ts", "glyph.json");
      verifyGlyph(capture.rows);
      const patina = captureWorker<PatinaCapture>(
        "patina-five-case-worker.ts",
        "patina/patina.json",
      );
      assert.deepEqual(patina.registry, PATINA_RULES);
      assert.deepEqual(patina.rows, expectedPatinaRows());
      assert.equal(patina.binary, capture.binary);
      const dependencies = {
        source: context.dependencySha256,
        facade: fileSha256(images.facade),
        platform: fileSha256(images.platform),
        id,
        version,
        lock,
      };
      writeFileSync(
        path.join(output, "evidence.json"),
        JSON.stringify({ dependencies, project, installed, capture, patina }, null, 2),
      );
      for (const [product, observation, prefix] of [
        ["formatter", capture, "glyph"],
        ["native-linter", patina, "patina"],
      ] as const) {
        receipts.push({
          schema: V1_EXACT_CANDIDATE_RECEIPT_SCHEMA,
          id: prefix + "-install:" + id + ":" + digest(observation.rows),
          classification: "qualification-set",
          qualificationSet: "fresh-package-managers",
          qualificationProduct: product,
          environment: id,
          outcome: "passed",
          row: null,
          manualReason: null,
          source: context.candidate,
          run: context.run,
          runAttempt: context.runAttempt,
          job: context.job,
          fixtureSha256: fixtures[product],
          dependencySha256: digest(dependencies),
          binarySha256: observation.sha256,
          runtime: {
            name: "node",
            version: process.versions.node.split(".")[0]!,
            target: compilerPlatform(context).target,
          },
        });
      }
    }
    return receipts;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

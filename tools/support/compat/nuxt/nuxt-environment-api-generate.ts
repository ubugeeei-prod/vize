// Client-only generate must keep a complete manifest and working routes in each Vite mode.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { at, readJson } from "../../json-value.ts";
import { prepareNuxtSourceBinding } from "./source-binding.ts";
import { observeEnvironmentGenerate } from "./environment-api-browser.ts";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const fixtureDirectory = "tools/support/compat/nuxt/fixtures/nuxt-environment-api-generate";
const fixture = path.join(root, fixtureDirectory);
// The component-mode reproduction already pins this Nuxt 4.6 cohort.
const dependencies = fs.realpathSync(
  path.join(root, "tools/support/compat/nuxt/fixtures/nuxt-component-modes/node_modules"),
);
const artifacts = path.resolve(
  process.argv[2] ?? path.join(os.tmpdir(), "vize-nuxt-environment-api-generate"),
);
assert.ok(process.argv[3], "the reported consumer Node executable is required");
const runtimeNode = fs.realpathSync(process.argv[3]);
assert.equal(process.execPath, process.env.VIZE_NUXT_SOURCE_NODE, "use the captured producer Node");
assert.equal(
  createHash("sha256").update(fs.readFileSync(process.execPath)).digest("hex"),
  process.env.VIZE_NUXT_SOURCE_NODE_SHA256,
);
const consumer = JSON.parse(
  execFileSync(runtimeNode, [
    fileURLToPath(new URL("../../node-runtime-identity.cjs", import.meta.url)),
    "version",
    "execPath",
    "platform",
    "arch",
  ]).toString(),
) as unknown;
assert.equal(at(consumer, "version"), "v26.13.0", "keep the reported consumer Node cohort");
assert.equal(at(consumer, "execPath"), runtimeNode);
assert.equal(at(consumer, "platform"), process.platform);
assert.equal(at(consumer, "arch"), process.arch);
const consumerSha256 = createHash("sha256").update(fs.readFileSync(runtimeNode)).digest("hex");
const candidatePackages = new Map([
  ["nuxt", path.join(root, "npm/framework/nuxt/dist")],
  ["vite-plugin", path.join(root, "npm/builder/vite/dist")],
]);
const missingManifest = "Either manifest or precomputed data must be provided";

const versions: Record<string, string> = {};
for (const [name, version] of [
  ["nuxt", "4.6.4"],
  ["vite", "8.3.6"],
  ["@vizejs/nuxt", "0.691.0"],
] as const) {
  versions[name] = String(at(readJson(path.join(dependencies, name, "package.json")), "version"));
  assert.equal(versions[name], version);
}
fs.mkdirSync(artifacts, { recursive: true });
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const inputs = execFileSync("git", ["ls-files", "-z", "--", fixtureDirectory], { cwd: root })
  .toString()
  .split("\0")
  .filter(Boolean)
  .map((filename) => ({
    filename,
    sha256: sha256(fs.readFileSync(path.join(root, filename))),
    bytes: fs.readFileSync(path.join(root, filename)).toString("base64"),
  }));
fs.writeFileSync(
  path.join(artifacts, "original-inputs.json"),
  JSON.stringify(inputs, null, 2) + "\n",
);

type Arm = {
  name: string;
  vize: boolean;
  candidate: boolean;
  environmentApi: boolean;
};

function prepareWorkspace(arm: Arm): string {
  const workspace = path.join(artifacts, arm.name);
  assert.equal(fs.existsSync(workspace), false, `${arm.name} workspace must start absent`);
  fs.cpSync(fixture, workspace, { recursive: true });
  const modules = path.join(workspace, "node_modules");
  fs.mkdirSync(path.join(modules, "@vizejs"), { recursive: true });
  for (const entry of fs.readdirSync(dependencies)) {
    if (entry === "@vizejs" || entry === ".cache") continue;
    fs.symlinkSync(path.join(dependencies, entry), path.join(modules, entry), "dir");
  }
  for (const entry of fs.readdirSync(path.join(dependencies, "@vizejs"))) {
    const installed = path.join(dependencies, "@vizejs", entry);
    const target = path.join(modules, "@vizejs", entry);
    const candidateDist = candidatePackages.get(entry);
    if (!arm.candidate || !candidateDist) {
      fs.symlinkSync(installed, target, "dir");
      continue;
    }
    assert.ok(fs.existsSync(path.join(candidateDist, "index.mjs")));
    fs.cpSync(installed, target, { recursive: true });
    fs.rmSync(path.join(target, "dist"), { recursive: true });
    fs.cpSync(candidateDist, path.join(target, "dist"), { recursive: true });
  }
  return workspace;
}

function generate(arm: Arm) {
  const workspace = prepareWorkspace(arm);
  const binding = arm.candidate
    ? prepareNuxtSourceBinding(root, workspace, {
        fixtureDirectory,
        runtimeFixtureDirectory: workspace,
        backends: ["client"],
      })
    : null;
  const logPath = path.join(artifacts, `${arm.name}-generate.log`);
  const logFd = fs.openSync(logPath, "w");
  let result: ReturnType<typeof spawnSync>;
  try {
    result = spawnSync(
      runtimeNode,
      [
        path.join(workspace, "node_modules/nuxt/bin/nuxt.mjs"),
        "generate",
        "--extends",
        path.join(root, "tools/support/compat/nuxt/manifest-observer"),
      ],
      {
        cwd: workspace,
        env: {
          ...(binding?.environment ?? process.env),
          VIZE_ENABLED: String(arm.vize),
          VITE_ENVIRONMENT_API: String(arm.environmentApi),
          NO_COLOR: "1",
          NUXT_TELEMETRY_DISABLED: "1",
          VIZE_ENVIRONMENT_MANIFEST_DIRECTORY: path.join(workspace, "manifest-observations"),
        },
        stdio: ["ignore", logFd, logFd],
        timeout: 300_000,
      },
    );
  } finally {
    fs.closeSync(logFd);
  }
  fs.writeFileSync(
    path.join(artifacts, `${arm.name}-process.json`),
    JSON.stringify(
      {
        status: result.status,
        signal: result.signal,
        error: result.error?.message ?? null,
        producer: { version: process.version, execPath: process.execPath },
        consumer,
        consumerSha256,
        workspace,
      },
      null,
      2,
    ) + "\n",
  );
  const publicRoot = path.join(workspace, ".output/public");
  if (fs.existsSync(publicRoot)) {
    fs.cpSync(publicRoot, path.join(workspace, "public-output"), { recursive: true });
    fs.writeFileSync(
      path.join(artifacts, `${arm.name}-public-output.json`),
      JSON.stringify([...publicOutput(workspace)], null, 2) + "\n",
    );
  }
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null, `${arm.name} generate must not be killed`);
  fs.rmSync(path.join(workspace, "node_modules"), { recursive: true, force: true });
  for (const input of inputs)
    assert.equal(sha256(fs.readFileSync(path.join(root, input.filename))), input.sha256);
  return {
    workspace,
    status: result.status,
    log: fs.readFileSync(logPath, "utf8"),
    sourceNative: result.status === 0 && binding ? binding.verify() : null,
  };
}

/** Keep the original per-build UUID/timestamp masks only for same-mode repeats. */
function publicOutput(workspace: string, normalized = true): Map<string, string> {
  const mask = (text: string) =>
    normalized
      ? text
          .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<build-id>")
          .replace(/\b1\d{12}\b/g, "<timestamp>")
      : text;
  const directory = path.join(workspace, ".output/public");
  const files = new Map<string, string>();
  for (const entry of fs.readdirSync(directory, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    files.set(mask(path.relative(directory, file)), mask(fs.readFileSync(file, "latin1")));
  }
  return new Map([...files].sort(([left], [right]) => left.localeCompare(right)));
}

function assertGenerated(arm: Arm, run: ReturnType<typeof generate>): Map<string, string> {
  assert.equal(run.status, 0, `${arm.name} generate must pass`);
  assert.doesNotMatch(run.log, /\[500\]/, `${arm.name} must prerender every route`);
  // Nuxt removes the Vite client manifest once its server-side copy is finalized.
  assert.equal(
    fs.existsSync(path.join(run.workspace, ".nuxt/dist/client/manifest.json")),
    false,
    `${arm.name} must finalize the client manifest`,
  );
  const output = publicOutput(run.workspace);
  for (const page of ["index.html", "200.html", "404.html"]) {
    assert.match(
      output.get(page) ?? "",
      /<script type="module" src="\/_nuxt\/[^"]+\.js"/,
      `${arm.name} ${page} must load the client entry from the manifest`,
    );
  }
  return output;
}

const stock = { name: "stock", vize: false, candidate: false, environmentApi: true };
const stockClassic = {
  name: "stock-classic",
  vize: false,
  candidate: false,
  environmentApi: false,
};
const released = { name: "released", vize: true, candidate: false, environmentApi: true };
const classic = { name: "candidate-classic", vize: true, candidate: true, environmentApi: false };
const candidate = { name: "candidate", vize: true, candidate: true, environmentApi: true };

const releasedRun = generate(released);
assert.notEqual(releasedRun.status, 0, "the released adapter must reproduce the failure");
assert.ok(releasedRun.log.includes(missingManifest), "released failure must be the lost manifest");

const outputs = new Map<string, Map<string, string>>();
const workspaces = new Map<string, string>();
const sourceNative = [];
const runtime = [];
for (const arm of [stock, stockClassic, classic, candidate]) {
  for (const repeat of [false, true]) {
    const current = { ...arm, name: arm.name + (repeat ? "-repeat" : "") };
    const run = generate(current);
    const output = assertGenerated(current, run);
    if (run.sourceNative) {
      sourceNative.push({ arm: current.name, ...run.sourceNative });
      fs.writeFileSync(
        path.join(artifacts, `${current.name}-native-verification.json`),
        JSON.stringify(run.sourceNative, null, 2) + "\n",
      );
    }
    if (repeat) {
      assert.deepEqual(
        [...output],
        [...outputs.get(arm.name)!],
        `${arm.name}: same-mode complete public bytes must repeat`,
      );
    } else {
      outputs.set(arm.name, output);
      workspaces.set(arm.name, run.workspace);
      runtime.push({
        arm: arm.name,
        result: await observeEnvironmentGenerate(
          run.workspace,
          root,
          path.join(artifacts, `${arm.name}-browser`),
        ),
      });
    }
  }
}
const candidateWorkspace = workspaces.get(candidate.name)!;
const candidateRawOutput = publicOutput(candidateWorkspace, false);
for (const fault of ["missing-entry", "throwing-entry"]) {
  const directory = path.join(artifacts, `control-${fault}`);
  await assert.rejects(
    () => observeEnvironmentGenerate(candidateWorkspace, root, directory, fault),
    /runtime (?:page errors|HTTP failures|home)/u,
  );
  const raw = JSON.parse(fs.readFileSync(path.join(directory, "browser-raw.json"), "utf8"));
  if (fault === "missing-entry")
    assert.ok(
      raw.responses.some(
        (row: { path: string; status: number }) => row.path === raw.entryPath && row.status === 404,
      ),
    );
  else assert.ok(raw.errors.includes("vize-environment-entry-control"));
  assert.deepEqual(
    [...publicOutput(candidateWorkspace, false)],
    [...candidateRawOutput],
    "fault controls must leave every built output byte intact",
  );
}

fs.writeFileSync(
  path.join(artifacts, "proof.json"),
  JSON.stringify(
    {
      candidateHead: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root }).toString().trim(),
      versions,
      producer: { version: process.version, execPath: process.execPath },
      consumer,
      consumerSha256,
      hostLockSha256: sha256(
        fs.readFileSync(path.join(fixture, "../nuxt-component-modes/package-lock.json")),
      ),
      arms: [stock, stockClassic, released, classic, candidate],
      releasedFailure: missingManifest,
      sourceNative,
      runtime,
      publicFiles: [...outputs.get(candidate.name)!.keys()],
      crossModeByteObservations: {
        stockEqual:
          JSON.stringify([...outputs.get(stock.name)!]) ===
          JSON.stringify([...outputs.get(stockClassic.name)!]),
        candidateEqual:
          JSON.stringify([...outputs.get(candidate.name)!]) ===
          JSON.stringify([...outputs.get(classic.name)!]),
      },
      scope:
        "Complete finalized manifest/physical asset ownership, actual Chromium routes, exact same-mode public-output repeats and real missing/throwing-entry rejection. Cross-mode byte vectors are retained observations; stock Nuxt itself does not require them to match. No whole-product or v1 credit.",
    },
    null,
    2,
  ) + "\n",
);
console.log(
  "Nuxt generate retains the complete manifest and real browser routes in each Vite mode",
);

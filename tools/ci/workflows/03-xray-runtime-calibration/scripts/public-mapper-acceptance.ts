import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const harnessSha256 = createHash("sha256")
  .update(readFileSync(fileURLToPath(import.meta.url)))
  .digest("hex");
const version = process.argv[2] ?? "";
assert.match(version ?? "", /^\d+\.\d+\.\d+$/u);
const parent = join(process.env.RUNNER_TEMP!, "public-mapper-acceptance");
mkdirSync(parent, { recursive: true });
const root = join(realpathSync(parent), version);
const resume = process.argv.includes("--resume");
if (!resume) mkdirSync(root, { recursive: false });
for (const name of ["src", "logs", "cache", "tmp"])
  mkdirSync(join(root, name), { recursive: true });
writeFileSync(join(root, "empty.npmrc"), "");
writeFileSync(
  join(root, "package.json"),
  JSON.stringify(
    {
      name: "vize-public-mapper-consumer",
      private: true,
      type: "module",
      dependencies: { vue: "3.6.0-beta.10" },
      devDependencies: {
        vize: version,
        typescript: "7.1.1-rc",
        "typescript-native": "npm:typescript@7.0.2",
        tsrs: "7.1.0-rc.1",
      },
    },
    null,
    2,
  ),
);
const env: NodeJS.ProcessEnv = {
  ...process.env,
  PATH: `${dirname(process.execPath)}:${process.env.PATH}`,
  CI: "1",
  NO_COLOR: "1",
  NPM_CONFIG_USERCONFIG: join(root, "empty.npmrc"),
  TMPDIR: join(root, "tmp"),
};
for (const key of Object.keys(env))
  if (
    /^(VIZE_|TSGO_|TSRS_)/u.test(key) ||
    ["NODE_PATH", "NODE_OPTIONS", "FORCE_COLOR"].includes(key)
  )
    delete env[key as keyof typeof env];

function command(label: string, executable: string, args: string[]) {
  const result = spawnSync(executable, args, {
    cwd: root,
    env,
    encoding: "utf8",
    timeout: 300000,
    maxBuffer: 16 * 1024 * 1024,
  });
  writeFileSync(join(root, "logs", `${label}.stdout`), result.stdout ?? "");
  writeFileSync(join(root, "logs", `${label}.stderr`), result.stderr ?? "");
  assert.ifError(result.error);
  return result;
}

const install = resume
  ? null
  : command("npm-install", "npm", [
      "install",
      "--no-audit",
      "--no-fund",
      "--cache",
      join(root, "cache"),
      "--registry=https://registry.npmjs.org/",
    ]);
if (install) assert.equal(install.status, 0, install.stderr);
env.PATH = [
  dirname(process.execPath),
  join(root, "node_modules/.bin"),
  "/usr/bin",
  "/bin",
  "/usr/sbin",
  "/sbin",
].join(":");
const packageLock = readFileSync(join(root, "package-lock.json"), "utf8");
assert(!packageLock.includes(process.cwd()), "lock refers to the source checkout");
const parsedLock = JSON.parse(packageLock);
for (const [name, expected] of Object.entries({
  vize: version,
  "@vizejs/native": version,
  vue: "3.6.0-beta.10",
  typescript: "7.1.1-rc",
  tsrs: "7.1.0-rc.1",
})) {
  const locked = parsedLock.packages[`node_modules/${name}`];
  assert.equal(locked.version, expected, `${name} version`);
  assert.match(locked.resolved, /^https:\/\/registry\.npmjs\.org\//u);
  assert.match(locked.integrity, /^sha512-/u);
}
const versions: Record<string, string> = {};
function bin(packageName: string, commandName: string): string {
  const directory = join(root, "node_modules", packageName);
  const manifest = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));
  versions[packageName] = manifest.version;
  const entry = typeof manifest.bin === "string" ? manifest.bin : manifest.bin[commandName];
  assert.equal(typeof entry, "string");
  const path = realpathSync(join(directory, entry));
  assert(!relative(root, path).startsWith(".."), "checker escapes the fresh project");
  return path;
}
const variants = [
  { name: "typescript", bin: bin("typescript", "tsc"), flags: [] },
  { name: "tsrs-rc-default", bin: bin("tsrs", "tsrs"), flags: [] },
  { name: "tsrs-rc-fast", bin: bin("tsrs", "tsrs"), flags: ["--fast"] },
];
assert.equal(
  JSON.parse(readFileSync(join(root, "node_modules/vize/package.json"), "utf8")).version,
  version,
);
assert.equal(realpathSync(join(root, "node_modules/vize")), join(root, "node_modules/vize"));
writeFileSync(
  join(root, "tsconfig.json"),
  JSON.stringify(
    {
      compilerOptions: {
        target: "ES2022",
        module: "preserve",
        moduleResolution: "bundler",
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        types: [],
        lib: ["ES2022", "DOM"],
      },
      contentMappers: [{ package: "vize", extensions: [".vue"] }],
      include: ["src"],
    },
    null,
    2,
  ),
);
const clean = `<script setup lang="ts">\nconst props = defineProps<{ name: string; count: number }>();\nconst emit = defineEmits<{ change: [value: number] }>();\nconst doubled = props.count * 2;\n</script>\n<template>\n  <button @click="emit('change', props.count)">{{ props.name.toUpperCase() }} {{ doubled }}</button>\n</template>\n`;
const broken = clean
  .replace("props.count * 2", "props.count.toUpperCase()")
  .replace("props.name.toUpperCase()", "props.name.toFixed(2)");
const expected = ["toUpperCase", "toFixed"].map((token) => {
  const offset = broken.indexOf(token);
  const lines = broken.slice(0, offset).split("\n");
  return {
    line: lines.length,
    column: lines.at(-1)!.length + 1,
    code: token === "toFixed" ? 2551 : 2339,
  };
});
const attempt = String(Date.now());
const records: {
  stage: string;
  variant: string;
  status: number | null;
  diagnostics: { file: string; line: number; column: number; code: number; message: string }[];
  stderr: string;
}[] = [];
for (const [stage, source] of [
  ["clean", clean],
  ["broken", broken],
  ["repaired", clean],
] as const) {
  writeFileSync(join(root, "src/App.vue"), source);
  for (const variant of variants) {
    const label = `${attempt}-${variant.name}-${stage}`;
    env.XDG_CACHE_HOME = join(root, "cache", label);
    mkdirSync(env.XDG_CACHE_HOME);
    const result = command(label, variant.bin, [
      ...variant.flags,
      "--runExternalCode",
      "--noEmit",
      "--pretty",
      "false",
      "-p",
      "tsconfig.json",
    ]);
    const diagnostics = [
      ...result.stdout.matchAll(/^(.+?)\((\d+),(\d+)\): error TS(\d+): (.*)$/gmu),
    ].map((match) => ({
      file: match[1],
      line: Number(match[2]),
      column: Number(match[3]),
      code: Number(match[4]),
      message: match[5],
    }));
    records.push({
      stage,
      variant: variant.name,
      status: result.status,
      diagnostics,
      stderr: result.stderr,
    });
    writeFileSync(
      join(root, "receipt.json"),
      JSON.stringify(
        {
          version,
          attempt,
          harnessSha256,
          inputCleanSha256: createHash("sha256").update(clean).digest("hex"),
          inputBrokenSha256: createHash("sha256").update(broken).digest("hex"),
          node: process.version,
          platform: process.platform,
          arch: process.arch,
          versions,
          packageLockSha256: createHash("sha256").update(packageLock).digest("hex"),
          records,
        },
        null,
        2,
      ),
    );
    assert.equal(
      result.status,
      stage === "broken" ? 2 : 0,
      `${label}: ${result.stdout}\n${result.stderr}`,
    );
    if (stage === "broken") {
      assert.equal(diagnostics.length, 2, label);
      assert.deepEqual(
        diagnostics
          .map(({ line, column, code }) => ({ line, column, code }))
          .sort((a, b) => a.line - b.line),
        expected,
        label,
      );
      assert(
        diagnostics.every((item) => item.file.replaceAll("\\", "/").endsWith("src/App.vue")),
        label,
      );
    } else assert.equal(result.stdout.trim(), "", label);
    console.log(`${label}: expected ${diagnostics.length} diagnostics`);
  }
}
const brokenPackets = records
  .filter((row) => row.stage === "broken")
  .map((row) => ({
    variant: row.variant,
    diagnostics: row.diagnostics.map((item) => ({
      ...item,
      file: item.file.replaceAll("\\", "/"),
    })),
  }));
assert.equal(records.length, 9);
assert.equal(brokenPackets.length, 3);
for (const packet of brokenPackets)
  assert.deepEqual(
    packet.diagnostics,
    brokenPackets[0].diagnostics,
    `${packet.variant}: complete diagnostic parity`,
  );
const finalReceipt = JSON.parse(readFileSync(join(root, "receipt.json"), "utf8"));
finalReceipt.completeDiagnosticParity = true;
finalReceipt.scope =
  "Fresh public-registry Linux x64 functional acceptance on Blacksmith; three current RC checker variants, three input states. Not a performance measurement.";
writeFileSync(join(root, "receipt.json"), JSON.stringify(finalReceipt, null, 2));
console.log(
  `Public mapper acceptance passed for ${version}; all 9 outcomes and complete diagnostics match; ${root}/receipt.json`,
);

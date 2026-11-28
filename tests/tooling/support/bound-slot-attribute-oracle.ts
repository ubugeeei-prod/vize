import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";

export const root = path.resolve(import.meta.dirname, "../../..");
export const corpusRoot = path.join(root, "tests/_fixtures/differential/lint/bound-slot-attribute");
export interface CorpusCase {
  id: string;
  source: string;
  sourceSha256: string;
  filename: string;
  native: unknown;
  addedTargets: number;
  newBoundKey: string;
}
export interface Corpus {
  cases: CorpusCase[];
}
interface OracleConfig {
  linter: { rules: Record<string, unknown>; ruleOptions: Record<string, unknown> };
  oracleRules: Record<string, string>;
}
export type ProviderError = Record<string, unknown>;
interface ProviderIdentity {
  version: string;
  publicEntrypoint: string;
  publicEntrypointSha256: string;
  packageManifestSha256: string;
}
interface LintPacket {
  filePath: string;
  fatalErrorCount: number;
}
interface Capture {
  id: string;
  repeat: number;
  sourceSha256: string;
  rawPackets?: unknown;
  packets?: LintPacket[];
  providerError?: ProviderError;
}
interface ProviderLoading {
  phase: string;
  providers: Record<string, ProviderIdentity>;
  providerError: ProviderError;
}
export type RecordedPacket = Capture | ProviderLoading;
interface FlatConfig {
  name: string;
  processor: string;
  rules: Record<string, unknown>;
}
interface VuePlugin {
  configs: Record<string, FlatConfig[]>;
}
interface ESLintModule {
  ESLint: new (options: object) => {
    lintText(source: string, options: { filePath: string }): Promise<unknown>;
  };
}
export interface OracleCapture {
  providers: Record<string, ProviderIdentity>;
  selectedRules: Record<string, unknown>;
  ruleOptions: Record<string, unknown>;
  mandatoryInfrastructure: FlatConfig | undefined;
  configSha256: string;
  loadError?: ProviderError;
  captures: Omit<Capture, "rawPackets">[];
}

export const sha256 = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const pins = {
  eslint: "10.4.1",
  "eslint-plugin-vue": "10.9.2",
  "vue-eslint-parser": "10.4.1",
  "@typescript-eslint/parser": "8.65.0",
};

export function readCorpus(): Corpus {
  return JSON.parse(fs.readFileSync(path.join(corpusRoot, "cases.json"), "utf8")) as Corpus;
}

function providerError(error: unknown): ProviderError {
  if (!(error instanceof Error)) return { thrown: error };
  const fields = error as unknown as Record<string, unknown>;
  return {
    name: error.name,
    ...Object.fromEntries(
      Object.getOwnPropertyNames(error).map((key) => [
        key,
        fields[key] instanceof Error ? providerError(fields[key]) : fields[key],
      ]),
    ),
  };
}

export async function captureOracle({
  benchmarkManifest = path.join(root, "tools/benchmarks/scripts/package.json"),
  onRecorded = async () => {},
}: {
  benchmarkManifest?: string | undefined;
  onRecorded?: (packet: RecordedPacket) => unknown;
} = {}): Promise<OracleCapture> {
  const config = JSON.parse(
    fs.readFileSync(path.join(corpusRoot, "config.json"), "utf8"),
  ) as OracleConfig;
  const req = createRequire(benchmarkManifest);
  const providers: Record<string, ProviderIdentity> = {};
  const loaded: Record<string, unknown> = {};
  let loadError: ProviderError | undefined;
  try {
    for (const [name, pin] of Object.entries(pins)) {
      const packageManifest = req.resolve(`${name}/package.json`);
      const entrypoint = req.resolve(name);
      const version = (req(`${name}/package.json`) as { version: string }).version;
      providers[name] = {
        version,
        publicEntrypoint: path.relative(path.dirname(packageManifest), entrypoint),
        publicEntrypointSha256: sha256(fs.readFileSync(entrypoint)),
        packageManifestSha256: sha256(fs.readFileSync(packageManifest)),
      };
      assert.equal(version, pin, name);
      loaded[name] = req(name);
    }
  } catch (error) {
    loadError = providerError(error);
    await onRecorded({ phase: "provider-loading", providers, providerError: loadError });
  }
  const selectedRules: Record<string, unknown> = {};
  for (const [nativeId, severity] of Object.entries(config.linter.rules)) {
    const identity = config.oracleRules[nativeId];
    assert.equal(typeof identity, "string", nativeId);
    const option = config.linter.ruleOptions[nativeId];
    selectedRules[identity] =
      option === undefined
        ? severity
        : [
            severity,
            nativeId === "vue/component-name-in-template-casing"
              ? (option as { casing: unknown }).casing
              : option,
          ];
  }
  assert.equal(Object.keys(selectedRules).length, 51);
  const captures: Capture[] = [];
  let mandatoryInfrastructure: FlatConfig | undefined;
  if (!loadError) {
    const vue = loaded["eslint-plugin-vue"] as VuePlugin;
    const base = vue.configs["flat/base"].find((cfg) => cfg.name === "vue/base/setup-for-vue");
    assert.ok(base);
    assert.equal(base.processor, "vue/vue");
    assert.deepEqual(base.rules, {
      "vue/comment-directive": "error",
      "vue/jsx-uses-vars": "error",
    });
    mandatoryInfrastructure = { name: base.name, processor: base.processor, rules: base.rules };
    const eslint = new (loaded.eslint as ESLintModule).ESLint({
      cwd: root,
      overrideConfigFile: true,
      overrideConfig: [
        {
          files: ["**/*.vue"],
          languageOptions: {
            parser: loaded["vue-eslint-parser"],
            parserOptions: {
              parser: loaded["@typescript-eslint/parser"],
              ecmaVersion: "latest",
              sourceType: "module",
            },
          },
          plugins: { vue },
          processor: base.processor,
          rules: { ...selectedRules, ...base.rules },
        },
      ],
    });
    for (const input of readCorpus().cases) {
      assert.equal(sha256(input.source), input.sourceSha256, input.id);
      const recordedPath = `tests/_fixtures/differential/lint/bound-slot-attribute/${input.filename}`;
      const actualPath = path.join(root, recordedPath);
      for (const repeat of [1, 2]) {
        const capture: Capture = { id: input.id, repeat, sourceSha256: input.sourceSha256 };
        try {
          capture.rawPackets = await eslint.lintText(input.source, { filePath: actualPath });
          const packets = JSON.parse(JSON.stringify(capture.rawPackets)) as LintPacket[];
          // Named recording step: only the exact expected filePath is changed.
          for (const packet of packets) {
            if (packet.filePath === actualPath) packet.filePath = recordedPath;
          }
          capture.packets = packets;
        } catch (error) {
          capture.providerError = providerError(error);
        }
        await onRecorded(capture);
        captures.push(capture);
      }
    }
  }
  return {
    providers,
    selectedRules,
    ruleOptions: config.linter.ruleOptions,
    mandatoryInfrastructure,
    configSha256: sha256(fs.readFileSync(path.join(corpusRoot, "config.json"))),
    ...(loadError ? { loadError } : {}),
    captures: captures.map(({ rawPackets: _rawPackets, ...capture }) => capture),
  };
}

export function assertOracle(capture: OracleCapture, expected: unknown) {
  assert.equal(capture.loadError, undefined, "provider load failure remains visible");
  assert.equal(capture.captures.length, readCorpus().cases.length * 2);
  for (const input of readCorpus().cases) {
    const repeated = capture.captures.filter((packet) => packet.id === input.id);
    assert.equal(repeated.length, 2, input.id);
    for (const packet of repeated) {
      assert.equal(packet.providerError, undefined, input.id);
      const packets = packet.packets as LintPacket[];
      assert.equal(packets.length, 1, input.id);
      assert.equal(packets[0].fatalErrorCount, 0, input.id);
    }
    assert.deepEqual(repeated[0].packets, repeated[1].packets, `${input.id}: whole repeats`);
  }
  assert.deepEqual(capture, expected, "complete pinned independent packets and provenance");
}

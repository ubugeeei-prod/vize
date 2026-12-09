import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  buildCurrentEcosystemExpected,
  ecosystemProjectKey,
  withCurrentEcosystemPacket,
} from "../_helpers/ecosystem-current-packet.ts";
import { forwardEcosystemVirtualTs } from "../_helpers/ecosystem-packet-transition.ts";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const manifestPath = "tests/_fixtures/ecosystem-current-packet-463bb/manifest.json";
const manifestBytes = fs.readFileSync(path.join(repo, manifestPath));
const manifest = JSON.parse(manifestBytes.toString("utf8"));
const sha256 = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const appRelative = "tests/_fixtures/_projects/ecosystem-products";
type Sandbox = { root: string; app: string; cache: string; driver: string; packet: string };

/** An explicit offline Node test driver. It is never a native qualification. */
const driverSource = `#!${process.execPath}
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const packet = JSON.parse(fs.readFileSync(process.env.OFFLINE_PACKET));
const cwd = fs.realpathSync(process.cwd());
const key = crypto.createHash('sha256').update(Buffer.from('vize-canon-project-key:v1\\0')).update(fs.realpathSync(cwd, {encoding:'buffer'})).digest('hex');
const mirror = path.join(process.env.VIZE_CANON_CACHE_ROOT, 'canon', 'projects', key, 'src/vue-global-components.d.ts');
fs.mkdirSync(path.dirname(mirror), {recursive:true});
fs.copyFileSync(path.join(cwd, 'src/vue-global-components.d.ts'), mirror);
packet.programs = [{root: process.env.OFFLINE_WRONG_ROOT || cwd, tsconfig:'tsconfig.json', files:packet.files.map(f => f.file)}];
process.stdout.write(JSON.stringify(packet));
process.stderr.write('offline test driver; no native qualification');
process.exitCode = 1;
`;

function sandbox(run: (state: Sandbox) => void): void {
  const holder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ecosystem-packet-test-")));
  const root = path.join(holder, "repo");
  const files = new Set<string>([
    manifestPath,
    manifest.previous.path,
    manifest.current.path,
    ...manifest.inputs.map((input: { path: string }) => input.path),
    ...manifest.causes.map((cause: { frozenPath: string }) => cause.frozenPath),
  ]);
  for (const file of files) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(repo, file), target);
  }
  const driver = path.join(holder, "offline-driver.cjs");
  fs.writeFileSync(driver, driverSource, { mode: 0o755 });
  const state = {
    root,
    app: path.join(root, appRelative),
    cache: path.join(holder, "cache"),
    driver,
    packet: path.join(holder, "packet.json"),
  };
  fs.mkdirSync(state.cache);
  try {
    run(state);
  } finally {
    const captures = path.join(root, "target/differential/ecosystem-current-packet");
    if (fs.existsSync(captures))
      for (const entry of fs.readdirSync(captures)) {
        const receipt = JSON.parse(
          fs.readFileSync(path.join(captures, entry, "receipt.json"), "utf8"),
        );
        const cache = receipt.cache.path as string;
        assert.ok(path.basename(cache).startsWith("vize-ecosystem-packet-"));
        fs.rmSync(cache, { recursive: true, force: true });
      }
    fs.rmSync(holder, { recursive: true, force: true });
  }
}

const expected = (s: Sandbox) =>
  buildCurrentEcosystemExpected(s.root, s.app, s.cache, manifest.previous.receipt);
const args = [
  "check",
  "src/**/*.vue",
  "--format",
  "json",
  "--quiet",
  "--show-virtual-ts",
  "--corsa-path",
  process.execPath,
];
function withOffline(
  s: Sandbox,
  run: (
    context: Parameters<Parameters<typeof withCurrentEcosystemPacket>[3]>[0],
    compare: () => string,
  ) => void,
  extraEnvironment: NodeJS.ProcessEnv = {},
) {
  return withCurrentEcosystemPacket(
    s.root,
    s.app,
    manifest.previous.receipt,
    (context) => {
      fs.writeFileSync(s.packet, context.expectedText);
      const compare = () => {
        const output = context.spawnSync(s.driver, args, {
          cwd: s.app,
          encoding: "utf8",
          env: { ...process.env, OFFLINE_PACKET: s.packet, ...extraEnvironment },
        });
        const { programs: _programs, ...packet } = JSON.parse(output.stdout);
        return JSON.stringify(packet, null, 2) + "\n";
      };
      run(context, compare);
    },
    { cli: s.driver, corsa: process.execPath },
  );
}

test("ecosystem cache key preserves the exact schema NUL and Unix root bytes", () => {
  assert.equal(
    ecosystemProjectKey(Buffer.from("/workspace/project")),
    "75f1ce1c5f19d5351a5db6aa00d2c1365f245368acefdcd5d8f119f466cd29e1",
  );
  assert.equal(
    ecosystemProjectKey(
      Buffer.from("/home/runner/_work/vize/vize/tests/_fixtures/_projects/ecosystem-products"),
    ),
    "df37b572e2271837d2b6f918b2d011a8f6eeed4536876d8a1c8adc824c4c0301",
  );
  assert.notEqual(
    ecosystemProjectKey(Buffer.from("/workspace/project")),
    sha256("vize-canon-project-key:v1/workspace/project"),
  );
  assert.notEqual(
    ecosystemProjectKey(Buffer.from([47, 0x80])),
    ecosystemProjectKey(Buffer.from([47, 0x81])),
  );
});

test("ecosystem old/current whole packets and complete profile are independently pinned", () => {
  assert.equal(
    sha256(manifestBytes),
    "f4d0de04a177bc28064dc555c99f65e4fda5de62c64e260b907bf1c060c712ec",
  );
  assert.equal(
    sha256(fs.readFileSync(path.join(repo, manifest.previous.path))),
    "ce667c11ac421faafcdfcefb22774ccb6cdd89be27dc8d01023698d786bf6b15",
  );
  assert.equal(
    sha256(fs.readFileSync(path.join(repo, manifest.current.path))),
    "422211db6e9e6429230fe3afef254040f94bb7cbea1149ec5f1c0d82575459e2",
  );
  assert.deepEqual(manifest.credits, {
    productFix: false,
    publicAcceptance: false,
    cm04: false,
    cacheCustodyFeature: false,
    formatterSdkHeuristic: false,
  });
  sandbox((s) => {
    const current = expected(s),
      prior = structuredClone(manifest.previous.receipt);
    assert.equal(sha256(current.expectedText), current.expectedSha);
    assert.deepEqual(current.currentReceipt, {
      ...prior,
      emitHelperFiles: ["src/GraphAnd3D.vue", "src/PrimeVueOptionsApi.vue"],
      snapshotSha256: current.expectedSha,
    });
    assert.deepEqual(manifest.previous.receipt, prior);
    const complete = JSON.parse(current.expectedText);
    const source = JSON.parse(fs.readFileSync(path.join(s.root, manifest.current.path), "utf8"));
    for (let i = 0; i < complete.files.length; i++) {
      const row = complete.files[i],
        old = source.files[i];
      if (manifest.cache.files.includes(row.file)) {
        assert.equal(row.virtualTs.split(current.target).length - 1, 1);
        row.virtualTs = row.virtualTs.replace(current.target, manifest.cache.literalTarget);
      }
      assert.deepEqual(
        row,
        { ...old, virtualTs: forwardEcosystemVirtualTs(old.file, old.virtualTs) },
        "every byte outside the five exact import targets follows the generated transitions",
      );
      assert.equal(row.virtualTs === old.virtualTs, !row.file.endsWith(".vue"));
      old.virtualTs = row.virtualTs;
    }
    assert.deepEqual(complete, source);
  });
});

for (const [name, corrupt] of [
  ["manifest", (s: Sandbox) => fs.appendFileSync(path.join(s.root, manifestPath), " ")],
  [
    "current complete packet",
    (s: Sandbox) => fs.appendFileSync(path.join(s.root, manifest.current.path), " "),
  ],
  [
    "historical packet",
    (s: Sandbox) => fs.appendFileSync(path.join(s.root, manifest.previous.path), " "),
  ],
  [
    "authored input",
    (s: Sandbox) => fs.appendFileSync(path.join(s.app, "src/GraphAnd3D.vue"), " "),
  ],
  [
    "cause frozen bytes",
    (s: Sandbox) => fs.appendFileSync(path.join(s.root, manifest.causes[0].frozenPath), " "),
  ],
] as const) {
  test(`ecosystem refuses changed ${name} before constructing an expectation`, () =>
    sandbox((s) => {
      corrupt(s);
      assert.throws(() => expected(s), /pinned bytes/);
    }));
}

test("ecosystem refuses stale receipts, in-project caches, cache aliases and reused cache contents", () =>
  sandbox((s) => {
    assert.throws(
      () =>
        buildCurrentEcosystemExpected(s.root, s.app, s.cache, {
          ...manifest.previous.receipt,
          snapshotSha256: "0".repeat(64),
        }),
      /historical receipt/,
    );
    const inside = path.join(s.app, "cache");
    fs.mkdirSync(inside);
    assert.throws(
      () => buildCurrentEcosystemExpected(s.root, s.app, inside, manifest.previous.receipt),
      /external/,
    );
    const alias = path.join(path.dirname(s.cache), "alias");
    fs.symlinkSync(s.cache, alias);
    assert.throws(
      () => buildCurrentEcosystemExpected(s.root, s.app, alias, manifest.previous.receipt),
      /symlink/,
    );
    fs.writeFileSync(path.join(s.cache, "stale"), "old context");
    assert.throws(() => expected(s), /fresh and empty/);
  }));

test("ecosystem retains untouched raw output/programs/provider context before whole comparison", () =>
  sandbox((s) => {
    const environmentBefore = { ...process.env };
    let closed: Parameters<Parameters<typeof withCurrentEcosystemPacket>[3]>[0] | undefined;
    withOffline(s, (context, compare) => {
      closed = context;
      context.assertSnapshot(compare());
    });
    assert.equal(
      sha256(
        JSON.stringify(
          Object.entries(process.env).sort(([left], [right]) =>
            left < right ? -1 : left > right ? 1 : 0,
          ),
        ),
      ),
      sha256(
        JSON.stringify(
          Object.entries(environmentBefore).sort(([left], [right]) =>
            left < right ? -1 : left > right ? 1 : 0,
          ),
        ),
      ),
      "no process-global cache environment mutation",
    );
    assert.throws(() => closed!.assertSnapshot(closed!.expectedText), /closed context/);
    const base = path.join(s.root, "target/differential/ecosystem-current-packet");
    const capture = path.join(base, fs.readdirSync(base)[0]);
    const receipt = JSON.parse(fs.readFileSync(path.join(capture, "receipt.json"), "utf8"));
    assert.equal(receipt.assertion, "WHOLE_PACKET_PASSED");
    assert.equal(receipt.closed, true);
    assert.equal(receipt.process.status, 1);
    assert.equal(receipt.process.signal, null);
    assert.equal(receipt.process.stdout, fs.readFileSync(path.join(capture, "stdout.bin"), "utf8"));
    assert.equal(receipt.process.stderr, fs.readFileSync(path.join(capture, "stderr.bin"), "utf8"));
    assert.deepEqual(JSON.parse(receipt.process.stdout), receipt.wholeParsedPacket);
    assert.equal(receipt.wholeParsedPacket.programs[0].root, fs.realpathSync(s.app));
    assert.equal(receipt.request.cacheEnvironment, receipt.cache.physical);
    assert.equal(receipt.key, ecosystemProjectKey(Buffer.from(fs.realpathSync(s.app))));
    assert.equal(receipt.providers.cli.sha256, sha256(fs.readFileSync(s.driver)));
    assert.equal(receipt.providers.corsa.sha256, sha256(fs.readFileSync(process.execPath)));
    assert.deepEqual(receipt.credit, {
      nativeExecTimeProvider: false,
      cacheCustodyFeature: false,
      publicAcceptance: false,
    });
  }));

const mutations: Array<[string, (packet: any) => void]> = [
  [
    "wrong project key",
    (p) => {
      p.files[0].virtualTs = p.files[0].virtualTs.replace(
        /\/projects\/[a-f0-9]{64}\//,
        `/projects/${"0".repeat(64)}/`,
      );
    },
  ],
  [
    "wrong cache root",
    (p) => {
      p.files[0].virtualTs = p.files[0].virtualTs.replace("/canon/projects/", "/foreign/projects/");
    },
  ],
  [
    "wrong import suffix",
    (p) => {
      p.files[0].virtualTs = p.files[0].virtualTs.replace("src/vue-global-components", "src/other");
    },
  ],
  [
    "missing slot",
    (p) => {
      p.files[0].virtualTs = p.files[0].virtualTs.replace(
        /import type \{\} from "[^"\n]+vue-global-components";\n/,
        "",
      );
    },
  ],
  [
    "duplicate slot",
    (p) => {
      const line = p.files[0].virtualTs
        .split("\n")
        .find((s: string) => s.includes("/src/vue-global-components"));
      p.files[0].virtualTs += line + "\n";
    },
  ],
  [
    "wrong file",
    (p) => {
      [p.files[0].virtualTs, p.files[2].virtualTs] = [p.files[2].virtualTs, p.files[0].virtualTs];
    },
  ],
  [
    "unaffected source",
    (p) => {
      p.files[6].virtualTs += " ";
    },
  ],
  [
    "bound instance literal byte",
    (p) => {
      const instance = p.files[0].virtualTs.indexOf("const __vize_check_bound_0_instance = new (");
      const value = p.files[0].virtualTs.indexOf('"label": "label",', instance);
      assert.ok(instance > 0 && value > instance);
      assert.ok(value < p.files[0].virtualTs.indexOf("__VSelect_Check_0_bound)("));
      p.files[0].virtualTs =
        p.files[0].virtualTs.slice(0, value) +
        '"label": "Label",' +
        p.files[0].virtualTs.slice(value + '"label": "label",'.length);
    },
  ],
  [
    "bound instance ARIA contract",
    (p) => {
      const row = p.files.find(({ file }: { file: string }) => file === "src/UiLibraries.vue");
      const raw = '"aria-label", "ariaLabel", "PrimeVue input"),';
      assert.equal(row.virtualTs.split(raw).length - 1, 1);
      row.virtualTs = row.virtualTs.replace(
        raw,
        '"aria-label", "ariaLabel", "PrimeVue input", (undefined as unknown as __InputText_16_prop_aria_label)),',
      );
    },
  ],
  [
    "unbound whole-props checker",
    (p) => {
      p.files[0].virtualTs = p.files[0].virtualTs.replace(
        "(undefined as unknown as __VSelect_Check_0_bound)(",
        "(undefined as unknown as __VSelect_Check_0)(",
      );
    },
  ],
  [
    "retained identity read",
    (p) => {
      p.files[0].virtualTs = p.files[0].virtualTs.replace(
        "(undefined as unknown as __vize_binding_read)(",
        "(<__V,>(__v: __V) => __v)(",
      );
    },
  ],
  [
    "missing binding read declaration",
    (p) => {
      p.files[0].virtualTs = p.files[0].virtualTs.replace(
        / {2}type __vize_binding_read = .*\n/u,
        "",
      );
    },
  ],
  [
    "opaque field",
    (p) => {
      p.extra = { expectedCacheRoot: "ignored?" };
    },
  ],
  [
    "diagnostic",
    (p) => {
      p.files[0].diagnostics.push("error: fake");
    },
  ],
  [
    "count",
    (p) => {
      p.errorCount += 1;
    },
  ],
  [
    "file order",
    (p) => {
      p.files.reverse();
    },
  ],
];
for (const [name, mutate] of mutations) {
  test(`ecosystem rejects whole actual ${name} mutation`, () =>
    sandbox((s) => {
      assert.throws(
        () =>
          withOffline(s, (context, compare) => {
            const packet = JSON.parse(compare());
            mutate(packet);
            context.assertSnapshot(JSON.stringify(packet, null, 2) + "\n");
          }),
        /complete ecosystem packet changed/,
      );
    }));
}

test("ecosystem rejects a wrong provider command or provider argument", () =>
  sandbox((s) => {
    for (const wrong of ["command", "argument"])
      assert.throws(
        () =>
          withOffline(s, (context) => {
            context.spawnSync(
              wrong === "command" ? process.execPath : s.driver,
              wrong === "argument" ? [...args.slice(0, -1), s.driver] : args,
              { cwd: s.app, encoding: "utf8", env: process.env },
            );
          }),
        /unexpected CLI provider|deep-equal/,
      );
  }));

test("ecosystem rejects a foreign actual program root and repeated process", () =>
  sandbox((s) => {
    assert.throws(
      () => withOffline(s, (_context, compare) => compare(), { OFFLINE_WRONG_ROOT: s.root }),
      /wrong native program root/,
    );
    assert.throws(
      () =>
        withOffline(s, (context, compare) => {
          compare();
          compare();
          context.assertSnapshot(context.expectedText);
        }),
      /one process/,
    );
  }));

test("ecosystem rejects cache symlink retarget, input mutation and provider replacement after capture", () =>
  sandbox((s) => {
    for (const changed of ["cache", "input", "provider"]) {
      assert.throws(
        () =>
          withOffline(s, (context, compare) => {
            const actual = compare();
            if (changed === "cache") {
              const row = JSON.parse(context.expectedText).files[0];
              const target = row.virtualTs.match(
                /import type \{\} from "([^"\n]+vue-global-components)";/,
              )[1];
              const cache = path.dirname(
                path.dirname(path.dirname(path.dirname(path.dirname(target)))),
              );
              fs.rmSync(cache, { recursive: true });
              fs.symlinkSync(s.cache, cache);
            } else if (changed === "input")
              fs.appendFileSync(path.join(s.app, "src/types.ts"), " ");
            else fs.appendFileSync(s.driver, "\n// replacement");
            context.assertSnapshot(actual);
          }),
        /symlink|pinned bytes|provider changed/,
      );
      if (changed === "input")
        fs.copyFileSync(
          path.join(repo, appRelative, "src/types.ts"),
          path.join(s.app, "src/types.ts"),
        );
      if (changed === "provider") fs.writeFileSync(s.driver, driverSource, { mode: 0o755 });
    }
  }));

test("ecosystem cannot swallow a whole-comparison failure or bypass the producing process", () =>
  sandbox((s) => {
    assert.throws(
      () =>
        withOffline(s, (context, compare) => {
          compare();
          assert.throws(() => context.assertSnapshot("wrong packet"));
        }),
      /swallowed comparison/,
    );
    assert.throws(
      () =>
        withOffline(s, (context) => {
          assert.throws(() =>
            context.spawnSync(process.execPath, args, { cwd: s.app, encoding: "utf8" }),
          );
          context.assertSnapshot(context.expectedText);
        }),
      /producing process/,
    );
  }));

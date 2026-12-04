import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { identity, json, save, text } from "./plan.ts";

type Image = ReturnType<typeof identity> & { mode: number };
type Retained = { requested: string; physical: string; retained: string; image: Image };
type Quarantine = {
  admitted: false;
  complete: boolean;
  members: Record<string, Retained>;
  failures: string[];
};
const image = (file: string): Image => ({ ...identity(file), mode: fs.lstatSync(file).mode });
const knownPaths = (root: string, node: string) => ({
  node,
  corsa: path.join(root, "node_modules/@typescript/typescript-linux-x64/lib/tsc"),
  corsaPackage: path.join(root, "node_modules/@typescript/typescript-linux-x64/package.json"),
  vuePackage: path.join(root, "tests/node_modules/vue/package.json"),
});
const directory = (evidence: string, phase: string) =>
  path.join(evidence, "provider-quarantine", phase);
function retain(requested: string, output: string): Retained {
  const physical = fs.realpathSync(requested),
    before = image(physical);
  fs.copyFileSync(physical, output, fs.constants.COPYFILE_EXCL);
  assert.deepEqual(identity(output), { bytes: before.bytes, sha256: before.sha256 });
  assert.deepEqual(image(physical), before, "provider changed while retaining raw bytes");
  return { requested, physical, retained: output, image: before };
}

/** Fixed eligible files are quarantined before header, JSON, version or exports admission. */
export function quarantineProviders(
  root: string,
  evidence: string,
  phase: string,
  node = process.execPath,
): Quarantine {
  assert(phase === "before" || phase === "after");
  const output = directory(evidence, phase),
    eligible = knownPaths(root, node);
  fs.mkdirSync(output, { recursive: true });
  save(path.join(output, "intent.json"), {
    admitted: false,
    root,
    phase,
    eligible,
    context: "unadmitted raw bytes; identity and mode are observations, not provider authority",
  });
  const members: Record<string, Retained> = {},
    failures: string[] = [];
  for (const [id, requested] of Object.entries(eligible)) {
    try {
      members[id] = retain(requested, path.join(output, `${id}.image`));
    } catch (error) {
      failures.push(`${id}: ${String(error)}`);
    }
  }
  const receipt: Quarantine = {
    admitted: false,
    complete: failures.length === 0,
    members,
    failures,
  };
  save(path.join(output, "quarantine.json"), receipt);
  assert(receipt.complete, "eligible provider quarantine incomplete; no provider admitted");
  return receipt;
}

export function admitProviders(
  root: string,
  evidence: string,
  phase: string,
  node = process.execPath,
) {
  const output = directory(evidence, phase),
    file = path.join(output, "quarantine.json");
  const quarantine = fs.existsSync(file)
    ? (json(file) as Quarantine)
    : quarantineProviders(root, evidence, phase, node);
  let step = "quarantine custody";
  try {
    assert.equal(quarantine.admitted, false);
    assert.equal(quarantine.complete, true);
    const expected = knownPaths(root, node);
    assert.deepEqual(Object.keys(quarantine.members).sort(), Object.keys(expected).sort());
    for (const [id, requested] of Object.entries(expected)) {
      const row = quarantine.members[id]!;
      assert.equal(row.requested, requested);
      assert.equal(row.physical, fs.realpathSync(requested));
      assert.deepEqual(image(row.physical), row.image);
      assert.deepEqual(identity(row.retained), {
        bytes: row.image.bytes,
        sha256: row.image.sha256,
      });
    }
    const corsa = quarantine.members.corsa!,
      cp = quarantine.members.corsaPackage!,
      vp = quarantine.members.vuePackage!;
    step = "Corsa ELF";
    assert((corsa.image.mode & 0o111) !== 0, "executable Corsa required");
    const fd = fs.openSync(corsa.retained, "r"),
      header = Buffer.alloc(4);
    try {
      assert.equal(fs.readSync(fd, header, 0, 4, 0), 4);
    } finally {
      fs.closeSync(fd);
    }
    assert.deepEqual(header, Buffer.from([0x7f, 0x45, 0x4c, 0x46]));
    step = "Corsa package JSON/version";
    const corsaPackage = JSON.parse(text(cp.retained)) as { name: string; version: string };
    assert.equal(corsaPackage.name, "@typescript/typescript-linux-x64");
    assert.equal(corsaPackage.version, "7.0.2");
    step = "Vue package JSON/version";
    const vue = JSON.parse(text(vp.retained)) as { name: string; version: string; types: string };
    assert.equal(vue.name, "vue");
    assert.equal(vue.version, "3.6.0-beta.10");
    step = "Vue exports/module/types resolution";
    const require = createRequire(path.join(root, "tests/package.json"));
    assert.equal(fs.realpathSync(require.resolve("vue/package.json")), vp.physical);
    const vueModule = retain(require.resolve("vue"), path.join(output, "vueModule.image"));
    const vueTypes = retain(
      path.resolve(path.dirname(vp.physical), vue.types),
      path.join(output, "vueTypes.image"),
    );
    const rows = [...Object.values(quarantine.members), vueModule, vueTypes];
    const files = Object.fromEntries(rows.map((row) => [row.physical, row.image]));
    save(path.join(output, "admission.json"), {
      admitted: false,
      complete: true,
      eligibleFileChecksPassed: true,
      owningToolAndSourceAdmissionStillRequired: true,
      files,
      retainedKnownMembers: quarantine.members,
      resolvedMembers: { vueModule, vueTypes },
    });
    return { corsa: corsa.physical, vueVersion: vue.version, files };
  } catch (error) {
    try {
      save(path.join(output, "admission.json"), {
        admitted: false,
        complete: false,
        step,
        error: String(error),
        knownQuarantine: file,
        unresolvedMembersAreIncomplete: true,
      });
    } catch {
      /* Retention failure cannot replace the original refusal. */
    }
    throw error;
  }
}

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { loadLspManifest } from "../differential/lsp-manifest.ts";
import {
  loadDocumentPreparationReadiness,
  DOCUMENT_PREPARATION_ID,
  DOCUMENT_PREPARATION_DIRECTORY,
} from "../differential/lsp-document-preparation-manifest.ts";
import type { FixtureData } from "../differential/lsp-types.ts";

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const source = path.join(repository, "tests/_fixtures/differential/lsp");
const manifest = JSON.parse(fs.readFileSync(path.join(source, "manifest.json"), "utf8"));
const entry = manifest.cases.find((entry: { id: string }) => entry.id === DOCUMENT_PREPARATION_ID);
assert.ok(entry);
const data = JSON.parse(fs.readFileSync(path.join(source, entry.case.path), "utf8")) as FixtureData;
const files = new Map(
  (data.files ?? []).map((file) => [
    file.runtimePath,
    fs.readFileSync(path.join(source, DOCUMENT_PREPARATION_DIRECTORY, file.source)),
  ]),
);
const expected = JSON.parse(
  fs.readFileSync(path.join(source, DOCUMENT_PREPARATION_DIRECTORY, data.expected.source), "utf8"),
);

function copy() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "document-preparation-fixture-"));
  fs.cpSync(
    path.join(source, DOCUMENT_PREPARATION_DIRECTORY),
    path.join(root, DOCUMENT_PREPARATION_DIRECTORY),
    { recursive: true },
  );
  fs.writeFileSync(
    path.join(root, "manifest.json"),
    JSON.stringify({ ...manifest, cases: [entry] }),
  );
  return root;
}

test("registered readiness pair passes the unchanged owning pinned-input loader", () => {
  const root = copy();
  try {
    const loaded = loadLspManifest(path.join(root, "manifest.json"));
    assert.equal(loaded.cases.length, 1);
    assert.equal(loaded.cases[0].id, DOCUMENT_PREPARATION_ID);
    assert.deepEqual(loaded.cases[0].requests, [{ params: {}, result: expected }]);
    assert.deepEqual(
      loaded.cases[0].files.map((file) => file.runtimePath),
      ["App.vue", "Changed.vue", "protocol/readiness-events.json"],
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a changed native consumed source cannot detach from its pinned input", () => {
  const root = copy();
  try {
    fs.appendFileSync(
      path.join(root, DOCUMENT_PREPARATION_DIRECTORY, "Changed.vue.txt"),
      "<!-- foreign -->\n",
    );
    assert.throws(() => loadLspManifest(path.join(root, "manifest.json")), /sha256|hash|mismatch/i);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the new contract rejects missing packets, weakened saturation and foreign executors", () => {
  const missing = new Map(files);
  missing.delete("Changed.vue");
  assert.throws(() => loadDocumentPreparationReadiness(data, missing, expected));
  const weakened = new Map(files);
  const events = JSON.parse(weakened.get("protocol/readiness-events.json")!.toString());
  events.saturation.readerIds.pop();
  weakened.set("protocol/readiness-events.json", Buffer.from(JSON.stringify(events)));
  assert.throws(() => loadDocumentPreparationReadiness(data, weakened, expected));
  for (const mutate of [
    (events: { authority: { acceptedVersion: number } }) => (events.authority.acceptedVersion = 2),
    (events: { readers: { formatters: string[] } }) => events.readers.formatters.pop(),
    (events: { saves: { expiredLiveWeakRefuses: boolean } }) =>
      (events.saves.expiredLiveWeakRefuses = false),
  ]) {
    const altered = new Map(files);
    const events = JSON.parse(altered.get("protocol/readiness-events.json")!.toString());
    mutate(events);
    altered.set("protocol/readiness-events.json", Buffer.from(JSON.stringify(events)));
    assert.throws(() => loadDocumentPreparationReadiness(data, altered, expected));
  }
  assert.throws(() => loadDocumentPreparationReadiness(data, files, expected.slice(1)));
  const foreign = structuredClone(data) as FixtureData & {
    readinessControl: { nativeExecutor: string };
  };
  foreign.readinessControl.nativeExecutor = "unrelated.ts";
  assert.throws(() => loadDocumentPreparationReadiness(foreign, files, expected));
});

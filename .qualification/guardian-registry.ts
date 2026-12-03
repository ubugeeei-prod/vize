/** Owned intent/GO registry. Unknown reservations fail closed; no stale PID census. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  durable,
  read,
  object,
  guardianBudget,
  type Registry,
  type Registration,
} from "./guardian-schema.ts";
import { Budget } from "./shipping-budget.ts";
import { sha } from "./types.ts";
import { verifyGuardianCustody } from "./verify-guardian-custody.ts";
export const REGISTRY_PATH = "VIZE_SHIPPING_OWNED_REGISTRY",
  REGISTRY_TOKEN = "VIZE_SHIPPING_OWNED_REGISTRY_TOKEN";
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
function checked(registry: Registry): void {
  assert.ok(path.isAbsolute(registry.root) && fs.realpathSync(registry.root) === registry.root);
  assert.ok(fs.lstatSync(registry.root).isDirectory());
  const owner = read(path.join(registry.root, "owner.json"));
  object(owner);
  assert.equal(owner.token, registry.token);
  assert.equal(owner.version, 1);
  object(owner.anchor);
  guardianBudget(owner.anchor);
}
async function locked<T>(registry: Registry, run: () => T): Promise<T> {
  checked(registry);
  const lock = path.join(registry.root, "registry.lock"),
    until = Date.now() + 500;
  let fd: number | undefined;
  do {
    try {
      fd = fs.openSync(lock, "wx", 0o600);
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
    }
    if (fd !== undefined) break;
    await delay(10);
  } while (Date.now() < until);
  assert.ok(fd !== undefined, "owned registry lock unavailable; preserve unknown reservation");
  try {
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, token: registry.token }));
    fs.fsyncSync(fd);
    return run();
  } finally {
    try {
      const held = fs.fstatSync(fd),
        actual = fs.lstatSync(lock);
      assert.equal(held.ino, actual.ino);
      assert.equal(held.dev, actual.dev);
      fs.unlinkSync(lock);
    } finally {
      fs.closeSync(fd);
    }
  }
}
export function createRegistry(directory: string, budget: Budget): Registry {
  fs.mkdirSync(directory, { recursive: true });
  const root = fs.realpathSync(fs.mkdtempSync(path.join(directory, "owned-launches-"))),
    result = { root, token: randomUUID() };
  fs.mkdirSync(path.join(root, "entries"));
  durable(path.join(root, "owner.json"), {
    version: 1,
    token: result.token,
    creatorPid: process.pid,
    anchor: budget.anchor,
  });
  return result;
}
export function inheritedRegistry(): Registry | undefined {
  const root = process.env[REGISTRY_PATH],
    token = process.env[REGISTRY_TOKEN];
  if (root === undefined && token === undefined) return undefined;
  assert.ok(root && token);
  const result = { root, token };
  checked(result);
  return result;
}
export async function registerIntent(
  registry: Registry,
  directory: string,
  anchor: Readonly<Record<string, unknown>>,
  id: string,
): Promise<Registration> {
  return locked(registry, () => {
    assert.equal(
      fs.existsSync(path.join(registry.root, "sealed.json")),
      false,
      "registry sealed before reservation",
    );
    const owner = read(path.join(registry.root, "owner.json"));
    object(owner);
    if (anchor.mode === "github-job")
      assert.deepEqual(anchor, owner.anchor, "same immutable job anchor");
    const entry = path.join(registry.root, "entries", id);
    fs.mkdirSync(entry);
    durable(path.join(entry, "intent.json"), {
      version: 1,
      id,
      token: registry.token,
      directory,
      controllerPid: process.pid,
      anchorSha256: sha(JSON.stringify(anchor)),
    });
    return { registry, directory: entry, id };
  });
}
export function verifyRegistration(entry: Registration): void {
  checked(entry.registry);
  assert.equal(path.dirname(entry.directory), path.join(entry.registry.root, "entries"));
  assert.equal(path.basename(entry.directory), entry.id);
  assert.equal(fs.realpathSync(entry.directory), entry.directory);
  const intent = read(path.join(entry.directory, "intent.json"));
  object(intent);
  assert.equal(intent.id, entry.id);
  assert.equal(intent.token, entry.registry.token);
}
export async function admitGo(entry: Registration): Promise<void> {
  verifyRegistration(entry);
  await locked(entry.registry, () => {
    assert.equal(
      fs.existsSync(path.join(entry.registry.root, "sealed.json")),
      false,
      "registry sealed before GO",
    );
    assert.equal(
      fs.existsSync(path.join(entry.directory, "abort.json")),
      false,
      "registry aborted before GO",
    );
    durable(path.join(entry.directory, "go.json"), {
      id: entry.id,
      token: entry.registry.token,
      guardianPid: process.pid,
    });
  });
}
export function registryAbort(entry: Registration): string | null {
  const file = path.join(entry.directory, "abort.json");
  if (!fs.existsSync(file)) return null;
  const v = read(file);
  object(v);
  assert.equal(v.id, entry.id);
  assert.equal(v.token, entry.registry.token);
  assert.ok(typeof v.reason === "string");
  return v.reason;
}
export async function sealAndJoin(
  registry: Registry,
  ownId: string,
  hardDeadline: number,
): Promise<{ complete: boolean; errors: string[]; entries: unknown[] }> {
  const errors: string[] = [],
    entries: unknown[] = [];
  try {
    await locked(registry, () =>
      durable(path.join(registry.root, "sealed.json"), {
        version: 1,
        token: registry.token,
        masterGuardianPid: process.pid,
        ownId,
      }),
    );
  } catch (error) {
    errors.push(String(error));
  }
  const until = Math.min(hardDeadline - 1_000, Date.now() + 15_000),
    known = fs.readdirSync(path.join(registry.root, "entries"));
  for (const id of known) {
    if (id === ownId) continue;
    const directory = path.join(registry.root, "entries", id),
      entry = { registry, directory, id };
    try {
      verifyRegistration(entry);
      if (
        !fs.existsSync(path.join(directory, "terminal.json")) &&
        !fs.existsSync(path.join(directory, "abort.json"))
      )
        durable(path.join(directory, "abort.json"), {
          id,
          token: registry.token,
          reason: "prework driver closed; join every owned guardian",
        });
    } catch (error) {
      errors.push(String(error));
    }
  }
  do {
    const current = fs.readdirSync(path.join(registry.root, "entries"));
    if (current.some((id) => !known.includes(id))) {
      errors.push("reservation appeared after sealed snapshot");
      break;
    }
    if (
      known.every(
        (id) =>
          id === ownId || fs.existsSync(path.join(registry.root, "entries", id, "terminal.json")),
      )
    )
      break;
    await delay(10);
  } while (Date.now() < until);
  for (const id of known) {
    if (id === ownId) continue;
    try {
      const directory = path.join(registry.root, "entries", id);
      verifyRegistration({ registry, directory, id });
      const terminal = read(path.join(directory, "terminal.json"));
      object(terminal);
      assert.equal(terminal.id, id);
      assert.equal(terminal.token, registry.token);
      assert.equal(terminal.groupQuiescent, true);
      assert.equal(terminal.rawSealed, true);
      // Intentional host negatives may refuse semantically. This join proves
      // custody only; each real native caller still requires full admission.
      const ready = read(path.join(directory, "ready.json"));
      object(ready);
      assert.equal(ready.version, 1);
      assert.equal(ready.id, id);
      assert.equal(ready.token, registry.token);
      assert.equal(ready.guardianPid, terminal.guardianPid);
      entries.push({ id, terminal });
      const intent = read(path.join(directory, "intent.json"));
      object(intent);
      assert.ok(typeof intent.directory === "string");
      const proof = verifyGuardianCustody(intent.directory, { id, token: registry.token });
      assert.deepEqual(proof.terminal, terminal);
      assert.deepEqual(proof.ready, ready);
      assert.equal(intent.controllerPid, proof.request.controllerPid);
      assert.equal(intent.anchorSha256, sha(JSON.stringify(proof.request.anchor)));
    } catch (error) {
      errors.push(`${id}: ${String(error)}`);
    }
  }
  const result = { complete: errors.length === 0, errors, entries };
  durable(path.join(registry.root, "joined.json"), result);
  return result;
}

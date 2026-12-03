/** Actual Node-only guardian actors. Every intentionally poisoned registry is isolated. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Budget, Lifetime } from "./shipping-budget.ts";
import { captureDirect, assertCaptureComplete } from "./direct-capture.ts";
import { runPrework } from "./prework.ts";
import {
  createRegistry,
  registerIntent,
  inheritedRegistry,
  sealAndJoin,
  REGISTRY_PATH,
  REGISTRY_TOKEN,
} from "./guardian-registry.ts";
import {
  durable,
  read,
  object,
  safeEnvironment,
  GUARDIAN_SAFE_ENV_KEYS,
  type Request,
} from "./guardian-schema.ts";
import { verifyGuardianCustody } from "./verify-guardian-custody.ts";
import { probeOwnedGroup } from "./owned-process-group.ts";
import { observationEnvironment } from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { sha } from "./types.ts";
import { SAFE_ENV_KEYS } from "./invoke.ts";

const self = fileURLToPath(import.meta.url);
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
async function until(test: () => boolean, ms = 5_000): Promise<void> {
  const end = Date.now() + ms;
  while (!test()) {
    assert.ok(Date.now() < end, "Node fixture readiness expired");
    await pause(10);
  }
}
async function childClose(
  child: ReturnType<typeof spawn>,
): Promise<{ status: number | null; signal: NodeJS.Signals | null }> {
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (status, signal) => resolve({ status, signal }));
  });
}
function entries(root: string): string[] {
  return fs.readdirSync(path.join(root, "entries"));
}
function capturePath(root: string, id: string): string {
  const v = read(path.join(root, "entries", id, "intent.json"));
  object(v);
  assert.equal(typeof v.directory, "string");
  return String(v.directory);
}
async function actor(mode: string, directory: string): Promise<void> {
  const registry = inheritedRegistry();
  assert.ok(registry);
  const budget = Budget.control(20_000);
  if (mode === "pending-intent") {
    await registerIntent(
      registry,
      path.join(directory, "never-started"),
      budget.anchor,
      randomUUID(),
    );
    process.kill(process.pid, "SIGKILL");
    return;
  }
  if (mode === "dead-lock-holder") {
    const fd = fs.openSync(path.join(registry.root, "registry.lock"), "wx");
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, token: registry.token }));
    fs.fsyncSync(fd);
    process.kill(process.pid, "SIGKILL");
    return;
  }
  const raw = path.join(directory, "inner-raw");
  fs.mkdirSync(raw, { recursive: true });
  if (mode === "death-before-go" || mode === "sealed-before-go") {
    const id = randomUUID(),
      registration = await registerIntent(registry, raw, budget.anchor, id);
    const req: Request = {
      version: 1,
      id,
      controllerPid: process.pid,
      binary: process.execPath,
      args: [
        "-e",
        `require('node:fs').writeFileSync(${JSON.stringify(path.join(directory, "forbidden-native-marker"))},'launched')`,
      ],
      cwd: process.cwd(),
      directory: raw,
      mode: "direct-native",
      capMs: 5_000,
      graceMs: 100,
      receiptEnv: safeEnvironment(process.env),
      anchor: { ...budget.anchor },
      registration,
      master: false,
    };
    const reqPath = path.join(raw, "guardian-request.json");
    durable(reqPath, req);
    const guardian = spawn(
      process.execPath,
      [fileURLToPath(new URL("./retained-process-guardian.ts", import.meta.url)), reqPath],
      {
        detached: true,
        stdio: ["ignore", "ignore", "ignore", "ipc"],
        env: safeEnvironment(process.env),
      },
    );
    guardian.on("message", (message: unknown) => {
      object(message);
      if (message.type !== "ready") return;
      if (mode === "death-before-go") process.kill(process.pid, "SIGKILL");
      else {
        durable(path.join(registry.root, "sealed.json"), {
          version: 1,
          token: registry.token,
          authority: "isolated control seals before GO",
        });
        guardian.send({ type: "go", id, env: observationEnvironment(1) });
      }
    });
    const outcome = await childClose(guardian);
    durable(path.join(directory, "fixture-guardian-close.json"), outcome);
    return;
  }
  assert.ok(mode === "blocked-controller" || mode === "dead-controller");
  const heartbeat = path.join(directory, "heartbeat.bin"),
    ready = path.join(directory, "native-ready");
  const descendant = `const f=require('node:fs');f.appendFileSync(${JSON.stringify(heartbeat)},'start');process.send('ready');setInterval(()=>f.appendFileSync(${JSON.stringify(heartbeat)},'x'),20)`;
  const payload = `const{spawn}=require('node:child_process');const c=spawn(process.execPath,['-e',${JSON.stringify(descendant)}],{stdio:['ignore','ignore','ignore','ipc']});c.once('message',()=>{require('node:fs').writeFileSync(${JSON.stringify(ready)},'ready');process.stdout.write(Buffer.from([255,0,254]));});setInterval(()=>{},1000)`;
  const owner = new Lifetime(budget, path.join(directory, "inner-lifetime"), true);
  const running = captureDirect({
    binary: process.execPath,
    args: ["-e", payload],
    cwd: process.cwd(),
    env: observationEnvironment(1),
    directory: raw,
    mode: "direct-native",
    owner,
    capMs: 1_000,
    graceMs: 100,
  });
  // Handle rejection even when this deliberately doomed controller cannot resume.
  void running.catch(() => {});
  await until(() => fs.existsSync(ready));
  durable(path.join(directory, "controller-at-native-ready.json"), { pid: process.pid, mode });
  if (mode === "dead-controller") process.kill(process.pid, "SIGKILL");
  else {
    process.on("SIGTERM", () => {});
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
  }
}

async function controls(out: string): Promise<void> {
  assert.deepEqual(
    GUARDIAN_SAFE_ENV_KEYS,
    SAFE_ENV_KEYS,
    "exact original safe receipt key authority",
  );
  assert.equal(fs.existsSync(out), false);
  fs.mkdirSync(out, { recursive: true });
  let actors = 0,
    refusals = 0;
  {
    const directory = path.join(out, "short-lived-residual"),
      owner = new Lifetime(Budget.control(10_000), path.join(directory, "lifetime"));
    const descendant =
      "process.on('SIGTERM',()=>{});process.send('ready');setTimeout(()=>process.exit(0),150)";
    try {
      const run = await captureDirect({
        binary: process.execPath,
        args: [
          "-e",
          `const{spawn}=require('node:child_process');const c=spawn(process.execPath,['-e',${JSON.stringify(descendant)}],{stdio:['ignore',1,2,'ipc']});c.once('message',()=>{c.disconnect();c.unref()})`,
        ],
        cwd: process.cwd(),
        env: observationEnvironment(1),
        directory: path.join(directory, "raw"),
        mode: "direct-native",
        owner,
        capMs: 5_000,
      });
      assert.equal(run.child.status, 0);
      assert.equal(run.residualGroupAfterClose, true);
      assert.equal(run.groupQuiescent, true);
      assert.throws(() => assertCaptureComplete(run));
      durable(path.join(directory, "expected-refusal.json"), {
        firstCloseResidual: true,
        laterQuiescent: true,
        refusalPreserved: true,
        naturalChildExitDelayMs: 150,
        authority: "Node-only causal actor, no timing/performance credit",
      });
      actors++;
      refusals++;
    } finally {
      owner.dispose();
    }
  }
  for (const mode of ["blocked-controller", "dead-controller", "death-before-go"]) {
    const directory = path.join(out, mode),
      owner = new Lifetime(Budget.control(15_000), path.join(directory, "outer-lifetime"));
    let failure: unknown;
    try {
      await runPrework({
        stage: mode,
        command: process.execPath,
        args: [self, "actor", mode, directory],
        capMs: 3_000,
        owner,
        directory: path.join(directory, "outer-raw"),
        env: observationEnvironment(1),
        controlGraceMs: 100,
      });
    } catch (error) {
      failure = error;
      durable(path.join(directory, "expected-refusal.json"), { error: String(error) });
    } finally {
      owner.dispose();
    }
    assert.ok(failure, "forced/dead controller never qualifies");
    refusals++;
    const outer = read(path.join(directory, "outer-raw/terminal.json"));
    object(outer);
    object(outer.joined);
    assert.equal(
      outer.joined.complete,
      true,
      "independent master joins inner guardians despite driver death",
    );
    const roots = fs
      .readdirSync(path.join(directory, "outer-raw"))
      .filter((x) => x.startsWith("owned-launches-"));
    assert.equal(roots.length, 1);
    const root = path.join(directory, "outer-raw", roots[0]!);
    assert.equal(entries(root).length, 2);
    const innerId = entries(root).find((id) => capturePath(root, id).endsWith("inner-raw"));
    assert.ok(innerId);
    const proof = verifyGuardianCustody(capturePath(root, innerId), {
      id: innerId,
      token: String(readToken(root)),
    });
    assert.equal(proof.terminal.refused, true);
    if (mode === "death-before-go") {
      assert.equal(proof.terminal.launched, false);
      assert.equal(proof.capture.pid, null);
      assert.equal(fs.existsSync(path.join(directory, "forbidden-native-marker")), false);
      assert.equal(fs.statSync(path.join(directory, "inner-raw/stdout.bin")).size, 0);
    } else {
      assert.deepEqual(
        fs.readFileSync(path.join(directory, "inner-raw/stdout.bin")),
        Buffer.from([255, 0, 254]),
      );
      assert.ok(proof.capture.pid);
      assert.equal(probeOwnedGroup(proof.capture.pid), false);
      const before = fs.readFileSync(path.join(directory, "heartbeat.bin"));
      await pause(100);
      assert.deepEqual(fs.readFileSync(path.join(directory, "heartbeat.bin")), before);
    }
    actors++;
  }
  for (const mode of ["pending-intent", "dead-lock-holder", "sealed-before-go"]) {
    const directory = path.join(out, mode);
    fs.mkdirSync(directory);
    const registry = createRegistry(directory, Budget.control(15_000));
    const child = spawn(process.execPath, [self, "actor", mode, directory], {
      env: {
        ...observationEnvironment(1),
        [REGISTRY_PATH]: registry.root,
        [REGISTRY_TOKEN]: registry.token,
      },
      stdio: "ignore",
    });
    const outcome = await childClose(child);
    durable(path.join(directory, "controller-close.json"), outcome);
    if (mode === "sealed-before-go") {
      assert.equal(outcome.status, 0);
      const id = entries(registry.root)[0];
      assert.ok(id);
      const proof = verifyGuardianCustody(capturePath(registry.root, id), {
        id,
        token: registry.token,
      });
      assert.equal(proof.terminal.refused, true);
      assert.equal(proof.terminal.launched, false);
      assert.equal(fs.existsSync(path.join(directory, "forbidden-native-marker")), false);
      refusals++;
    } else {
      assert.equal(outcome.signal, "SIGKILL");
      const joined = await sealAndJoin(registry, "isolated-control-master", Date.now() + 1_200);
      assert.equal(joined.complete, false);
      assert.ok(joined.errors.length);
      assert.equal(
        fs.existsSync(
          mode === "dead-lock-holder"
            ? path.join(registry.root, "registry.lock")
            : path.join(registry.root, "entries", entries(registry.root)[0]!, "intent.json"),
        ),
        true,
        "unknown ownership evidence retained",
      );
      refusals++;
    }
    actors++;
  }
  const directory = path.join(out, "retained-seals"),
    budget = Budget.control(20_000),
    registry = createRegistry(directory, budget),
    owner = new Lifetime(budget, path.join(directory, "lifetime"));
  const raw = path.join(directory, "raw");
  try {
    const env = { ...observationEnvironment(1), GH_TOKEN: "guardian-control-not-a-real-token" };
    const run = await captureDirect({
      binary: process.execPath,
      args: ["-e", "process.stdout.write(Buffer.from([255,0]));process.exit(7)"],
      cwd: process.cwd(),
      env,
      directory: raw,
      mode: "direct-native",
      owner,
      capMs: 5_000,
      registry,
    });
    assertCaptureComplete(run);
    assert.equal(run.child.status, 7);
    assert.deepEqual(run.stdout, Buffer.from([255, 0]));
    const req = read(path.join(raw, "guardian-request.json"));
    object(req);
    assert.equal(JSON.stringify(req).includes(env.GH_TOKEN), false);
    const id = entries(registry.root)[0];
    assert.ok(id);
    const variants: Array<{
      name: string;
      file: string;
      resealCapture?: boolean;
      mutate(bytes: Buffer): Buffer;
    }> = [
      {
        name: "resealed-supervisor-argv",
        file: "capture.json",
        resealCapture: true,
        mutate(bytes) {
          const value: unknown = JSON.parse(bytes.toString());
          object(value);
          object(value.supervisor);
          value.supervisor.executable = "/not-approved-supervisor";
          value.supervisor.args = ["unapproved"];
          return Buffer.from(JSON.stringify(value));
        },
      },
      {
        name: "resealed-native-status",
        file: "capture.json",
        resealCapture: true,
        mutate(bytes) {
          const value: unknown = JSON.parse(bytes.toString());
          object(value);
          object(value.child);
          value.child.status = 0;
          return Buffer.from(JSON.stringify(value));
        },
      },
      {
        name: "resealed-payload-clock",
        file: "capture.json",
        resealCapture: true,
        mutate(bytes) {
          const value: unknown = JSON.parse(bytes.toString());
          object(value);
          assert.equal(typeof value.nanos, "number");
          value.nanos = Number(value.nanos) + 12345;
          return Buffer.from(JSON.stringify(value));
        },
      },
      {
        name: "resealed-cap-over-request",
        file: "capture.json",
        resealCapture: true,
        mutate(bytes) {
          const value: unknown = JSON.parse(bytes.toString());
          object(value);
          object(value.supervisor);
          value.supervisor.timeoutMs = Number(req.capMs) + 1;
          return Buffer.from(JSON.stringify(value));
        },
      },
      {
        name: "recorded-remaining-cap-clamp",
        file: "started.json",
        mutate(bytes) {
          const value: unknown = JSON.parse(bytes.toString());
          object(value);
          object(value.capSelection);
          value.capSelection.observedNowMs = Number(value.capSelection.workDeadlineMs) - 1;
          return Buffer.from(JSON.stringify(value));
        },
      },
      {
        name: "immutable-close-clock",
        file: "direct-close.json",
        mutate(bytes) {
          const value: unknown = JSON.parse(bytes.toString());
          object(value);
          value.nanos = Number(value.nanos) + 12345;
          return Buffer.from(JSON.stringify(value));
        },
      },
      {
        name: "native-outcome-context",
        file: "native-outcome.json",
        mutate(bytes) {
          const value: unknown = JSON.parse(bytes.toString());
          object(value);
          object(value.child);
          value.child.status = 0;
          return Buffer.from(JSON.stringify(value));
        },
      },
      {
        name: "ready-token",
        file: "ready.json",
        mutate(bytes) {
          const value: unknown = JSON.parse(bytes.toString());
          object(value);
          value.token = "wrong";
          return Buffer.from(JSON.stringify(value));
        },
      },
      {
        name: "terminal-id",
        file: "terminal.json",
        mutate(bytes) {
          const value: unknown = JSON.parse(bytes.toString());
          object(value);
          value.id = "wrong";
          return Buffer.from(JSON.stringify(value));
        },
      },
      {
        name: "terminal-raw-length",
        file: "terminal.json",
        mutate(bytes) {
          const value: unknown = JSON.parse(bytes.toString());
          object(value);
          object(value.streams);
          object(value.streams.stdout);
          value.streams.stdout.bytes = 3;
          return Buffer.from(JSON.stringify(value));
        },
      },
      {
        name: "capture-hash",
        file: "capture.json",
        mutate(bytes) {
          return Buffer.concat([bytes, Buffer.from("\n")]);
        },
      },
      {
        name: "raw-bytes",
        file: "stdout.bin",
        mutate(bytes) {
          return Buffer.concat([bytes, Buffer.from([1])]);
        },
      },
    ];
    for (const variant of variants) {
      const file = path.join(raw, variant.file),
        original = fs.readFileSync(file),
        changed = variant.mutate(original),
        attempt = path.join(directory, "mutants", variant.name);
      fs.mkdirSync(attempt, { recursive: true });
      fs.writeFileSync(path.join(attempt, "original.bin"), original);
      fs.writeFileSync(path.join(attempt, "changed.bin"), changed);
      fs.writeFileSync(file, changed);
      const terminalPath = path.join(raw, "terminal.json"),
        originalTerminal = fs.readFileSync(terminalPath);
      if (variant.resealCapture) {
        const terminal: unknown = JSON.parse(originalTerminal.toString());
        object(terminal);
        terminal.captureSha256 = sha(changed);
        const resealed = Buffer.from(JSON.stringify(terminal));
        fs.writeFileSync(path.join(attempt, "original-terminal.bin"), originalTerminal);
        fs.writeFileSync(path.join(attempt, "resealed-terminal.bin"), resealed);
        fs.writeFileSync(terminalPath, resealed);
      }
      try {
        assert.throws(() => verifyGuardianCustody(raw, { id, token: registry.token }));
        durable(path.join(attempt, "refusal.json"), {
          refused: true,
          originalSha256: sha(original),
          changedSha256: sha(changed),
        });
        refusals++;
      } finally {
        fs.writeFileSync(file, original);
        if (variant.resealCapture) fs.writeFileSync(terminalPath, originalTerminal);
      }
    }
    // Typed metadata scope contrast only: later capture failure must not be
    // rewritten into the independently recorded native close-time error.
    const contrast = path.join(directory, "post-close-error-custody-scope");
    fs.mkdirSync(contrast);
    const preserved = new Map(
      ["capture.json", "native-outcome.json", "terminal.json"].map((name) => [
        name,
        fs.readFileSync(path.join(raw, name)),
      ]),
    );
    try {
      const capture: unknown = JSON.parse(preserved.get("capture.json")!.toString());
      object(capture);
      object(capture.child);
      capture.child.error = "controlled later capture failure";
      const outcome: unknown = JSON.parse(preserved.get("native-outcome.json")!.toString());
      object(outcome);
      outcome.child = capture.child;
      const terminal: unknown = JSON.parse(preserved.get("terminal.json")!.toString());
      object(terminal);
      terminal.refused = true;
      const changed = Buffer.from(JSON.stringify(capture));
      terminal.captureSha256 = sha(changed);
      fs.writeFileSync(path.join(raw, "capture.json"), changed);
      fs.writeFileSync(path.join(raw, "native-outcome.json"), JSON.stringify(outcome));
      fs.writeFileSync(path.join(raw, "terminal.json"), JSON.stringify(terminal));
      const proof = verifyGuardianCustody(raw, { id, token: registry.token });
      assert.equal(proof.terminal.refused, true);
      assert.equal(proof.capture.child.error, "controlled later capture failure");
      const directClose = read(path.join(raw, "direct-close.json"));
      object(directClose);
      object(directClose.child);
      assert.equal(directClose.child.error, null);
      for (const [name, original] of preserved) {
        fs.writeFileSync(path.join(contrast, "original-" + name), original);
        fs.copyFileSync(path.join(raw, name), path.join(contrast, "changed-" + name));
      }
      durable(path.join(contrast, "scope.json"), {
        custodyOnly: true,
        semanticRefusal: true,
        syntheticMetadataContrast: true,
        newNativeActors: 0,
        authority: "scope test only; original runtime failure is not invented",
      });
    } finally {
      for (const [name, bytes] of preserved) fs.writeFileSync(path.join(raw, name), bytes);
    }
    fs.appendFileSync(path.join(raw, "stdout.bin"), Buffer.from([1]));
    const joined = await sealAndJoin(registry, "isolated-control-master", budget.hardDeadlineMs);
    assert.equal(joined.complete, false);
    assert.equal(fs.existsSync(path.join(raw, "stdout.bin")), true);
    refusals++;
    actors++;
  } finally {
    owner.dispose();
  }
  const summary = {
    actualNodeActors: actors,
    expectedRefusals: refusals,
    allOriginalRawRetained: true,
    unknownRegistriesIsolated: true,
    productionCalls: 0,
    productInvocations: 0,
    rustBuilds: 0,
  };
  durable(path.join(out, "complete.json"), summary);
  console.log(JSON.stringify(summary));
}
function readToken(root: string): string {
  const value = read(path.join(root, "owner.json"));
  object(value);
  assert.equal(typeof value.token, "string");
  return String(value.token);
}
if (process.argv[2] === "actor") {
  const [mode, directory] = process.argv.slice(3);
  assert.ok(mode && directory);
  await actor(mode, directory);
} else if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url)
  await controls(path.resolve(process.argv[2] ?? "evidence/guardian-controls/full"));

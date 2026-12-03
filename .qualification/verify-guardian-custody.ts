/** Verify retained raw seals independently even when the original controller died. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { object, request, safeEnvironment, CLOCK } from "./guardian-schema.ts";
import { captureRecord } from "./guardian-result.ts";
import { sha } from "./types.ts";
import { probeOwnedGroup } from "./owned-process-group.ts";
function retained(directory: string, name: string): Buffer {
  assert.equal(path.basename(name), name);
  const file = path.join(directory, name),
    before = fs.lstatSync(file);
  assert.ok(before.isFile() && !before.isSymbolicLink());
  assert.ok(before.size <= 128 * 1024 * 1024);
  assert.equal(fs.realpathSync(file), path.join(fs.realpathSync(directory), name));
  const bytes = fs.readFileSync(file),
    after = fs.lstatSync(file);
  assert.deepEqual(
    [after.dev, after.ino, after.size, after.mtimeMs, after.ctimeMs],
    [before.dev, before.ino, before.size, before.mtimeMs, before.ctimeMs],
  );
  return bytes;
}
export function verifyGuardianCustody(
  directory: string,
  expected: { id: string; token: string | null; guardianPid?: number },
) {
  const parse = (name: string): unknown =>
    JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(retained(directory, name)));
  const req = parse("guardian-request.json");
  request(req);
  assert.equal(req.id, expected.id);
  assert.equal(path.resolve(req.directory), path.resolve(directory));
  assert.equal(req.registration?.registry.token ?? null, expected.token);
  if (req.registration) {
    assert.equal(req.registration.id, expected.id);
    assert.equal(
      req.registration.directory,
      path.join(req.registration.registry.root, "entries", expected.id),
    );
  }
  const ready = parse("ready.json"),
    terminal = parse("terminal.json");
  object(ready);
  object(terminal);
  for (const value of [ready, terminal]) {
    assert.equal(value.version, 1);
    assert.equal(value.id, expected.id);
    assert.equal(value.token, expected.token);
    assert.equal(value.controllerPid, req.controllerPid);
    assert.deepEqual(value.clock, CLOCK);
    assert.ok(Number.isSafeInteger(value.guardianPid) && Number(value.guardianPid) > 1);
    if (expected.guardianPid !== undefined) assert.equal(value.guardianPid, expected.guardianPid);
  }
  assert.equal(ready.guardianPid, terminal.guardianPid);
  assert.equal(ready.requestSha256, sha(retained(directory, "guardian-request.json")));
  assert.equal(typeof terminal.refused, "boolean");
  assert.equal(typeof terminal.launched, "boolean");
  assert.equal(terminal.groupQuiescent, true);
  assert.equal(terminal.rawSealed, true);
  if (req.master) {
    object(terminal.joined);
    assert.equal(
      terminal.joined.complete,
      true,
      "a nested master must have joined all of its registered owners",
    );
  }
  object(terminal.streams);
  const captureBytes = retained(directory, "capture.json");
  assert.equal(terminal.captureSha256, sha(captureBytes));
  const capture: unknown = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(captureBytes),
  );
  captureRecord(capture);
  assert.equal(capture.groupQuiescent, true);
  assert.equal(capture.pid, terminal.payloadPid);
  assert.deepEqual(capture.command, {
    executable: req.binary,
    args: req.args,
    cwd: req.cwd,
    env: req.receiptEnv,
  });
  assert.deepEqual(safeEnvironment(capture.command.env), capture.command.env);
  if (capture.pid !== null)
    assert.equal(
      probeOwnedGroup(capture.pid),
      false,
      "retained exact owned native PGID must remain quiescent",
    );
  for (const name of ["stdout", "stderr"]) {
    const bytes = retained(directory, name + ".bin");
    const row: unknown = terminal.streams[name];
    object(row);
    assert.deepEqual(row, {
      path: path.join(req.directory, name + ".bin"),
      bytes: bytes.length,
      sha256: sha(bytes),
    });
    assert.equal(name === "stdout" ? capture.stdoutSha256 : capture.stderrSha256, sha(bytes));
  }
  if (terminal.launched) {
    const spawn = parse("payload-spawn.json");
    object(spawn);
    assert.equal(spawn.id, req.id);
    assert.equal(spawn.guardianPid, terminal.guardianPid);
    assert.equal(spawn.pid, capture.pid);
    assert.equal(spawn.processGroupId, capture.pid);
    assert.equal(spawn.dedicated, true);
    const started = parse("started.json");
    object(started);
    assert.equal(started.controllerPid, terminal.guardianPid);
    assert.deepEqual(started.command, capture.command);
    assert.equal(started.startedAt, capture.startedAt);
    assert.ok(started.phase === "before-spawn" || started.phase === "spawned");
    assert.equal(started.pid, started.phase === "spawned" ? capture.pid : null);
    const capWitness = parse("cap-selection.json");
    object(capWitness);
    assert.equal(capWitness.controllerPid, terminal.guardianPid);
    assert.deepEqual(capWitness.command, capture.command);
    assert.deepEqual(capWitness.capSelection, started.capSelection);
    assert.equal(
      capWitness.authority,
      "pre-spawn original min(existing cap, observed remaining work) selection; outside native clock",
    );
    object(started.capSelection);
    const selection = started.capSelection;
    for (const key of ["requestedCapMs", "observedNowMs", "workDeadlineMs"])
      assert.ok(typeof selection[key] === "number" && Number.isSafeInteger(selection[key]));
    assert.equal(selection.requestedCapMs, req.capMs);
    assert.equal(selection.workDeadlineMs, req.anchor.workDeadlineMs);
    assert.equal(started.workDeadlineMs, selection.workDeadlineMs);
    assert.ok(typeof req.anchor.initialWallMs === "number");
    assert.ok(Number(selection.observedNowMs) >= req.anchor.initialWallMs);
    const selectedCap = Math.min(
      req.capMs,
      Number(selection.workDeadlineMs) - Number(selection.observedNowMs),
    );
    assert.ok(selectedCap > 0 && selectedCap <= req.capMs);
    assert.equal(started.capMs, selectedCap);
    const expectedSupervisor =
      req.mode === "original-gnu"
        ? {
            executable: "/usr/bin/time",
            args: [
              "-f",
              "%M",
              "-o",
              path.join(req.directory, "gnu-time.txt"),
              "/usr/bin/timeout",
              "--foreground",
              "--signal=TERM",
              "--kill-after=2s",
              "120s",
              req.binary,
              ...req.args,
            ],
            timeoutMs: selectedCap,
            totalOwnedProcessGroup: true,
          }
        : {
            executable: req.binary,
            args: req.args,
            timeoutMs: selectedCap,
            totalOwnedProcessGroup: true,
          };
    assert.deepEqual(started.supervisor, expectedSupervisor);
    assert.deepEqual(capWitness.supervisor, expectedSupervisor);
    assert.deepEqual(capture.supervisor, expectedSupervisor);
    if (capture.closed) {
      // First-close native observations are immutable, even when later capture
      // or cleanup fails. Do not infer the native error from a later failure.
      const close = parse("direct-close.json");
      object(close);
      object(close.child);
      assert.equal(close.pid, capture.pid);
      assert.equal(close.closed, true);
      assert.equal(close.child.status, capture.child.status);
      assert.equal(close.child.signal, capture.child.signal);
      assert.ok(close.child.error === null || typeof close.child.error === "string");
      assert.equal(close.nanos, capture.nanos);
      assert.equal(close.residualGroupAfterClose, capture.residualGroupAfterClose);
      assert.deepEqual(close.clock, CLOCK);
    } else
      assert.equal(
        terminal.refused,
        true,
        "missing direct close has custody only, never positive admission",
      );
    assert.deepEqual(parse("native-outcome.json"), {
      child: capture.child,
      closed: capture.closed,
      forced: capture.forced,
      cleanupErrors: capture.cleanupErrors,
      groupQuiescent: capture.groupQuiescent,
      authority:
        req.mode === "original-gnu"
          ? "GNU-time/foreground-timeout launcher outcome; native signal not reconstructed"
          : "actual directly spawned native child outcome",
    });
  } else {
    assert.equal(capture.pid, null);
    assert.equal(capture.closed, false);
    assert.notEqual(terminal.refused, false);
    assert.equal(capture.nanos, 0);
    assert.deepEqual(capture.supervisor, {
      executable: req.binary,
      args: req.args,
      timeoutMs: req.capMs,
      totalOwnedProcessGroup: true,
    });
    assert.deepEqual(parse("native-outcome.json"), {
      child: capture.child,
      closed: false,
      forced: capture.forced,
      cleanupErrors: capture.cleanupErrors,
      groupQuiescent: capture.groupQuiescent,
      authority: "GO not admitted; no native process launched",
    });
  }
  return { request: req, ready, terminal, capture };
}

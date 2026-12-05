import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { begin, durable, finish } from "./commands.mjs";
import { liveTopology, stableTopology, waitForRecordedExit } from "./processes.mjs";
import { sha } from "./common.mjs";

export function counterArgs(cli, directory) {
  return [
    "-c", "0-7", "/usr/bin/valgrind",
    "--tool=callgrind", "--trace-children=yes",
    "--cache-sim=no", "--branch-sim=no",
    "--instr-atstart=yes", "--collect-atstart=yes",
    "--dump-instr=yes", "--dump-line=yes", "--collect-jumps=yes",
    "--separate-callers=2", "--separate-threads=yes", "--error-exitcode=97",
    "--callgrind-out-file=" + path.join(directory, "callgrind.out.%p"),
    "--log-file=" + path.join(directory, "valgrind.log.%p"),
    cli, "lsp", "--stdio",
  ];
}
export async function replay({ directory, label, cli, native, backendSha, originalRoot, workspace, env, frozen, LspWire, inventory, save }) {
  const input = frozen.inputs(originalRoot).find((row) => row.name === "art");
  assert(input);
  const schedule = frozen.plans(input);
  assert.equal(schedule.length, 8);
  assert.equal(frozen.WARMUP, 32);
  assert.equal(frozen.SAMPLES, 512);
  const uri = (await import("node:url")).pathToFileURL(workspace).href;
  const args = counterArgs(cli.path, directory);
  const begun = begin(directory, "guest-" + label, "/usr/bin/taskset", args, {
    cwd: originalRoot, env, timeout: 25 * 60_000,
  });
  const row = {
    label, state: "starting", requests_completed: 0, expected_reference_replies: 544,
    cli, native, environment: env, command: ["/usr/bin/taskset", ...args],
    whole_process_scope: true, latency_qualification: false,
  };
  save(row);
  let wire, deadline, inventoryTimer, before;
  let failure;
  function stream(fd, bytes) {
    fs.writeSync(fd, bytes);
    fs.fsyncSync(fd);
  }
  function checkpointAll(seal = false) {
    const rows = inventory.all(seal);
    if (rows.some((row) => row.state !== "verified"))
      throw new Error("a reached raw stream checkpoint refused; partial data retained");
    return rows;
  }
  try {
    checkpointAll();
    wire = new LspWire("/usr/bin/taskset", args, originalRoot, env);
    durable(directory, { event: "spawned", label: begun.row.label, pid: wire.child.pid, argv: args });
    const client = fs.openSync(path.join(directory, "client.wire"), "wx");
    const send = wire.send.bind(wire);
    wire.send = (message) => {
      // Durable exact frame precedes send; a kill never invents a delivered reply.
      const body = Buffer.from(JSON.stringify(message));
      stream(client, Buffer.concat([Buffer.from("Content-Length: " + body.length + "\r\n\r\n"), body]));
      inventory.checkpoint("client.wire");
      send(message);
    };
    row.client_fd = client;
    inventory.checkpoint("client.wire");
    const retain = (fd, name, bytes) => {
      try { stream(fd, bytes); inventory.checkpoint(name); }
      catch (error) { wire.fail(error); wire.child.kill(); }
    };
    wire.child.stdout.on("data", (bytes) => retain(begun.stdout, begun.row.stdout, bytes));
    wire.child.stderr.on("data", (bytes) => retain(begun.stderr, begun.row.stderr, bytes));
    // Filesystem discovery only: no memory/CPU/timing sample or request wait.
    inventoryTimer = setInterval(() => {
      try { checkpointAll(); }
      catch (error) { row.reached_inventory_error = String(error.stack ?? error); wire.fail(error); wire.child.kill(); }
    }, 1000);
    deadline = setTimeout(() => {
      row.session_deadline_reached = true;
      wire.fail(new Error("counter session exceeded its 25-minute outer cap"));
      wire.child.kill();
    }, 25 * 60_000);
    const initialized = await wire.request("initialize", {
      processId: process.pid, rootUri: uri, capabilities: {},
      initializationOptions: { editor: true, lint: false, typecheck: true },
      workspaceFolders: [{ uri, name: "warm-source-revision" }],
    });
    assert.equal(initialized.error, undefined);
    assert(initialized.result && typeof initialized.result === "object" && "capabilities" in initialized.result);
    wire.notify("initialized", {});
    for (const owner of ["Foreign", "Warm"]) wire.notify("textDocument/didOpen", {
      textDocument: {
        uri: uri + "/" + owner + "." + input.extension,
        languageId: input.languageId, version: 1, text: input.source.toString("utf8"),
      },
    });
    // Original wait and 30-second deadline, with no added diagnostic wait.
    await wire.waitFor((message) => message.method === "textDocument/publishDiagnostics"
      && message.params?.uri === uri + "/Warm." + input.extension && message.params?.version === 1);
    for (let index = 0; index < frozen.WARMUP + frozen.SAMPLES; index++) {
      if (index === frozen.WARMUP) {
        before = liveTopology(wire.child.pid, cli, native, backendSha);
        row.processes_before = before;
        save(row);
      }
      const plan = schedule[index % schedule.length];
      const reply = await wire.request("textDocument/references", {
        textDocument: { uri: uri + "/" + plan.owner + "." + input.extension },
        position: plan.position, context: { includeDeclaration: plan.includeDeclaration },
      });
      assert.deepEqual(reply, { jsonrpc: "2.0", id: index + 2, result: frozen.expected(input, plan, uri) });
      row.requests_completed++;
      save(row);
    }
    row.processes_after = liveTopology(wire.child.pid, cli, native, backendSha);
    stableTopology(before, row.processes_after);
    await wire.finish();
    frozen.verifyWire(Buffer.concat(wire.clientChunks), Buffer.concat(wire.serverChunks), input, uri);
    const referenceFirst = wire.messages.findIndex((message) => message.id === 2 && !Object.hasOwn(message, "method"));
    for (const owner of ["Foreign", "Warm"]) {
      const observed = wire.messages.findIndex((message) => message.method === "textDocument/publishDiagnostics"
        && message.params?.uri === uri + "/" + owner + "." + input.extension && message.params?.version === 1);
      assert(observed >= 0 && observed < referenceFirst);
    }
    assert.equal(row.requests_completed, 544);
    assert(fs.readFileSync(path.join(directory, "client.wire")).equals(Buffer.concat(wire.clientChunks)));
    assert(fs.readFileSync(path.join(directory, begun.row.stdout)).equals(Buffer.concat(wire.serverChunks)));
    assert(fs.readFileSync(path.join(directory, begun.row.stderr)).equals(Buffer.concat(wire.stderrChunks)));
    row.wire_complete = true;
    row.cli_exit_status = wire.exitStatus;
    row.native_exit_status = "not independently exposed by the unchanged CLI";
    row.client_sha256 = sha(Buffer.concat(wire.clientChunks));
    row.server_sha256 = sha(Buffer.concat(wire.serverChunks));
    await waitForRecordedExit(row.processes_after.find((process) => process.pid !== wire.child.pid));
    row.native_termination_verified = true;
  } catch (error) {
    failure = error;
    row.error = String(error.stack ?? error);
  } finally {
    clearTimeout(deadline);
    clearInterval(inventoryTimer);
    if (wire && !row.wire_complete) {
      try { await wire.stop(); }
      catch (error) { row.cleanup_error = String(error.stack ?? error); }
    }
    try {
      if (wire) {
        row.process_error = wire.processError;
        row.cli_exit_status = wire.exitStatus;
        row.cli_signal = wire.signal;
        row.command_receipt = finish(directory, begun, { status: wire.exitStatus, signal: wire.signal, error: failure?.message ?? null });
      } else row.command_receipt = finish(directory, begun, { error: failure?.message ?? "spawn not reached" });
    } catch (error) { row.command_receipt_error = String(error.stack ?? error); }
    if (row.client_fd !== undefined) {
      try { fs.closeSync(row.client_fd); } catch (error) { row.client_close_error = String(error); }
      delete row.client_fd;
    }
    try {
      row.reached_final_checkpoint = checkpointAll(Boolean(row.wire_complete && row.native_termination_verified && !row.error));
      row.reached_checkpoint_complete = true;
    } catch (error) { row.reached_inventory_error = String(error.stack ?? error); }
    row.state = row.wire_complete && !row.cleanup_error ? "complete-wire; counters not yet validated" : "failed; partial evidence retained";
    save(row);
  }
  return row;
}

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { selectSourceBaseline } from "../../tools/ci/workflows/06-native-target-discovery/scripts/source-baseline.ts";

function fixture(t: TestContext) {
  const root = mkdtempSync(path.join(os.tmpdir(), "vize-native-baseline-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (args: readonly string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "core.autocrlf=false",
        "-c",
        `core.hooksPath=${path.join(root, "no-hooks")}`,
        "-c",
        "user.name=Vize Fixture",
        "-c",
        "user.email=fixture@vize.invalid",
        "-c",
        "commit.gpgSign=false",
        ...args,
      ],
      { cwd: root, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] },
    ).trim();
  const write = (file: string, bytes: string) => {
    const name = path.join(root, file);
    mkdirSync(path.dirname(name), { recursive: true });
    writeFileSync(name, bytes);
  };
  const commit = (message: string) => {
    git(["add", "."]);
    git(["commit", "--quiet", "-m", message]);
    return git(["rev-parse", "HEAD"]);
  };
  git(["init", "--quiet"]);
  write("crates/producer.rs", "original normal producer\n");
  const eventBase = commit("fixture: event base");
  git(["checkout", "--quiet", "-b", "candidate"]);
  write("npm/cli/src/native/inventory.ts", "owned discovery feature\n");
  const head = commit("fixture: candidate feature");
  git(["checkout", "--quiet", "-b", "advanced-base", eventBase]);
  write("crates/producer.rs", "incoming main producer update\n");
  const base = commit("fixture: incoming main update");
  git(["merge", "--quiet", "--no-ff", "candidate", "-m", "fixture: actual PR merge"]);
  const source = git(["rev-parse", "HEAD"]);
  git(["update-ref", "refs/remotes/pull/14003/merge", source]);
  const identity = {
    eventName: "pull_request",
    eventSource: source,
    eventRef: "refs/pull/14003/merge",
    requestedBase: eventBase,
    event: {
      number: 14003,
      pull_request: { number: 14003, base: { sha: eventBase }, head: { sha: head } },
    },
  };
  return { git, source, base, head, eventBase, identity };
}

void test("a stale event base selects the exact authenticated first parent and preserves the producer guard", (t) => {
  const f = fixture(t);
  const selected = selectSourceBaseline(f.source, f.identity, f.git);
  assert.deepEqual(selected, {
    authority: "pull-request-merge-parents",
    source: f.source,
    eventBase: f.eventBase,
    actualBase: f.base,
    eventHead: f.head,
    eventRef: "refs/pull/14003/merge",
    pullRequest: 14003,
  });
  const protectedPaths = [
    "Cargo.toml",
    "Cargo.lock",
    "crates",
    "npm/native",
    "npm/cli/package.json",
    "npm/cli/bin",
  ];
  assert.throws(() => f.git(["diff", "--exit-code", f.eventBase, "HEAD", "--", ...protectedPaths]));
  assert.equal(
    f.git(["diff", "--exit-code", selected.actualBase, "HEAD", "--", ...protectedPaths]),
    "",
  );
  const currentEvent = structuredClone(f.identity);
  currentEvent.requestedBase = f.base;
  currentEvent.event.pull_request.base.sha = f.base;
  assert.equal(selectSourceBaseline(f.source, currentEvent, f.git).actualBase, f.base);
});

void test("missing and inconsistent event/source/ref/number/head authority fails closed", (t) => {
  const f = fixture(t);
  const fields = ["eventName", "eventSource", "eventRef", "requestedBase", "event"] as const;
  for (const field of fields) {
    const identity = { ...f.identity };
    Reflect.deleteProperty(identity, field);
    assert.throws(() => selectSourceBaseline(f.source, identity, f.git), field);
  }
  for (const eventRef of [
    "refs/heads/main",
    "refs/pull/14004/merge",
    "refs/pull/14003/head",
    "refs/pull/014003/merge",
  ])
    assert.throws(() => selectSourceBaseline(f.source, { ...f.identity, eventRef }, f.git));
  assert.throws(() =>
    selectSourceBaseline(f.source, { ...f.identity, eventSource: f.head }, f.git),
  );
  assert.throws(() => selectSourceBaseline(f.head, { ...f.identity, eventSource: f.head }, f.git));
  for (const event of [
    {},
    { number: 14003 },
    { ...f.identity.event, number: "14003" },
    { ...f.identity.event, number: 14004 },
    { ...f.identity.event, pull_request: { ...f.identity.event.pull_request, number: undefined } },
    { ...f.identity.event, pull_request: { ...f.identity.event.pull_request, head: {} } },
    {
      ...f.identity.event,
      pull_request: { ...f.identity.event.pull_request, head: { sha: f.base } },
    },
    {
      ...f.identity.event,
      pull_request: { ...f.identity.event.pull_request, base: { sha: f.base } },
    },
  ])
    assert.throws(() => selectSourceBaseline(f.source, { ...f.identity, event }, f.git));
  f.git(["update-ref", "refs/remotes/pull/14003/merge", f.head]);
  assert.throws(() => selectSourceBaseline(f.source, f.identity, f.git));
  f.git(["update-ref", "-d", "refs/remotes/pull/14003/merge"]);
  assert.throws(() => selectSourceBaseline(f.source, f.identity, f.git));
});

void test("single, three-parent and reversed-parent commits cannot impersonate an event merge", (t) => {
  const f = fixture(t);
  const tree = f.git(["rev-parse", `${f.source}^{tree}`]);
  for (const parents of [[f.base], [f.base, f.head, f.eventBase], [f.head, f.base]]) {
    const source = f.git([
      "commit-tree",
      tree,
      ...parents.flatMap((sha) => ["-p", sha]),
      "-m",
      "fixture: invalid merge authority",
    ]);
    f.git(["checkout", "--quiet", "--detach", source]);
    f.git(["update-ref", "refs/remotes/pull/14003/merge", source]);
    assert.throws(() =>
      selectSourceBaseline(source, { ...f.identity, eventSource: source }, f.git),
    );
  }
});

void test("an unrelated or descendant event base cannot replace the verified first parent", (t) => {
  const f = fixture(t);
  for (const eventBase of [f.head, f.source]) {
    const identity = structuredClone(f.identity);
    identity.requestedBase = eventBase;
    identity.event.pull_request.base.sha = eventBase;
    assert.throws(() => selectSourceBaseline(f.source, identity, f.git));
  }
});

void test("dispatch retains its explicit SHA and never falls back from incomplete PR authority", () => {
  const source = "a".repeat(40),
    base = "b".repeat(40);
  const git = () => {
    throw new Error("dispatch must not infer a different baseline");
  };
  const selected = selectSourceBaseline(
    source,
    { eventName: "workflow_dispatch", requestedBase: base },
    git,
  );
  assert.equal(selected.actualBase, base);
  assert.equal(selected.authority, "explicit-dispatch");
  assert.throws(() =>
    selectSourceBaseline(source, { eventName: "pull_request", requestedBase: base }, git),
  );
  assert.throws(() =>
    selectSourceBaseline(source, { eventName: "push", requestedBase: base }, git),
  );
  assert.throws(() =>
    selectSourceBaseline(source, { eventName: "workflow_dispatch", requestedBase: "main" }, git),
  );
});

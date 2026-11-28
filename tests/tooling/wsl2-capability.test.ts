import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  parseMount,
  parseProcStat,
  parseSmaps,
  decodeCommandBytes,
  requireCustody,
  requireDistro2,
  requireKernel,
  requireMounts,
  requireOwnedGroup,
  requireProcessIdentity,
  requireRoundTrip,
} from "../../tools/benchmarks/scripts/wsl2-capability-contract.ts";

const ext4 = { target: "/", source: "/dev/sdc", fstype: "ext4", options: "rw,relatime" };
const windows = {
  target: "/mnt/d",
  source: "D:\\",
  fstype: "9p",
  options: "rw,aname=drvfs;path=D:\\;uid=0",
};

test("an unsupported host retains an unqualified artifact with no measurements", () => {
  const out = mkdtempSync(join(tmpdir(), "vize-wsl2-refusal-"));
  try {
    const driver = fileURLToPath(
      new URL("../../tools/benchmarks/scripts/wsl2-capability.ts", import.meta.url),
    );
    const mode = process.platform === "win32" ? "linux" : "windows";
    const result = spawnSync(
      process.execPath,
      [driver, mode, out, "a".repeat(64), "D", join(out, "argument path with spaces")],
      {
        encoding: "utf8",
      },
    );
    assert.equal(result.status, 1);
    const receipt = JSON.parse(readFileSync(join(out, "status.json"), "utf8")) as {
      status: string;
      performanceAcceptance: string;
      measurements: unknown[];
      reason: string;
    };
    assert.equal(receipt.status, "UNQUALIFIED");
    assert.equal(receipt.performanceAcceptance, "HOLD");
    assert.deepEqual(receipt.measurements, []);
    assert.ok(receipt.reason.length > 0);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("WSL2 requires the selected distro version and the running WSL2 kernel", () => {
  requireDistro2("  NAME STATE VERSION\r\n* Ubuntu-24.04 Running 2\r\n");
  requireDistro2("* Ubuntu-24.04 Running 2\r\n".split("").join("\0"));
  requireKernel("6.6.87.2-microsoft-standard-WSL2", "Ubuntu-24.04");
  for (const list of [
    "Ubuntu-24.04 Running 1",
    "Other Running 2",
    "Ubuntu-24.04-test Running 2",
    "Ubuntu-24.04 Running",
  ])
    assert.throws(() => requireDistro2(list));
  assert.throws(() => requireKernel("4.4.0-Microsoft", "Ubuntu-24.04"));
  assert.throws(() => requireKernel("6.8.0-generic", "Ubuntu-24.04"));
  assert.throws(() => requireKernel("6.6-microsoft-standard-WSL2", "Other"));
});

test("mount labels cannot substitute for ext4 and the measured Windows drive", () => {
  requireMounts(ext4, windows, "D");
  requireMounts(ext4, { ...windows, fstype: "drvfs" }, "d");
  for (const wrong of [
    ext4,
    { ...windows, fstype: "tmpfs" },
    { ...windows, options: "rw,aname=other" },
    { ...windows, target: "/" },
  ])
    assert.throws(() => requireMounts(ext4, wrong, "D"));
  assert.throws(() => requireMounts({ ...ext4, fstype: "overlay" }, windows, "D"));
  assert.throws(() => requireMounts(ext4, windows, "C"));
});

test("findmnt must produce one complete mount record", () => {
  assert.deepEqual(parseMount(JSON.stringify({ filesystems: [windows] })), windows);
  for (const rows of [[], [windows, ext4], [{ ...windows, fstype: null }], [{ target: "/mnt/d" }]])
    assert.throws(() => parseMount(JSON.stringify({ filesystems: rows })));
});

test("PSS capability refuses missing or invalid live process memory", () => {
  assert.deepEqual(parseSmaps("Rss: 100 kB\nPss: 75 kB\n"), { rssBytes: 102400, pssBytes: 76800 });
  for (const text of [
    "Rss: 100 kB\n",
    "Rss: 0 kB\nPss: 1 kB\n",
    "Rss: 100 kB\nPss: unknown\n",
    "Rss: 100 kB\nPss: 101 kB\n",
  ])
    assert.throws(() => parseSmaps(text));
});

test("proc identities preserve start time and CPU fields despite parentheses in comm", () => {
  const fields = ["S", "100", ...Array.from({ length: 18 }, (_, index) => String(index + 1))];
  const row = parseProcStat(`200 (node (probe)) ${fields.join(" ")}`);
  assert.deepEqual(row, {
    pid: 200,
    ppid: 100,
    processGroup: 1,
    session: 2,
    userTicks: 10,
    systemTicks: 11,
    startTicks: 18,
  });
  assert.throws(() => parseProcStat(`200 (node) Z ${fields.slice(1).join(" ")}`));
  assert.throws(() => parseProcStat("200 (node) S 100"));
});

test("group cleanup requires the actual child, its own session and unchanged process identity", () => {
  const parent = {
    pid: 100,
    ppid: 1,
    processGroup: 100,
    session: 100,
    startTicks: 10,
    userTicks: 1,
    systemTicks: 1,
  };
  const child = { ...parent, pid: 200, ppid: 100, processGroup: 200, session: 200, startTicks: 20 };
  requireOwnedGroup(child, parent);
  requireProcessIdentity(child, { ...child, userTicks: 5 });
  for (const changed of [{ ppid: 999 }, { processGroup: 100 }, { session: 100 }])
    assert.throws(() => requireOwnedGroup({ ...child, ...changed }, parent));
  for (const changed of [
    { pid: 201 },
    { ppid: 999 },
    { startTicks: 21 },
    { processGroup: 201 },
    { session: 201 },
  ])
    assert.throws(() => requireProcessIdentity(child, { ...child, ...changed }));
});

test("WSL command capture preserves exact bytes and decodes UTF-8 and UTF-16LE", () => {
  const text = "* Ubuntu-24.04 Running 2\r\n";
  for (const encoding of ["utf8", "utf16le"] as const) {
    const bytes = Buffer.from(text, encoding);
    const captured = decodeCommandBytes(bytes);
    assert.equal(captured.encoding, encoding);
    assert.equal(captured.text, text);
    assert.equal(captured.byteLength, bytes.length);
    assert.deepEqual(Buffer.from(captured.base64, "base64"), bytes);
  }
  const bom = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]);
  const captured = decodeCommandBytes(bom);
  assert.equal(captured.encoding, "utf16le");
  requireDistro2(captured.text.trim());
  assert.deepEqual(Buffer.from(captured.base64, "base64"), bom);
});

test("two-way nonce and source custody must agree exactly", () => {
  const nonce = "a".repeat(64);
  requireRoundTrip(nonce, nonce);
  assert.throws(() => requireRoundTrip(nonce, "b".repeat(64)));
  assert.throws(() => requireRoundTrip("", ""));
  requireCustody({ probe: nonce }, { probe: nonce });
  assert.throws(() => requireCustody({ probe: nonce }, {}));
  assert.throws(() => requireCustody({ probe: nonce }, { probe: "b".repeat(64) }));
  assert.throws(() => requireCustody({}, {}));
});
